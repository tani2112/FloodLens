import { siteAt } from '../../data/model';
import { colors, risk, shade, type Flood, type Point, type Run, type Variable } from '../../data/model';
import { blank } from './geometry';

export const bases = {
  terrain: 'Terrain',
  satellite: 'Satellite (online)',
  streets: 'Streets (online)',
  light: 'Light',
  dark: 'Dark',
};
export type Base = keyof typeof bases;
export const layersDefault = {
  buildings: true,
  roads: true,
  infrastructure: true,
  flood: true,
  settlements: true,
  river: true,
  source: true,
};
export type View = {
  zoom: (d: number) => void;
  reset: () => void;
  tilt: () => void;
  focus: (p: Point) => void;
};
export type MapProps = {
  limit?: number;
  run: Run;
  data: Flood;
  variable: Variable;
  opacity: number;
  layers: typeof layersDefault;
  base: Base;
  points: Point[];
  tool: string;
  selected: number;
  onSelect: (i: number) => void;
  onClick: (p: Point, value?: number) => void;
  view: React.MutableRefObject<View | null>;
  onError: (msg: string) => void;
  onBearing: (degrees: number) => void;
};
export const tiles = {
  satellite:
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  streets:
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
};
export function marker(run: Run, i: number, onSelect: () => void) {
  const p = siteAt(run, i);
  const el = document.createElement('button');
  el.className = 'site-label ' + (i < 0 ? 'origin' : i % 2 ? 'right' : 'left');
  if (i >= run.places.length) el.classList.add('facility');
  el.type = 'button';
  el.style.setProperty('--dot', p ? colors[risk(p)] : '#173456');
  el.ariaLabel = p?.name ?? run.basin.origin;
  const text = document.createElement('span');
  text.textContent = p?.name ?? 'Breach point';
  el.append(text);
  el.onclick = (e) => {
    e.stopPropagation();
    onSelect();
  };
  return el;
}
export function colored(props: MapProps) {
  return {
    ...props.data,
    features: props.data.features.map((f) => ({
      ...f,
      properties: {
        ...f.properties,
        color: shade(
          props.run,
          props.variable,
          props.variable === 'extent' ? 0 : (f.properties[props.variable] ?? 0),
          props.limit
        ),
      },
    })),
  };
}
export const lines = (points: Point[]) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'LineString' as const, coordinates: points },
});
export function shape(p: MapProps) {
  if (p.points.length > 2 && p.tool === 'Area')
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'Polygon' as const, coordinates: [[...p.points, p.points[0]]] },
    };
  return p.points.length > 1 ? lines(p.points) : blank();
}
