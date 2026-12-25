import type { Basin } from '../data/model';
export async function loadElevation(basin: Basin, signal?: AbortSignal) {
  const response = basin.custom
    ? new Response(Int16Array.from(basin.custom.values).buffer)
    : await fetch('/terrain/' + basin.key + '.bin', { signal });
  const bytes = await response.arrayBuffer();
  if (!response.ok || bytes.byteLength !== basin.cols * basin.rows * 2)
    throw Error('Missing or incomplete elevation grid.');
  if (!crypto.subtle) throw Error('Use HTTPS or localhost to verify elevation data.');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
  if (hash !== basin.sha256) throw Error('Terrain version mismatch. Reload the application.');
  return new Int16Array(bytes);
}
