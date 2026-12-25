import { BufferGeometry, Color, Float32BufferAttribute, PlaneGeometry, Vector3 } from 'three';
import { shade, type Basin, type Run, type Variable, type Flood } from '../../data/model';

const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
/** Local scene units are scaled by a single factor in all three axes.
 * The solver uses nominal square cells over a geographic bounding box.
 */
export function surface(b: Basin, z: Int16Array) {
  const {
    cols,
    rows,
    cell,
    bounds: [west, south, east, north],
    relief: [left, bottom, right, top],
  } = b;
  const size = Math.max(cols, rows),
    scale = 10 / (size * cell),
    width = cols * cell * scale,
    height = rows * cell * scale;
  const base = z.reduce((a, b) => Math.min(a, b), Infinity);
  const clamp = (a: number, n: number) => Math.min(n - 1, Math.max(0, a));
  const sample = (x: number, y: number) => z[clamp(y, rows) * cols + clamp(x, cols)];
  // Grid corner heights interpolate the four adjacent raster centres.
  function corner(x: number, y: number) {
    return (sample(x, y) + sample(x - 1, y) + sample(x, y - 1) + sample(x - 1, y - 1)) / 4;
  }
  function point(lon: number, lat: number, depth = 0) {
    const u = (lon - west) / (east - west),
      v = (north - lat) / (north - south);
    const x = u * cols,
      y = v * rows,
      c = Math.floor(x),
      r = Math.floor(y),
      a = x - c,
      d = y - r;
    // Match the two triangles of each PlaneGeometry cell exactly.
    const elevation =
      a + d <= 1
        ? corner(c, r) * (1 - a - d) + corner(c + 1, r) * a + corner(c, r + 1) * d
        : corner(c + 1, r + 1) * (a + d - 1) + corner(c + 1, r) * (1 - d) + corner(c, r + 1) * (1 - a);
    return new Vector3((u - 0.5) * width, (elevation - base + depth) * scale, (v - 0.5) * height);
  }
  function inspect(x: number, y: number) {
    const u = x / width + 0.5,
      v = y / height + 0.5;
    return {
      lon: west + u * (east - west),
      lat: north - v * (north - south),
      elevation: sample(Math.floor(u * cols), Math.floor(v * rows)),
    };
  }
  function terrain() {
    const mesh = new PlaneGeometry(width, height, cols, rows);
    mesh.rotateX(-Math.PI / 2);
    const { position, uv } = mesh.attributes;
    for (let y = 0; y <= rows; y++) {
      const lat = north - (y * (north - south)) / rows;
      const v = (mercator(lat) - mercator(bottom)) / (mercator(top) - mercator(bottom));
      for (let x = 0; x <= cols; x++) {
        const i = y * (cols + 1) + x,
          lon = west + (x * (east - west)) / cols;
        position.setY(i, (corner(x, y) - base) * scale);
        uv.setXY(i, (lon - left) / (right - left), v);
      }
    }
    mesh.computeVertexNormals();
    return mesh;
  }
  return { point, terrain, inspect, width, height, scale };
}
export type Surface = ReturnType<typeof surface>;
export function waterGeometry(grid: Surface, run: Run, data: Flood, variable: Variable) {
  const position: number[] = [],
    colors: number[] = [];
  const geometry = new BufferGeometry();
  const owners: number[] = [];
  for (const [index, { geometry: g, properties: p }] of data.features.entries()) {
    const value = variable === 'extent' ? 1 : p[variable];
    const color = new Color(value == null ? '#8d99a9' : shade(run, variable, value));
    const ring = g.coordinates[0];
    function triangle(a: Vector3, b: Vector3, c: Vector3) {
      owners.push(index);
      for (const v of [a, b, c]) {
        position.push(v.x, v.y, v.z);
        colors.push(color.r, color.g, color.b);
      }
    }
    const points = ring.slice(0, 4).map(([lon, lat]) => grid.point(lon, lat, p.depth));
    if (run.source !== 'Example') {
      // Split along the same north-east to south-west diagonal as the terrain.
      const [a, b, c, d] = points;
      if ((a.x - c.x) * (a.z - c.z) < 0) {
        triangle(a, b, c);
        triangle(a, c, d);
      } else {
        triangle(a, b, d);
        triangle(b, c, d);
      }
      continue;
    }
    // Replay strips span many DEM cells. Resample their interiors onto relief.
    const splits = (i: number, j: number, k: number, l: number) =>
      Math.min(
        12,
        Math.max(
          1,
          Math.ceil(
            Math.max(points[i].distanceTo(points[j]), points[k].distanceTo(points[l])) /
              (grid.scale * run.basin.cell * 0.45)
          )
        )
      );
    const cols = splits(0, 1, 3, 2),
      rows = splits(0, 3, 1, 2);
    let prev: Vector3[] = [];
    for (let j = 0; j <= rows; j++) {
      const row: Vector3[] = [];
      for (let i = 0; i <= cols; i++) {
        const u = i / cols,
          v = j / rows;
        const coord = (axis: number) =>
          (1 - v) * ((1 - u) * ring[0][axis] + u * ring[1][axis]) +
          v * ((1 - u) * ring[3][axis] + u * ring[2][axis]);
        row.push(grid.point(coord(0), coord(1), p.depth));
        if (j && i) {
          triangle(prev[i - 1], prev[i], row[i]);
          triangle(prev[i - 1], row[i], row[i - 1]);
        }
      }
      prev = row;
    }
  }
  geometry.userData.owners = owners;
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
