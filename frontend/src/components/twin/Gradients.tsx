import { useMemo } from 'react';
import { Vector3 } from 'three';
import type { Run, Flood } from '../../data/model';
import type { Surface } from './surface';

// These arrows indicate local falling water surface, not measured velocity.
export function Gradients({
  run,
  data,
  grid,
  z,
}: {
  run: Run;
  data: Flood;
  grid: Surface;
  z: Int16Array;
}) {
  const vectors = useMemo(() => {
    const {
      bounds: [w, s, e, n],
      cols,
      rows,
      cell,
    } = run.basin;
    const head = new Map<number, number>(),
      flux = new Map<number, Vector3>();
    for (const f of data.features) {
      const [[x, y], , [u, v]] = f.geometry.coordinates[0];
      const i =
        Math.floor(((n - (y + v) / 2) / (n - s)) * rows) * cols +
        Math.floor((((x + u) / 2 - w) / (e - w)) * cols);
      head.set(i, z[i] + f.properties.depth);
      const { flowX, flowY } = f.properties;
      if (flowX != null && flowY != null) flux.set(i, new Vector3(flowX, 0, flowY).normalize());
    }
    const result: { start: Vector3; dir: Vector3; len: number }[] = [];
    let ordinal = 0;
    for (const [i, h] of head) {
      if (ordinal++ % Math.max(1, Math.ceil(head.size / 48))) continue;
      const r = Math.floor(i / cols),
        c = i % cols;
      let drop = 0.001,
        dir: Vector3 | undefined;
      for (const [dc, dr] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ]) {
        const j = i + dr * cols + dc;
        if (c + dc < 0 || c + dc >= cols || !head.has(j)) continue;
        const d = h - head.get(j)!;
        if (d > drop) {
          drop = d;
          dir = new Vector3(dc, -d / cell, dr).normalize();
        }
      }
      if (flux.has(i)) dir = flux.get(i);
      if (!dir || !dir.lengthSq()) continue;
      const start = grid.point(
        w + ((c + 0.5) * (e - w)) / cols,
        n - ((r + 0.5) * (n - s)) / rows,
        h - z[i] + 0.15 * cell
      );
      result.push({ start, dir, len: grid.scale * cell * 0.85 });
    }
    return result;
  }, [run, data, grid, z]);
  return (
    <>
      {vectors.map(({ dir, start, len }, i) => (
        <arrowHelper key={i} args={[dir, start, len, 0xffd36e, len * 0.42, len * 0.3]} />
      ))}
    </>
  );
}
