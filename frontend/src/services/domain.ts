import { nepal, type Basin, type Point } from '../data/model';

export type Raster = {
  bounds: number[];
  cols: number;
  rows: number;
  values: ArrayLike<number>;
  source: string;
};
export async function readDem(file: File): Promise<Raster> {
  if (file.size > 24e6) throw Error('Select a GeoTIFF under 24 MB.');
  const { fromBlob } = await import('geotiff');
  const im = await (await fromBlob(file)).getImage();
  const geo = im.getGeoKeys(),
    cols = im.getWidth(),
    rows = im.getHeight();
  const [dx, dy] = im.getResolution();
  if (
    !geo ||
    geo.GeographicTypeGeoKey !== 4326 ||
    geo.ProjectedCSTypeGeoKey ||
    geo.GTRasterTypeGeoKey === 2 ||
    im.fileDirectory.ModelTransformation ||
    dx <= 0 ||
    dy >= 0 ||
    im.getSamplesPerPixel() !== 1 ||
    cols * rows > 4000000
  )
    throw Error(
      'Use north-up, pixel-area EPSG:4326 elevation in metres, one band, up to 4 million cells.'
    );
  const bounds = im.getBoundingBox();
  if (
    !bounds.every(Number.isFinite) ||
    bounds[0] < -180 ||
    bounds[2] > 180 ||
    bounds[1] < -85 ||
    bounds[3] > 85
  )
    throw Error('Invalid geographic extent.');
  const data = await im.readRasters({ samples: [0], interleave: true });
  const nodata = im.getGDALNoData();
  return {
    bounds,
    cols,
    rows,
    values: Float32Array.from(data as ArrayLike<number>, (v) => (v === nodata ? NaN : v)),
    source: file.name,
  };
}
export function inside([w, s, e, n]: number[], [x, y]: Point) {
  return x >= w && x < e && y > s && y <= n;
}
export async function domain(bounds: number[], source: Point, dem?: Raster): Promise<Basin> {
  const [w, s, e, n] = bounds;
  if (!inside(bounds, source) || w < -180 || e > 180 || s < -80 || n > 80)
    throw Error('Place the breach inside the study rectangle within 80° latitude.');
  const width = (e - w) * 111320 * Math.cos(((s + n) * Math.PI) / 360),
    height = (n - s) * 111320;
  if (Math.max(width, height) > 80000 || Math.min(width, height) < 500)
    throw Error('Choose a rectangle 0.5–80 km on each side.');
  const cell = Math.ceil(Math.max(30, width / 240, height / 240, dem ? 0 : 100));
  const cols = Math.round(width / cell),
    rows = Math.round(height / cell);
  if (Math.min(cols, rows) < 5) throw Error('Choose a wider study area.');
  const z = new Int16Array(rows * cols);
  const tiles = new Map<string, Promise<Uint8ClampedArray>>();
  const tile = async (x: number, y: number) => {
    const res = await fetch(
      'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/10/' + x + '/' + y + '.png',
      { signal: AbortSignal.timeout(15000) }
    );
    if (!res.ok) throw Error('Terrain unavailable. Upload a local GeoTIFF.');
    const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    return ctx.getImageData(0, 0, 256, 256).data;
  };
  for (let i = 0; i < z.length; i++) {
    const x = w + (((i % cols) + 0.5) * (e - w)) / cols,
      y = n - ((Math.floor(i / cols) + 0.5) * (n - s)) / rows;
    let value: number;
    if (dem) {
      const [l, b, r, t] = dem.bounds;
      if (!inside(dem.bounds, [x, y])) throw Error('The DEM must cover the study area.');
      value =
        dem.values[
          Math.floor(((t - y) / (t - b)) * dem.rows) * dem.cols +
            Math.floor(((x - l) / (r - l)) * dem.cols)
        ];
    } else {
      const px = Math.floor(((x + 180) / 360) * 262144),
        py = Math.floor((1 - Math.asinh(Math.tan((y * Math.PI) / 180)) / Math.PI) * 131072);
      const tx = px >> 8,
        ty = py >> 8,
        k = tx + '-' + ty;
      if (!tiles.has(k)) tiles.set(k, tile(tx, ty));
      const rgb = await tiles.get(k)!,
        j = 4 * ((py % 256) * 256 + (px % 256));
      value = rgb[j] * 256 + rgb[j + 1] + rgb[j + 2] / 256 - 32768;
    }
    if (!Number.isFinite(value) || value < -500 || value > 9000)
      throw Error('Missing or out-of-range elevation. Choose another rectangle.');
    z[i] = Math.round(value);
  }
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', z.buffer)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d')!,
    img = ctx.createImageData(cols, rows);
  for (let i = 0; i < z.length; i++) {
    const light = Math.min(
      245,
      Math.max(
        100,
        203 +
          (((z[i - 1] ?? z[i]) - (z[i + 1] ?? z[i]) + (z[i - cols] ?? z[i]) - (z[i + cols] ?? z[i])) *
            150) /
            cell
      )
    );
    img.data.set([light - 9, light + 7, light - 18, 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return {
    ...nepal,
    name: 'Custom terrain',
    location: source[1].toFixed(4) + ', ' + source[0].toFixed(4),
    river: 'User-selected site',
    origin: 'Selected breach',
    id: 'custom-' + sha256.slice(0, 12) + '-' + bounds.join(','),
    key: 'custom',
    sha256,
    cell,
    cols,
    rows,
    bounds,
    relief: bounds,
    route: [source],
    places: [],
    frames: [],
    example: '',
    event: 'Custom scenario',
    custom: {
      values: Array.from(z),
      image: canvas.toDataURL(),
      source: dem?.source ?? 'Mapzen Terrarium z10',
    },
  };
}
