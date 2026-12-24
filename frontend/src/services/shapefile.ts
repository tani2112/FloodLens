/** Polygon shapefiles for the single-ring cell quads returned by frameData. */
import { strToU8, zipSync } from 'fflate';
import type { Flood } from '../data/model';
const prj =
  'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
type Box = [number, number, number, number];
function box(view: DataView, offset: number, bounds: Box) {
  bounds.forEach((v, i) => view.setFloat64(offset + i * 8, v, true));
}
function header(size: number, bounds: Box) {
  const view = new DataView(new ArrayBuffer(size));
  view.setInt32(0, 9994);
  view.setInt32(24, size / 2);
  view.setInt32(28, 1000, true);
  view.setInt32(32, 5, true);
  box(view, 36, bounds);
  return view;
}
function attributes(fc: Flood) {
  const fields = ['DEPTH_M', 'SPEED_MS', 'ARR_MIN'];
  const count = fc.features.length,
    start = 33 + 32 * fields.length,
    length = 1 + 20 * fields.length;
  const view = new DataView(new ArrayBuffer(start + count * length + 1)),
    bytes = new Uint8Array(view.buffer);
  const today = new Date();
  bytes.set([3, today.getUTCFullYear() - 1900, today.getUTCMonth() + 1, today.getUTCDate()]);
  view.setUint32(4, count, true);
  view.setUint16(8, start, true);
  view.setUint16(10, length, true);
  fields.forEach((name, i) => {
    const offset = 32 * (i + 1);
    bytes.set(strToU8(name), offset);
    bytes[offset + 11] = 78;
    bytes.set([20, 9], offset + 16);
  });
  bytes[start - 1] = 13;
  fc.features.forEach(({ properties: p }, i) => {
    const record =
      ' ' +
      [p.depth, p.velocity, p.arrival].map((v) => (v == null ? '' : v.toFixed(9)).padStart(20)).join('');
    if (record.length !== length) throw Error('Value outside shapefile range.');
    bytes.set(strToU8(record), start + length * i);
  });
  bytes[bytes.length - 1] = 26;
  return bytes;
}
export function shapefile(fc: Flood, metadata: object) {
  const bounds: Box = [180, 90, -180, -90];
  const items = fc.features.map(({ geometry: g }) => {
    const points = g.coordinates[0].slice();
    if (g.type !== 'Polygon' || g.coordinates.length !== 1 || points.length !== 5)
      throw Error('Expected four-corner flood cells.');
    const b: Box = [180, 90, -180, -90];
    let signed = 0;
    for (const [i, [x, y]] of points.entries()) {
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90)
        throw Error('Invalid WGS84 coordinates.');
      b[0] = Math.min(b[0], x);
      b[1] = Math.min(b[1], y);
      b[2] = Math.max(b[2], x);
      b[3] = Math.max(b[3], y);
      if (i) signed += points[i - 1][0] * y - x * points[i - 1][1];
    }
    for (let j = 0; j < 4; j++) bounds[j] = (j < 2 ? Math.min : Math.max)(bounds[j], b[j]);
    if (signed > 0) points.reverse(); // ESRI exterior rings are clockwise.
    return { points, b };
  });
  const n = items.length,
    extent: Box = n ? bounds : [0, 0, 0, 0];
  const shp = header(100 + 136 * n, extent),
    shx = header(100 + 8 * n, extent);
  items.forEach(({ points, b }, i) => {
    const offset = 100 + i * 136;
    shx.setInt32(100 + i * 8, offset / 2);
    shx.setInt32(104 + i * 8, 64);
    shp.setInt32(offset, i + 1);
    shp.setInt32(offset + 4, 64);
    shp.setInt32(offset + 8, 5, true);
    box(shp, offset + 12, b);
    shp.setInt32(offset + 44, 1, true);
    shp.setInt32(offset + 48, 5, true);
    points.forEach(([x, y], j) => {
      shp.setFloat64(offset + 56 + j * 16, x, true);
      shp.setFloat64(offset + 64 + j * 16, y, true);
    });
  });
  const zip = zipSync({
    'extent.shp': new Uint8Array(shp.buffer),
    'extent.shx': new Uint8Array(shx.buffer),
    'extent.dbf': attributes(fc),
    'extent.prj': strToU8(prj),
    'metadata.json': strToU8(JSON.stringify(metadata, null, 2)),
  });
  return new Blob([new Uint8Array(zip)], { type: 'application/zip' });
}
