import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import type { Feature, Polygon, MultiPolygon, MultiLineString, LineString } from 'geojson';
import index from '../../data/context.json';
import type { Point } from '../../data/model';

const bundled = new Set(index.tiles);
let current: Promise<string> | undefined;
export async function contextTile(x: number, y: number, signal?: AbortSignal) {
  const name = x + '-' + y + '.pbf';
  let url = '/context/' + name;
  if (!bundled.has(name)) {
    if (!navigator.onLine) throw Error('Outside offline coverage');
    current ??= fetch('https://tiles.openfreemap.org/planet', { signal: AbortSignal.timeout(7500) })
      .then(async (res) => (await res.json()).tiles[0] as string)
      .catch(() => index.source);
    url = (await current).replace('{z}', '14').replace('{x}', String(x)).replace('{y}', String(y));
  }
  const response = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(6500)]) : AbortSignal.timeout(6500),
  });
  if (!response.ok || response.headers.get('content-type')?.includes('text/html'))
    throw Error('No context tile');
  return response.arrayBuffer();
}
export function tileXY([lon, lat]: Point) {
  return [
    Math.floor(((lon + 180) / 360) * 16384),
    Math.floor((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 8192),
  ];
}
export async function footprints(x: number, y: number, signal: AbortSignal) {
  const tile = new VectorTile(new Pbf(new Uint8Array(await contextTile(x, y, signal))));
  const layer = tile.layers.building,
    features: Feature<Polygon | MultiPolygon>[] = [];
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const f = layer.feature(i).toGeoJSON(x, y, 14) as Feature<Polygon | MultiPolygon>;
    if (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon') features.push(f);
  }
  const roads: Feature<LineString | MultiLineString>[] = [];
  const lines = tile.layers.transportation;
  for (let i = 0; i < (lines?.length ?? 0); i++) {
    const f = lines.feature(i).toGeoJSON(x, y, 14) as Feature<LineString | MultiLineString>;
    if (f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString') roads.push(f);
  }
  return { features, roads };
}
