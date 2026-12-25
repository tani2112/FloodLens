import maplibregl from 'maplibre-gl';
import { basins, type Basin } from '../../data/model';

// Reproject the bundled geographic grid into the Web Mercator tiles MapLibre
// expects. Terrarium encoding stores integer metres as two colour channels.
const grids = new Map<string, Promise<Int16Array>>();
async function tile(b: Basin, z: number, x: number, y: number) {
  const {
    cols,
    rows,
    bounds: [west, south, east, north],
  } = b;
  let pending = grids.get(b.key);
  if (!pending) {
    pending = fetch('/terrain/' + b.key + '.bin').then(async (r) => {
      const heights = new Int16Array(await r.arrayBuffer());
      if (!r.ok || heights.length !== cols * rows) throw Error('Invalid terrain grid');
      return heights;
    });
    grids.set(b.key, pending);
  }
  const heights = await pending;
  const dim = 256;
  const scale = dim * 2 ** z;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = dim;
  const ctx = canvas.getContext('2d')!;
  const pixels = ctx.createImageData(dim, dim);
  const lon = (i: number) => ((x * dim + i + 0.5) / scale) * 360 - 180;
  const lat = (j: number) =>
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * dim + j + 0.5)) / scale))) * 180) / Math.PI;
  const sample = Array.from({ length: dim }, (_, i) =>
    Math.max(0, Math.min(cols - 1, Math.floor((cols * (lon(i) - west)) / (east - west))))
  );
  for (let j = 0; j < dim; j++) {
    const row = Math.max(0, Math.min(rows - 1, Math.floor((rows * (north - lat(j))) / (north - south))));
    for (let i = 0; i < dim; i++) {
      const h = heights[row * cols + sample[i]] + 32768,
        k = (j * dim + i) * 4;
      pixels.data[k] = h >> 8;
      pixels.data[k + 1] = h & 255;
      pixels.data[k + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const png = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('Unable to encode terrain'))))
  );
  return png.arrayBuffer();
}
maplibregl.addProtocol('basin', (request, callback) => {
  let cancelled = false;
  const [key, z, x, y] = request.url.split('://')[1].split('/');
  const b = basins.find((a) => a.key === key)!;
  tile(b, +z, +x, +y)
    .then((buf) => {
      if (!cancelled) callback(null, buf);
    })
    .catch((e) => {
      grids.delete(key);
      if (!cancelled) callback(e);
    });
  return {
    cancel: () => {
      cancelled = true;
    },
  };
});

import { contextTile } from './context';
maplibregl.addProtocol('context', (request, callback) => {
  const controller = new AbortController();
  const [, x, y] = request.url.split('://')[1].split('/');
  contextTile(+x, +y, controller.signal)
    .then((bytes) => {
      if (!controller.signal.aborted) callback(null, bytes);
    })
    .catch((err) => {
      if (!controller.signal.aborted) callback(err);
    });
  return { cancel: () => controller.abort() };
});
