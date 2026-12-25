import { get, set, keys } from 'idb-keyval';
import {
  basins,
  kinds,
  samples,
  type Run,
  type RecordInfo,
  type Draft,
  type Flood,
} from '../../data/model';
import type {
  Simulation,
  Scenario,
  TimelineSummary,
  FloodResult,
  ImpactSummary,
  SimulationStatus,
} from '../../types';

const base = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
let renewal: Promise<boolean> | undefined;
export async function request<T>(path: string, payload?: unknown, retry = true): Promise<T> {
  const res = await fetch(base + path, {
    credentials: 'include',
    signal: AbortSignal.timeout(payload ? 180000 : 12000),
    ...(payload
      ? { method: 'POST', body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' } }
      : {}),
  });
  if (
    res.status === 401 &&
    retry &&
    !['/account/login', '/account/refresh', '/account/reset'].includes(path)
  ) {
    renewal ??= fetch(base + '/account/refresh', { method: 'POST', credentials: 'include' })
      .then((r) => r.ok)
      .finally(() => {
        renewal = undefined;
      });
    if (await renewal) return request<T>(path, payload, false);
    throw Error('Sign in under Projects to use the server.');
  }
  if (!res.ok) {
    const info = await res.json().catch(() => null);
    throw Error(
      typeof info?.detail === 'string'
        ? info.detail
        : 'FloodLens could not load this data (' + res.status + ').'
    );
  }
  if (!res.headers.get('content-type')?.includes('json'))
    throw Error('The simulation server is unavailable.');
  return res.json();
}
export async function online() {
  if (import.meta.env.VITE_DEMO_MODE === 'true') return false;
  try {
    return (await request<{ database: string }>('/health')).database === 'ok';
  } catch {
    return false;
  }
}
const simPath = (id: string) => '/simulations/' + encodeURIComponent(id);
export const cancelJob = (id: string) => request<SimulationStatus>(simPath(id) + '/cancel', {});
export const status = (id: string) => request<SimulationStatus>(simPath(id) + '/status');
export const extent = (id: string, i: number) =>
  request<Flood>(simPath(id) + '/files/flood_extent_t' + i + '.geojson');
function serverInfo(
  s: Simulation,
  scenario?: Pick<Scenario, 'studyAreaId' | 'type'> & Partial<Pick<Scenario, 'parameters'>>
): RecordInfo {
  const basin = basins.find((b) => b.id === scenario?.studyAreaId);
  if (!basin) throw Error('No matching terrain dataset for this scenario.');
  return {
    id: s.id,
    basin,
    event: scenario ? (kinds[scenario.type] ?? scenario.type) : basin.event,
    created: s.createdAt,
    source: 'Server',
    status: s.status,
    parameters: scenario?.parameters as Run['parameters'],
    release: scenario?.parameters?.release as unknown as Run['release'],
  };
}
export async function serverPage(
  page: number,
  size: number,
  q = '',
  status = '',
  sort = 'Newest',
  project = ''
) {
  const params = new URLSearchParams({
    q,
    status,
    sort,
    project,
    page: String(page),
    size: String(size),
  });
  const res = await request<{
    items: (Simulation & Pick<Scenario, 'type' | 'studyAreaId'>)[];
    pages: number;
    total: number;
  }>('/simulations/page?' + params);
  return { ...res, items: res.items.map((s) => serverInfo(s, s)) };
}
export async function registry(connected: boolean) {
  const local: (RecordInfo | undefined)[] = await keys<string>()
    .then((k) =>
      Promise.all(k.filter((i) => String(i).startsWith('info:')).map((i) => get<RecordInfo>(i)))
    )
    .catch(() => []);
  const server = connected ? (await serverPage(1, 20)).items : [];
  return [...server, ...local.filter((i): i is RecordInfo => !!i)]
    .sort((a, b) => b.created.localeCompare(a.created))
    .concat(samples);
}
export async function loadRun(id: string): Promise<Run> {
  const example = samples.find(
    (s) => s.id === id || (id === 'TRI-2025-08-26-001' && s.basin.key === 'NP')
  );
  if (example) return example;
  if (id.startsWith('local-')) {
    const info = await get<Run>('run:' + id);
    if (!info) throw Error('This simulation is saved in a different browser or was removed.');
    return info;
  }
  const path = simPath(id);
  const sim = await request<Simulation>(path);
  if (sim.status !== 'completed') throw Error('Simulation is ' + sim.status + '.');
  const [scenario, timeline, results, impact] = await Promise.all([
    request<Scenario>('/scenarios/' + encodeURIComponent(sim.scenarioId)),
    request<TimelineSummary>(path + '/timeline'),
    request<FloodResult>(path + '/results'),
    request<ImpactSummary>(path + '/impact'),
  ]);
  if (timeline.dataSource === 'demo' || !timeline.timesteps.length)
    throw Error('This simulation has no recorded frames.');
  return {
    ...serverInfo(sim, scenario),
    analysis: timeline.analysis ?? undefined,
    frames: timeline.timesteps.map((t) => ({
      minute: t.timeMin,
      depth: t.maxDepthM,
      velocity: t.maxVelocityMs,
      area: t.floodAreaKm2,
      discharge: (t as { discharge?: number }).discharge ?? null,
    })),
    places: impact.settlementMetrics.settlements.map((s) => ({
      name: s.name,
      coords: s.coordinates,
      depth: s.maxDepthM,
      velocity: s.maxVelocityMs,
      firstExposure: s.firstExposureMin,
      arrival: s.arrivalTimeMin ?? null,
    })),
    facilities: impact.infrastructureMetrics.assets.map((a, i) => ({
      ...(scenario.parameters.facilities as unknown as Run['facilities'])?.[i],
      name: a.name,
      category: a.assetType,
      coords: a.coordinates,
      depth: a.maxDepthM,
      velocity: a.maxVelocityMs,
      arrival: a.arrivalTimeMin,
    })),
    balance: results.massBalanceErrorPercent ?? undefined,
    seconds: results.executionTimeSeconds,
    roads: impact.roadMetrics?.totalNetworkLengthKm ? impact.roadMetrics : undefined,
  };
}
export async function launch(draft: Draft, progress: (n: number) => void) {
  const basin = draft.custom ?? basins.find((b) => b.key === draft.basin)!;
  if (draft.mode === 'server') {
    if (draft.custom) throw Error('Custom grids run in this browser only.');
    const scenario = await request<Scenario>('/scenarios', {
      studyAreaId: basin.id,
      projectId: draft.projectId,
      type: draft.type,
      parameters: { ...draft.parameters, release: draft.release, facilities: draft.facilities },
    });
    const sim = await request<Simulation>('/simulations/queue', {
      scenarioId: scenario.id,
      modelLevel: draft.level ?? 'level1',
    });
    return sim.id;
  }
  const result = await new Promise<Pick<Run, 'frames' | 'cells' | 'places' | 'balance' | 'seconds'>>(
    (resolve, reject) => {
      const worker = new Worker(new URL('../solver.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        if (data.progress !== undefined) {
          progress(data.progress);
          return;
        }
        worker.terminate();
        if (data.error) reject(Error(data.error));
        else resolve(data.result);
      };
      worker.onerror = () => {
        worker.terminate();
        reject(Error('The browser solver could not start. Please reload and retry.'));
      };
      worker.postMessage(draft);
    }
  );
  const meta: RecordInfo = {
    id:
      'local-' +
      Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => n.toString(16).padStart(2, '0')).join(
        ''
      ),
    basin,
    event: kinds[draft.type],
    created: new Date().toISOString(),
    source: 'Browser',
    status: 'completed',
    parameters: draft.parameters,
    release: draft.release,
  };
  await set('run:' + meta.id, { ...meta, ...result });
  await set('info:' + meta.id, { ...meta, basin: { ...basin, custom: undefined }, release: undefined });
  return meta.id;
}
