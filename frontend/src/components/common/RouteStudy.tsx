import { useState } from 'react';
import { type Run, type Point, fmt, clock } from '../../data/model';
import { inside } from '../../services/domain';
import { distance, frameData } from '../map/geometry';
import { msg } from './ui';

async function assess(run: Run, file: File) {
  if (file.size > 500000) throw Error('Use a GeoJSON file under 500 kB.');
  const fc = JSON.parse(await file.text());
  if (
    fc.type !== 'FeatureCollection' ||
    fc.crs ||
    !Array.isArray(fc.features) ||
    !fc.features.length ||
    fc.features.length > 30
  )
    throw Error('Expected 1–30 WGS84 routes.');
  const { bounds, cols, rows } = run.basin,
    [w, s, e, n] = bounds;
  const project = ([x, y]: Point) => [((x - w) / (e - w)) * cols, ((n - y) / (n - s)) * rows];
  const cell = ([x, y]: Point) => Math.floor(y) * cols + Math.floor(x);
  const routes = fc.features.map(
    (
      f: { geometry: { type: string; coordinates: Point[] }; properties?: { name: string } },
      i: number
    ) => {
      const points = f.geometry?.coordinates;
      if (
        f.geometry?.type !== 'LineString' ||
        !Array.isArray(points) ||
        points.length < 2 ||
        points.length > 1500 ||
        !points.every(
          (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && inside(bounds, p)
        )
      )
        throw Error('Check coordinates and LineString geometry for route ' + (i + 1));
      let length = 0;
      const cells = new Set<number>();
      for (let j = 1; j < points.length; j++) {
        length += distance(points[j - 1], points[j]);
        const [x, y] = project(points[j - 1]),
          [u, v] = project(points[j]);
        // Traverse every grid interval between successive row/column crossings.
        const breaks = [0, 1];
        for (const [l, r] of [
          [x, u],
          [y, v],
        ])
          for (let k = Math.floor(Math.min(l, r)) + 1; k < Math.max(l, r); k++)
            breaks.push((k - l) / (r - l));
        breaks.sort((a, b) => a - b);
        for (let h = 1; h < breaks.length; h++) {
          const t = (breaks[h] + breaks[h - 1]) / 2;
          cells.add(cell([x + (u - x) * t, y + (v - y) * t]));
        }
      }
      return { name: String(f.properties?.name || 'Route ' + (i + 1)), length, cells };
    }
  ) as { name: string; length: number; cells: Set<number> }[];
  const peaks = new Map<number, number>(),
    first = new Map<number, number>();
  for (let k = 0; k < run.frames.length; k++) {
    for (const feature of (await frameData(run, k)).features) {
      const [[x, y], , [u, v]] = feature.geometry.coordinates[0];
      const id = cell(project([(x + u) / 2, (y + v) / 2]));
      peaks.set(id, Math.max(feature.properties.depth, peaks.get(id) ?? 0));
      if (!first.has(id)) first.set(id, run.frames[k].minute);
    }
  }
  return routes
    .map(({ cells, length, name }) => {
      let depth = 0,
        start = Infinity;
      for (const id of cells) {
        depth = Math.max(depth, peaks.get(id) ?? 0);
        start = Math.min(start, first.get(id) ?? Infinity);
      }
      return { name, length, depth, start };
    })
    .sort((a, b) => a.depth - b.depth || a.length - b.length);
}
export function RouteStudy({ run }: { run: Run }) {
  const [results, set] = useState<Awaited<ReturnType<typeof assess>>>([]),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  if (!run.analysis) return null;
  return (
    <section className="panel pad stack">
      <h2>Evacuation exercise · compare candidate routes</h2>
      <p>
        Upload pre-planned WGS84 LineStrings in a GeoJSON FeatureCollection. Routes are sorted by maximum
        sampled depth, then length. This exercise cannot establish safe passage. Flooding between
        snapshots, closures and bridge heights are unknown. Follow official instructions.
      </p>
      <input
        type="file"
        aria-label="Candidate routes"
        disabled={busy}
        accept=".geojson,.json"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          wait(true);
          set([]);
          fail('');
          try {
            set(await assess(run, file));
          } catch (e) {
            fail(msg(e));
          } finally {
            wait(false);
          }
        }}
      />
      {busy && <small>Checking saved frames…</small>}
      {error && <p role="alert">{error}</p>}
      {results.map((r, i) => (
        <div className="between" key={i}>
          <strong>
            {r.name} · {fmt(r.length, 2)} km
          </strong>
          <span>
            {isFinite(r.start)
              ? 'First exposure ' + clock(r.start) + ' · peak ' + fmt(r.depth, 2) + ' m'
              : 'No exposure recorded · safety unknown'}
          </span>
        </div>
      ))}
    </section>
  );
}
