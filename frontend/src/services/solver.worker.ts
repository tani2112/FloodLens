import { basins, discharge, type Cell, type Draft, type Frame, type Place } from '../data/model';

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
  const response = await fetch('/terrain/' + basin.key + '.bin');
  const z = new Int16Array(await response.arrayBuffer());
  if (!response.ok || z.length !== cols * rows)
    throw new Error('The elevation grid could not be loaded. Please retry.');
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
  const frames: Frame[] = [],
    cells: Cell[][] = [];
  const active = new Set([source]);
  let added = 0,
    time = 0,
    inflow = 0;
  function record() {
    const grid: Cell[] = [];
    let maxD = 0,
      maxV = 0;
    for (const i of active) {
      if (depth[i] < 0.1) continue;
      grid.push([i, depth[i], speed[i], arrival[i]]);
      maxD = Math.max(maxD, depth[i]);
      maxV = Math.max(maxV, speed[i]);
    }
    for (const site of sites) {
      const id = ix(site.coords);
      for (let r = -2; r <= 2; r++)
        for (let c = -2; c <= 2; c++) {
          const j = id + r * cols + c;
          site.depth = Math.max(site.depth, depth[j]);
          if (arrival[j] >= 0) site.arrival = Math.min(site.arrival ?? Infinity, arrival[j]);
        }
    }
    frames.push({
      minute: time / 60,
      depth: maxD,
      velocity: maxV,
      area: (grid.length * area) / 1e6,
      discharge: inflow,
    });
    cells.push(grid);
  }
  record();
  const start = performance.now();
  while (time < end) {
    const dt = Math.min(5, end - time);
    const rate = time > 2 * tPeak ? 0 : q * (time <= tPeak ? time / tPeak : Math.exp(1 - time / tPeak));
    inflow = Math.min(rate, (volume - added) / dt);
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
      if (depth[i] >= 0.05 && arrival[i] < 0) arrival[i] = time / 60;
    }
    time += dt;
    if (time >= (end * frames.length) / 24 || time >= end) {
      record();
      self.postMessage({ progress: Math.round((time / end) * 100) });
    }
  }
  const total = depth.reduce((sum, h) => sum + h, 0) * area;
  return {
    frames,
    cells,
    places: sites,
    balance: (100 * Math.abs(added - total)) / Math.max(1, added),
    seconds: (performance.now() - start) / 1000,
  };
}
self.onmessage = ({ data }) =>
  solve(data)
    .then((result) => self.postMessage({ result }))
    .catch((err) => self.postMessage({ error: err.message }));
