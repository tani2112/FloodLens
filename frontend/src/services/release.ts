import type { Release } from '../data/model';
export async function readRelease(file: File): Promise<Release> {
  if (file.size > 512000 || file.name.length > 255)
    throw Error('CSV must be smaller than 512 kB with a name of up to 255 characters.');
  const [header, ...rows] = (await file.text()).trim().split(/\r?\n/);
  if (header.trim() !== 'time_s,discharge_m3s' || rows.length < 2 || rows.length > 5000)
    throw Error('Check the header and number of rows.');
  const points: Release['points'] = [];
  for (const [i, row] of rows.entries()) {
    const parts = row.split(',').map((s) => s.trim());
    const [t, q] = parts.map(Number);
    if (
      parts.length !== 2 ||
      parts.some((s) => !/^\d+(?:\.\d+)?$/.test(s)) ||
      !Number.isFinite(t + q) ||
      t > 86400 ||
      q > 1e7 ||
      (i ? t <= points[i - 1][0] : t !== 0)
    )
      throw Error('Check seconds and discharge on line ' + (i + 2) + '.');
    points.push([t, q]);
  }
  return { name: file.name, points };
}
