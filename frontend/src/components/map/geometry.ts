import { peak, type Point, type Run, type Flood } from '../../data/model';
import { extent } from '../../services/api/client';

export const blank = (): Flood => ({ type: 'FeatureCollection', features: [] });
export function frameData(run: Run, i: number): Promise<Flood> {
  if (run.source === 'Server') return extent(run.id, i);
  if (run.source === 'Example') return Promise.resolve(illustration(run, i));
  const {
    bounds: [w, s, e, n],
    cols,
    rows,
  } = run.basin;
  const grid = blank();
  for (const [id, depth, velocity, arrival, flowX, flowY] of run.cells![i]) {
    const x = w + ((id % cols) * (e - w)) / cols,
      y = n - (Math.floor(id / cols) * (n - s)) / rows;
    const x2 = x + (e - w) / cols,
      y2 = y - (n - s) / rows;
    grid.features.push({
      type: 'Feature',
      properties: { depth, velocity, arrival, ...(flowX == null ? {} : { flowX, flowY }) },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [x, y],
            [x, y2],
            [x2, y2],
            [x2, y],
            [x, y],
          ],
        ],
      },
    });
  }
  return Promise.resolve(grid);
}

// Illustrative cross sections for the five narrated examples only.
// Solver runs always render their own cell polygons.
function illustration(run: Run, i: number) {
  const data = blank(),
    f = run.frames[i];
  if (!f.area) return data;
  const route = run.basin.route;
  const fraction = Math.max(...run.frames.slice(0, i + 1).map((t) => t.area)) / peak(run, 'area');
  const count = Math.max(2, Math.round(route.length * fraction ** 0.6));
  const width = run.basin.key === 'KS' ? 0.055 : run.basin.key === 'LD' ? 0.014 : 0.01;
  function edge(j: number, side: number, scale: number) {
    const [x, y] = route[j],
      a = route[Math.max(0, j - 2)],
      b = route[Math.min(j + 2, route.length - 1)];
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const shape =
      1 +
      0.24 * Math.sin(j * 0.41) +
      0.14 * Math.cos(j * 0.89 + side) +
      0.11 * Math.sin(2.2 * j + side) +
      0.09 * Math.cos(j * 4.72);
    const taper = Math.min(1, Math.sqrt((j + 1) / 5), Math.sqrt((count - j) / 6));
    const r = (width * scale * side * shape * taper) / Math.hypot(dx, dy);
    return [x + r * dy, y - r * dx * 0.84];
  }
  for (let j = 1; j < count; j++) {
    // Adjacent bands share edges. Overlapping ribbons would mix speed colours.
    const bands = [1, 0.78, 0.57, 0.37, 0.19, 0];
    for (const side of [-1, 1]) {
      for (let k = 0; k < bands.length - 1; k++) {
        const outer = bands[k],
          inner = bands[k + 1];
        const a = edge(j - 1, side, outer),
          b = edge(j, side, outer),
          c = edge(j, side, inner),
          d = edge(j - 1, side, inner);
        const power = (1.16 - outer) * (0.82 + 0.18 * Math.sin(j * 0.25));
        data.features.push({
          type: 'Feature',
          properties: {
            depth: f.depth * power,
            velocity: f.velocity * power,
            arrival: run.frames.at(-1)!.minute * (j / route.length) ** 1.65,
          },
          geometry: { type: 'Polygon', coordinates: [[a, b, c, d, a]] },
        });
      }
    }
  }
  return data;
}
const rad = Math.PI / 180;
export function distance(a: Point, b: Point) {
  return (
    12742 *
    Math.asin(
      Math.sqrt(
        Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 +
          Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2
      )
    )
  );
}
export function measure(points: Point[], polygon: boolean) {
  if (!polygon) return points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0);
  return (
    (Math.abs(
      points.reduce((s, p, i) => {
        const next = points[(i + 1) % points.length];
        return s + (next[0] - p[0]) * rad * (Math.sin(p[1] * rad) + Math.sin(next[1] * rad));
      }, 0)
    ) *
      6371 ** 2) /
    2
  );
}
