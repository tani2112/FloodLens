import type { Basin, Point } from '../../data/model';

// Intersect a horizontal plane with each of the two triangles per DEM cell.
// Work only in the visible window and use the same spacing in 2D and 3D.
export function contours(b: Basin, z: Int16Array, [west, south, east, north]: number[]) {
  const {
    cols,
    rows,
    bounds: [w, s, e, n],
  } = b;
  const dx = (e - w) / cols,
    dy = (n - s) / rows;
  const c0 = Math.max(0, Math.floor((west - w) / dx) - 1),
    r0 = Math.max(0, Math.floor((n - north) / dy) - 1);
  const c1 = Math.min(cols - 1, Math.ceil((east - w) / dx)),
    r1 = Math.min(rows - 1, Math.ceil((n - south) / dy));
  const lines: Point[][] = [];
  const interval = (r1 - r0) * (c1 - c0) > 2600 ? 100 : 25;
  function triangle(points: Point[]) {
    const heights = points.map((v) => v[2]);
    for (
      let h = Math.ceil(Math.min(...heights) / interval) * interval;
      h < Math.max(...heights);
      h += interval
    ) {
      const line: Point[] = [];
      for (let k = 0; k < 3; k++) {
        const [x, y, a] = points[k],
          [u, v, d] = points[(k + 1) % 3];
        if (a > h === d > h) continue;
        const t = (h - a) / (d - a);
        line.push([x + t * (u - x), y + t * (v - y)]);
      }
      if (line.length === 2) lines.push(line);
    }
  }
  for (let y = r0; y < r1; y++)
    for (let x = c0; x < c1; x++) {
      const at = (i: number, j: number) => [w + (i + 0.5) * dx, n - (j + 0.5) * dy, z[j * cols + i]];
      const a = at(x, y),
        c = at(x + 1, y),
        d = at(x, y + 1),
        f = at(x + 1, y + 1);
      triangle([a, d, c]);
      triangle([d, c, f]);
    }
  return lines;
}
