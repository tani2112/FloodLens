import type { Basin, Facility } from '../data/model';
import type { FeatureCollection, Point } from 'geojson';
export async function readFacilities(file: File, basin: Basin): Promise<Facility[]> {
  if (file.size > 512000) throw Error('GeoJSON exceeds 512 kB.');
  const data = JSON.parse(await file.text()) as FeatureCollection<Point>;
  if (
    data?.type !== 'FeatureCollection' ||
    'crs' in data ||
    !Array.isArray(data.features) ||
    !data.features.length ||
    data.features.length > 250
  )
    throw Error('Supply 1–250 WGS 84 features without a CRS override.');
  const [w, s, e, n] = basin.bounds;
  return data.features.map((f, i) => {
    const coords = f.geometry?.coordinates,
      { name, category } = f.properties ?? {};
    if (
      f.type !== 'Feature' ||
      f.geometry?.type !== 'Point' ||
      coords?.length !== 2 ||
      !coords.every(Number.isFinite) ||
      !(coords[0] >= w && coords[0] < e && coords[1] > s && coords[1] <= n) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 80 ||
      typeof category !== 'string' ||
      !category.trim() ||
      category.length > 40
    )
      throw Error(
        'Check point ' + (i + 1) + ' for a name, category and coordinates in the selected basin.'
      );
    return { name: name.trim(), category: category.trim(), coords };
  });
}
