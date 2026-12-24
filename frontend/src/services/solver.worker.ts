import method from '../data/method.json';
import { loadElevation } from './terrain';
import {
  basins,
  discharge,
  type Cell,
  type Draft,
  type Frame,
  type Metric,
  type Place,
} from '../data/model';

// Same four-neighbour flux cap and Manning velocity proxy as the Level 1 API.
// Retain sparse wet cells so long runs fit into browser storage.
async function solve(draft: Draft) {
  const basin = basins.find((b) => b.key === draft.basin)!;
  const {
    cols,
    rows,
    cell,
    bounds: [w, s, e, n],
  } = basin;
  const z = await loadElevation(basin);
  const ix = ([x, y]: number[]) =>
    Math.floor(((n - y) / (n - s)) * rows) * cols + Math.floor(((x - w) / (e - w)) * cols);
  const source = ix(basin.route[0]);
  const p = draft.parameters,
    tPeak = p.breachFormationTimeMin * 60,
    volume = p.reservoirVolumeMm3 * 1e6;
  const q = discharge(draft.type, p),
    end = p.simulationDurationHr * 3600;
  const size = z.length,
    area = cell ** 2;
  const depth = new Float64Array(size),
    delta = new Float64Array(size),
    speed = new Float64Array(size),
    arrival = new Float64Array(size).fill(-1);
  const sites: Place[] = basin.places.map((v) => ({ ...v, depth: 0, arrival: null }));
  const maxima = new Float64Array(size),
    maxSpeed = new Float64Array(size),
    firstWet = new Float64Array(size).fill(-1);
  const active = new Set([source]);
  type Snapshot = { frame: Frame; grid: Cell[] };
  const regular: Snapshot[] = [],
    peaks: Partial<Record<Metric, Snapshot>> = {};
  const values = { area: 0, depth: 0, velocity: 0, discharge: 0 };
  const peakMinutes: Record<Metric, number | null> = {
    area: null,
    depth: null,
    velocity: null,
    discharge: null,
  };
  let time = 0,
    added = 0,
    inflow = 0,
    steps = 0,
    covered = 0;
  function observe() {
    let peakDepth = 0,
      peakVelocity = 0,
      count = 0;
    for (const i of active) {
      const h = depth[i];
      if (h >= method.arrivalThresholdM && arrival[i] < 0) arrival[i] = time / 60;
      maxima[i] = Math.max(maxima[i], h);
      if (h < method.extentThresholdM) continue;
      if (firstWet[i] < 0) {
        covered++;
        firstWet[i] = time / 60;
      }
      count++;
      maxSpeed[i] = Math.max(maxSpeed[i], speed[i]);
      peakDepth = Math.max(peakDepth, h);
      peakVelocity = Math.max(peakVelocity, speed[i]);
    }
    const stats = {
      depth: peakDepth,
      velocity: peakVelocity,
      area: (count * area) / 1e6,
      discharge: inflow,
    };
    const improved = (Object.keys(stats) as Metric[]).filter((k) => stats[k] > values[k]);
    const save = time >= (end * regular.length) / method.outputIntervals - 1e-8 || time >= end;
    if (!save && !improved.length) return;
    const grid: Cell[] = [];
    for (const i of active)
      if (depth[i] >= method.extentThresholdM) grid.push([i, depth[i], speed[i], arrival[i]]);
    const shot = { frame: { minute: time / 60, ...stats }, grid };
    if (save) {
      regular.push(shot);
      self.postMessage({ progress: Math.round((time / end) * 100) });
    }
    for (const k of improved) {
      peaks[k] = shot;
      values[k] = stats[k];
      peakMinutes[k] = time / 60;
    }
  }
  observe();
  const series = draft.release?.points;
  let pointer = 1;
  if (series && series.at(-1)![0] < end - 1e-6) throw Error('Release data ends before simulation time.');
  const start = performance.now();
  while (time < end) {
    const dt = Math.min(p.timeStepSeconds, end - time);
    let rate = time > 2 * tPeak ? 0 : q * (time <= tPeak ? time / tPeak : Math.exp(1 - time / tPeak));
    if (series) {
      while (pointer < series.length - 1 && series[pointer][0] < time) pointer++;
      const [a, u] = series[pointer - 1],
        [b, v] = series[pointer];
      rate = u + ((v - u) * (time - a)) / (b - a);
    }
    inflow = Math.max(0, Math.min(rate, (volume - added) / dt));
    added += inflow * dt;
    depth[source] += (inflow * dt) / area;
    // Accumulate transfers first. No neighbour can use incoming water in the same step.
    for (const i of active) {
      speed[i] = 0;
      const h = depth[i];
      if (h <= 0.001) continue;
      for (const d of [-cols, cols, -1, 1]) {
        const j = i + d;
        if (j < 0 || j >= size || (d === -1 && i % cols === 0) || (d === 1 && j % cols === 0)) continue;
        const head = z[i] + h - z[j] - depth[j];
        if (head <= 0.001) continue;
        const flow = Math.min(h, head);
        const v = Math.min(
          15,
          (flow ** (2 / 3) * Math.sqrt(Math.max(0.0001, head / cell))) / p.roughnessCoefficient
        );
        const transfer = Math.min((v * flow * dt) / cell, 0.2 * flow);
        speed[i] = Math.max(speed[i], v);
        delta[i] -= transfer;
        delta[j] += transfer;
        active.add(j);
      }
    }
    for (const i of active) {
      depth[i] += delta[i];
      delta[i] = 0;
    }
    time += dt;
    steps++;
    observe();
  }
  for (const site of sites) {
    const id = ix(site.coords),
      row = Math.floor(id / cols),
      col = id % cols;
    site.velocity = 0;
    site.firstExposure = null;
    for (let r = Math.max(0, row - 2); r <= Math.min(rows - 1, row + 2); r++)
      for (let c = Math.max(0, col - 2); c <= Math.min(cols - 1, col + 2); c++) {
        const j = r * cols + c;
        site.depth = Math.max(site.depth, maxima[j]);
        site.velocity = Math.max(site.velocity, maxSpeed[j]);
        if (arrival[j] >= 0) site.arrival = Math.min(site.arrival ?? Infinity, arrival[j]);
        if (firstWet[j] >= 0) site.firstExposure = Math.min(site.firstExposure ?? Infinity, firstWet[j]);
      }
  }
  const facilities = (draft.facilities ?? []).map((a) => {
    const i = ix(a.coords);
    return { ...a, depth: maxima[i], velocity: maxSpeed[i], arrival: arrival[i] >= 0 ? arrival[i] : null };
  });
  const shots = [...new Set([...regular, ...Object.values(peaks)])].sort(
    (a, b) => a.frame.minute - b.frame.minute
  );
  const frames = shots.map((s) => s.frame),
    cells = shots.map((s) => s.grid);
  const analysis = {
    ...method,
    forcing: series ? 'release CSV' : 'breach estimate',
    timeStepSeconds: p.timeStepSeconds,
    peaks: values,
    peakMinutes,
    steps,
    cumulativeAreaKm2: (covered * area) / 1e6,
    finalAreaKm2: frames.at(-1)!.area,
    crs: 'EPSG:4326',
    sourceCell: [Math.floor(source / cols), source % cols],
    cellSizeM: cell,
    bounds: basin.bounds,
    transform: [(e - w) / cols, 0, w, 0, (s - n) / rows, n],
    dataset: {
      id: basin.id,
      sha256: basin.sha256,
      source: 'Mapzen Terrain Tiles',
      rows,
      cols,
      acquisitionDate: null,
    },
  };
  const total = depth.reduce((sum, h) => sum + h, 0) * area;
  return {
    analysis,
    frames,
    cells,
    places: sites,
    facilities,
    balance: (100 * Math.abs(added - total)) / Math.max(1, added),
    seconds: (performance.now() - start) / 1000,
  };
}
self.onmessage = ({ data }) =>
  solve(data)
    .then((result) => self.postMessage({ result }))
    .catch((err) => self.postMessage({ error: err.message }));
