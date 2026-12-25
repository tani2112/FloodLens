import { useEffect, useState } from 'react';
import { BufferGeometry, DoubleSide, Float32BufferAttribute, ShapeUtils, Vector2, Vector3 } from 'three';
import type { Point, Run } from '../../data/model';
import { contours } from '../map/contours';
import { footprints, tileXY } from '../map/context';
import type { Surface } from './surface';

// One batched mesh. Raise each flat roof above the highest corner on the DEM.
export function Buildings({
  run,
  grid,
  center,
  report,
  z,
}: {
  z: Int16Array;
  run: Run;
  grid: Surface;
  center: Point;
  report: (s: string) => void;
}) {
  const [geometry, show] = useState<BufferGeometry>();
  const [lines, draw] = useState<BufferGeometry>();
  useEffect(() => {
    const ctl = new AbortController();
    const [x, y] = tileXY(center),
      [w, s, e, n] = run.basin.bounds;
    const target = grid.point(center[0], center[1]);
    const positions: number[] = [],
      colors: number[] = [],
      paths: number[] = [],
      ink: number[] = [];
    function segment(a: Vector3, b: Vector3, color: number[]) {
      paths.push(...a.toArray(), ...b.toArray());
      ink.push(...color, ...color);
    }
    const [lon, lat] = center;
    for (const [a, b] of contours(run.basin, z, [lon - 0.018, lat - 0.015, lon + 0.018, lat + 0.015])) {
      segment(grid.point(a[0], a[1], 1), grid.point(b[0], b[1], 1), [0.27, 0.3, 0.17]);
    }
    let count = 0;
    function triangle(a: Vector3, b: Vector3, c: Vector3, roof: boolean) {
      positions.push(...a.toArray(), ...b.toArray(), ...c.toArray());
      for (let i = 0; i < 3; i++) colors.push(...(roof ? [0.79, 0.32, 0.13] : [0.92, 0.82, 0.66]));
    }
    async function load() {
      report('Loading mapped buildings…');
      show(undefined);
      draw(undefined);
      const requests = [];
      for (let j = y - 1; j <= y + 1; j++)
        for (let i = x - 1; i <= x + 1; i++) requests.push(footprints(i, j, ctl.signal));
      const results = await Promise.allSettled(requests);
      if (ctl.signal.aborted) return;
      const seen = new Set<string>();
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        for (const road of result.value.roads) {
          for (const line of road.geometry.type === 'LineString'
            ? [road.geometry.coordinates]
            : road.geometry.coordinates) {
            for (let k = 1; k < line.length; k++) {
              const [u, v] = line[k - 1],
                [a, b] = line[k];
              if (u < w || u > e || v < s || v > n || a < w || a > e || b < s || b > n) continue;
              const steps = Math.ceil(grid.point(u, v).distanceTo(grid.point(a, b)) / (grid.scale * 15));
              const at = (t: number) => grid.point(u + (a - u) * t, v + (b - v) * t, 1.2);
              for (let m = 0; m < steps; m++)
                segment(at(m / steps), at((m + 1) / steps), [0.98, 0.94, 0.77]);
            }
          }
        }
        for (const f of result.value.features) {
          const height =
            Math.min(150, Math.max(2, Number(f.properties?.render_height) || 5)) * grid.scale;
          for (const polygon of f.geometry.type === 'Polygon'
            ? [f.geometry.coordinates]
            : f.geometry.coordinates) {
            const ring = polygon[0].slice(0, -1);
            if (ring.length < 3 || ring.some(([u, v]) => u < w || u > e || v < s || v > n)) continue;
            const base = ring.map(([u, v]) => grid.point(u, v));
            if (Math.hypot(base[0].x - target.x, base[0].z - target.z) > grid.scale * 1400) continue;
            const key = ring[0].join(',');
            if (seen.has(key)) continue;
            seen.add(key);
            const top = Math.max(...base.map((p) => p.y)) + height;
            const roof = base.map((p) => new Vector3(p.x, top, p.z));
            const faces = ShapeUtils.triangulateShape(
              base.map((v) => new Vector2(v.x, v.z)),
              []
            );
            for (const [a, b, c] of faces) triangle(roof[a], roof[b], roof[c], true);
            for (let i = 0; i < base.length; i++) {
              const j = (i + 1) % base.length;
              segment(roof[i], roof[j], [0.12, 0.06, 0.04]);
              triangle(base[i], base[j], roof[j], false);
              triangle(base[i], roof[j], roof[i], false);
            }
            count++;
          }
        }
      }
      const mesh = new BufferGeometry();
      mesh.setAttribute('position', new Float32BufferAttribute(positions, 3));
      mesh.setAttribute('color', new Float32BufferAttribute(colors, 3));
      mesh.computeVertexNormals();
      const outline = new BufferGeometry();
      outline.setAttribute('position', new Float32BufferAttribute(paths, 3));
      outline.setAttribute('color', new Float32BufferAttribute(ink, 3));
      draw(outline);
      show(mesh);
      report(
        (count
          ? count.toLocaleString() + ' nearby footprints · approximate heights'
          : 'No mapped buildings loaded') +
          (results.some((r) => r.status === 'rejected') ? ' · partial tile coverage' : '')
      );
    }
    load().catch(() => {
      if (!ctl.signal.aborted) report('Building layer unavailable');
    });
    return () => ctl.abort();
  }, [run, grid, center, report]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => () => lines?.dispose(), [lines]);
  return geometry ? (
    <>
      {lines && (
        <lineSegments geometry={lines}>
          <lineBasicMaterial vertexColors transparent opacity={0.76} />
        </lineSegments>
      )}
      <mesh geometry={geometry}>
        <meshStandardMaterial vertexColors side={DoubleSide} roughness={0.84} />
      </mesh>
    </>
  ) : null;
}
