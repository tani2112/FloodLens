import { get, set, keys } from 'idb-keyval';
import {
  basins,
  kinds,
  nepal,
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
export async function request<T>(path: string, payload?: unknown): Promise<T> {
  const res = await fetch(base + path, {
    signal: AbortSignal.timeout(payload ? 180000 : 12000),
    ...(payload
      ? { method: 'POST', body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' } }
      : {}),
  });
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
export const status = (id: string) => request<SimulationStatus>(simPath(id) + '/status');
export const extent = (id: string, i: number) =>
  request<Flood>(simPath(id) + '/files/flood_extent_t' + i + '.geojson');
function serverInfo(s: Simulation, scenario?: Scenario): RecordInfo {
  const basin = basins.find((b) => b.id === scenario?.studyAreaId) ?? nepal;
  return {
    id: s.id,
    basin,
    event: scenario ? (kinds[scenario.type] ?? scenario.type) : basin.event,
    created: s.createdAt,
    source: 'Server',
    status: s.status,
    parameters: scenario?.parameters as Run['parameters'],
  };
}
export async function registry(connected: boolean) {
  const local: (RecordInfo | undefined)[] = await keys<string>()
    .then((k) => Promise.all(k.filter((i) => String(i).startsWith('info:')).map((i) => get<RecordInfo>(i))))
    .catch(() => []);
  let server: RecordInfo[] = [];
  if (connected) {
    const [sims, scenarios] = await Promise.all([
      request<Simulation[]>('/simulations'),
      request<Scenario[]>('/scenarios'),
    ]);
    server = sims
      .filter((s) => s.dataSource !== 'demo' && !samples.some((d) => d.id === s.id))
      .map((s) =>
        serverInfo(
          s,
          scenarios.find((c) => c.id === s.scenarioId)
        )
      );
  }
  return [...server, ...local.filter((i): i is RecordInfo => !!i)]
    .sort((a, b) => b.created.localeCompare(a.created))
    .concat(samples);
}
export async function loadRun(id: string): Promise<Run> {
  const example = samples.find((s) => s.id === id || (id === 'TRI-2025-08-26-001' && s.basin.key === 'NP'));
  if (example) return example;
  if (id.startsWith('local-')) {
    const info = await get<Run>('run:' + id);
    if (!info) throw Error('This simulation is saved in a different browser or was removed.');
    return info;
  }
  const path = simPath(id);
  const [sim, scenarios, timeline, results, impact] = await Promise.all([
    request<Simulation>(path),
    request<Scenario[]>('/scenarios'),
    request<TimelineSummary>(path + '/timeline'),
    request<FloodResult>(path + '/results'),
    request<ImpactSummary>(path + '/impact'),
  ]);
  if (timeline.dataSource === 'demo' || !timeline.timesteps.length)
    throw Error('This simulation has no recorded frames.');
  return {
    ...serverInfo(
      sim,
      scenarios.find((c) => c.id === sim.scenarioId)
    ),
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
      arrival: s.arrivalTimeMin ?? null,
    })),
    balance: results.massBalanceErrorPercent,
    seconds: results.executionTimeSeconds,
    roads: impact.roadMetrics,
  };
}
export async function launch(draft: Draft, progress: (n: number) => void) {
  const basin = basins.find((b) => b.key === draft.basin)!;
  if (draft.mode === 'server') {
    const scenario = await request<Scenario>('/scenarios', {
      studyAreaId: basin.id,
      type: draft.type,
      parameters: draft.parameters,
    });
    const sim = await request<Simulation>('/simulations', {
      scenarioId: scenario.id,
      modelLevel: 'level1',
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
  };
  await set('run:' + meta.id, { ...meta, ...result });
  await set('info:' + meta.id, meta);
  return meta.id;
}
