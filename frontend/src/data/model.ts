import sampleImpact from './nepal-impact.json';
import catalog from './basins.json';
import type { FeatureCollection, Polygon } from 'geojson';

export type Basin = typeof catalog.NP & { custom?: { values: number[]; image: string; source: string } };
export const basins: Basin[] = Object.values(catalog);
export const nepal = catalog.NP;
export const examples = basins.filter((b) => b.example);
export type Point = number[];
export type Place = {
  name: string;
  coords: Point;
  depth: number;
  velocity?: number;
  firstExposure?: number | null;
  arrival: number | null;
};
export type Frame = {
  minute: number;
  label?: string;
  depth: number;
  velocity: number;
  area: number;
  discharge: number | null;
};
export type Metric = 'depth' | 'velocity' | 'area' | 'discharge';
export type Variable = 'depth' | 'velocity' | 'arrival' | 'extent';
export type Flood = FeatureCollection<
  Polygon,
  { depth: number; velocity: number; arrival: number | null; flowX?: number; flowY?: number }
>;
export type Cell = [
  index: number,
  depth: number,
  velocity: number,
  arrival: number,
  flowX?: number,
  flowY?: number,
];
export const kinds = {
  glof: 'Glacial lake outburst flood',
  dam_break: 'Overtopping breach',
  natural_blockage: 'Piping breach',
  water_release: 'Instantaneous collapse · exponential drawdown',
};
export type Kind = keyof typeof kinds;
export const initial = {
  timeStepSeconds: 5,
  initialWaterLevelM: 38,
  reservoirVolumeMm3: 14.6,
  breachWidthM: 85,
  breachFormationTimeMin: 18,
  simulationDurationHr: 2.25,
  roughnessCoefficient: 0.035,
};
export type Parameters = typeof initial;
export type Release = { name: string; points: [number, number][] };
export type Facility = {
  coords: Point;
  name: string;
  category: string;
  population?: number;
  source?: string;
};
export type Draft = {
  custom?: Basin;
  level?: 'level1' | 'level2';
  facilities?: Facility[];
  release?: Release;
  projectId?: string;
  basin: string;
  type: Kind;
  parameters: Parameters;
  mode: 'local' | 'server';
};
export type RecordInfo = {
  id: string;
  basin: Basin;
  event: string;
  created: string;
  source: 'Example' | 'Browser' | 'Server';
  status: string;
  parameters?: Parameters;
  release?: Release;
};
export type Analysis = {
  injectedM3?: number;
  version: string;
  model: string;
  timeStepSeconds: number;
  extentThresholdM: number;
  arrivalThresholdM: number;
  peaks: Record<Metric, number>;
  peakMinutes: Record<Metric, number | null>;
  steps: number;
  cumulativeAreaKm2: number;
  finalAreaKm2: number;
  crs: string;
  cellSizeM: number;
  dataset: {
    id: string;
    sha256: string;
    source: string;
    rows: number;
    cols: number;
    acquisitionDate: string | null;
  };
};
export type Run = RecordInfo & {
  analysis?: Analysis;
  frames: Frame[];
  places: Place[];
  facilities?: (Facility & Place)[];
  balance?: number;
  seconds?: number;
  cells?: Cell[][];
  roads?: {
    affectedRoadsLengthKm: number;
    totalNetworkLengthKm: number;
    affectedSegments: { name: string; affectedLengthKm: number }[];
  };
};
export const samples: Run[] = examples.map((b) => ({
  id: b.example,
  basin: b,
  event: b.event,
  created: b.example.slice(3, 13) + 'T00:00:00Z',
  roads: b.key === 'NP' ? sampleImpact.roads : undefined,
  source: 'Example',
  status: 'completed',
  frames: b.frames,
  places: b.places,
}));
export function fmt(value: number | null, digits = 1) {
  return value === null
    ? '—'
    : value.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
export function clock(min: number) {
  const seconds = Math.round(min * 60),
    n = Math.floor(seconds / 60);
  return [Math.floor(n / 60), n % 60, ...(seconds % 60 ? [seconds % 60] : [])]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');
}
export const risk = (p: Place) =>
  p.depth < 0.1
    ? 'None'
    : p.depth < 0.3
      ? 'Low'
      : p.depth < 1
        ? 'Moderate'
        : p.depth < 2.5 && (p.arrival ?? Infinity) >= 15
          ? 'High'
          : 'Critical';
export const levels = ['Critical', 'High', 'Moderate', 'Low', 'None'] as const;
export const colors = {
  Critical: '#e44a55',
  High: '#f48a30',
  Moderate: '#e1af23',
  Low: '#28a78d',
  None: '#8192a6',
};
export const peak = (run: Run, key: Metric) => Math.max(...run.frames.map((f) => f[key] ?? 0));
export const discharge = (kind: Kind, p: Parameters) => {
  const h = p.initialWaterLevelM,
    vol = p.reservoirVolumeMm3 * 1e6,
    w = p.breachWidthM,
    weir = 1.7 * w * h ** 1.5;
  switch (kind) {
    case 'dam_break':
      return Math.max(0.607 * vol ** 0.295 * h ** 1.24, weir);
    case 'natural_blockage':
      return Math.max(500, 1154 * ((vol * h) / 1e6) ** 0.412);
    case 'water_release':
      return Math.max(1000, (8 / 27) * w * Math.sqrt(9.81) * h ** 1.5);
    default:
      return Math.min(weir, (2 * vol) / (90 * p.breachFormationTimeMin));
  }
};
export const metrics = {
  depth: { title: 'Max depth', unit: 'm', color: '#2366e7' },
  velocity: { title: 'Flow velocity', unit: 'm/s', color: '#089e96' },
  area: { title: 'Flooded area', unit: 'km²', color: '#8059d8' },
  discharge: { title: 'Discharge', unit: 'm³/s', color: '#e98726' },
};
export const vars = { depth: 'Depth', velocity: 'Velocity', arrival: 'Arrival time', extent: 'Extent' };
export const speedBands = [0, 0.5, 1, 2, 3, 6];
export const palette = {
  depth: ['#a3efff', '#56d8ff', '#13affa', '#1180ed', '#075ed5', '#183caa'],
  velocity: ['#125bec', '#00caf4', '#ffdf27', '#ff8816', '#ed2334', '#9d073a'],
  arrival: ['#6029b1', '#8541db', '#9b6de7', '#ac90fc', '#c8b5ff', '#ded2fa'],
  extent: ['#0077ea'],
};
export const maxValue = (run: Run, key: Variable) =>
  key === 'extent' ? 1 : key === 'arrival' ? run.frames.at(-1)!.minute : Math.max(0.1, peak(run, key));
export function shade(run: Run, key: Variable, num: number, limit = maxValue(run, key)) {
  const ramp = palette[key];
  if (key === 'velocity') return ramp[speedBands.slice(1).filter((t) => num >= t).length];
  return ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor((num / limit) * ramp.length)))];
}

export function siteAt(run: Run, index: number) {
  return run.places[index] ?? run.facilities?.[index - run.places.length];
}
