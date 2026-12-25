import { VelocityKey } from './VelocityKey';
import { siteAt } from '../../data/model';
import { Suspense, lazy, useEffect, useState, useRef, type CSSProperties } from 'react';
import { useReplayRecorder } from './useReplayRecorder';
import {
  Video,
  ChevronDown,
  Focus,
  Layers,
  Maximize2,
  Minimize2,
  Minus,
  Mountain,
  Navigation2,
  Pause,
  Play,
  Plus,
  Ruler,
  StepBack,
  StepForward,
  X,
  Triangle,
  RotateCcw,
  MousePointer2,
} from 'lucide-react';
import {
  type Run,
  type Variable,
  type Point,
  type Flood,
  fmt,
  clock,
  palette,
  vars,
  maxValue,
  risk,
} from '../../data/model';
import { IconButton, msg, useDismiss } from '../common/ui';
import { blank, frameData, measure } from './geometry';
import { bases, layersDefault, type Base, type View } from './layers';
const MapCanvas = lazy(() => import('./MapCanvas'));

type Options = {
  run: Run;
  index: number;
  onChange: (i: number) => void;
  initial?: Variable;
  selected?: number;
  onSelect?: (i: number) => void;
  compact?: boolean;
  limit?: number;
};
export function FloodMap({
  run,
  index,
  onChange,
  initial = 'velocity',
  selected = -2,
  onSelect,
  compact,
  limit,
}: Options) {
  const [variable, setVariable] = useState(initial);
  const [base, setBase] = useState<Base>('terrain');
  const [opacity, setOpacity] = useState(0.72);
  const [layers, setLayers] = useState(layersDefault);
  const [full, setFull] = useState(false);
  const [panel, setPanel] = useState('');
  const [data, setData] = useState<Flood>(blank());
  const [error, setError] = useState('');
  const [points, setPoints] = useState<Point[]>([]);
  const [tool, setTool] = useState('');
  const [info, setInfo] = useState('');
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const { begin, recording, container } = useReplayRecorder(run.id + '-' + variable, playing, setError);
  const [bearing, setBearing] = useState(0);
  const view = useRef<View | null>(null);
  const ref = useDismiss(() => setPanel(''));
  const end = run.frames.length - 1,
    frame = run.frames[index];
  const unit = { depth: 'm', velocity: 'm/s', arrival: 'min', extent: '' }[variable];
  const reset = () => {
    setPoints([]);
    setTool('');
    setInfo('');
    onSelect?.(-2);
  };
  const seek = (n: number) => {
    setPlaying(false);
    onChange(n);
  };
  useEffect(() => {
    setVariable(initial);
  }, [initial]);
  useEffect(() => {
    let active = true;
    setError('');
    if (run.source === 'Server') setData(blank());
    frameData(run, index)
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) {
          setData(blank());
          setError(msg(e));
          setPlaying(false);
        }
      });
    return () => {
      active = false;
    };
  }, [index, run]);
  useEffect(() => {
    if (!playing) return;
    if (index === end) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => onChange(index + 1), 1300 / speed);
    return () => clearTimeout(timer);
  }, [playing, index, end, speed, onChange]);
  useEffect(() => {
    if (!full) return;
    document.body.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFull(false);
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      document.body.style.overflow = '';
    };
  }, [full]);
  useEffect(() => {
    if (selected >= -1) {
      setInfo('');
      setTool('');
      setPoints([]);
    }
  }, [selected]);
  function click(p: Point, value?: number) {
    onSelect?.(-2);
    if (tool === 'Distance' || tool === 'Area') {
      setPoints((v) => v.concat([p]));
      return;
    }
    const readout =
      value == null
        ? ''
        : variable === 'extent'
          ? 'Inside extent'
          : vars[variable] + ' ' + fmt(value, 2) + ' ' + unit;
    setInfo(p[1].toFixed(4) + '° N, ' + p[0].toFixed(4) + '° E ' + readout);
    setPoints([p]);
  }
  const place = siteAt(run, selected);
  const report = place
    ? place.name +
      ' · ' +
      risk(place) +
      ' full-run risk · peak ' +
      fmt(place.depth) +
      ' m · ' +
      (place.arrival === null ? 'No arrival' : fmt(place.arrival) + ' min')
    : selected === -1
      ? run.basin.origin
      : info;
  const range = palette[variable];
  return (
    <section
      className={'panel map-card ' + (full ? 'fullscreen ' : '') + (compact ? 'compact' : '')}
      aria-label="Flood map"
    >
      {full && (
        <div className="presentation">
          <strong>{run.basin.name}</strong>
          <span>{run.source === 'Example' ? 'Illustrative replay' : 'Uncalibrated simulation'}</span>
          <span>Depth {fmt(frame.depth, 2)} m</span>
          <span>Area {fmt(frame.area, 2)} km²</span>
          <span>Flow {fmt(frame.discharge, 0)} m³/s</span>
        </div>
      )}
      <div className="map-wrap" ref={container}>
        <Suspense
          fallback={
            <div className="empty" role="status">
              Loading map…
            </div>
          }
        >
          <MapCanvas
            {...{ run, limit, variable, data, opacity, layers, base, selected, tool, points, view }}
            onClick={click}
            onSelect={(i) => {
              if (onSelect) onSelect(i);
              else {
                view.current?.focus(siteAt(run, i)?.coords ?? run.basin.route[0]);
                setInfo(siteAt(run, i)?.name ?? run.basin.origin);
              }
            }}
            onBearing={setBearing}
            onError={(m) => {
              if (m.startsWith('Online tiles')) setBase('terrain');
              setError(m);
            }}
          />
        </Suspense>
        {!compact && (
          <>
            <div className="segmented floating">
              {(Object.keys(vars) as Variable[])
                .filter((k) => k !== 'extent')
                .map((key) => (
                  <button
                    key={key}
                    aria-pressed={variable === key}
                    onClick={() => {
                      setVariable(key);
                      setLayers({ ...layers, flood: true });
                      reset();
                    }}
                  >
                    {vars[key]}
                  </button>
                ))}
            </div>
            <div className="map-controls" ref={ref}>
              <button
                className="floating layer-btn"
                aria-expanded={panel === 'layers'}
                onClick={() => setPanel(panel ? '' : 'layers')}
              >
                <Layers />
                Layers
                <ChevronDown size={14} />
              </button>
              <div className="map-tools floating">
                <IconButton label="Zoom in" onClick={() => view.current?.zoom(1)}>
                  <Plus />
                </IconButton>
                <IconButton label="Zoom out" onClick={() => view.current?.zoom(-1)}>
                  <Minus />
                </IconButton>
                <IconButton
                  label="Reset view"
                  onClick={() => {
                    view.current?.reset();
                    reset();
                  }}
                >
                  <Focus />
                </IconButton>
              </div>
              <div className="map-tools floating">
                <IconButton label="Toggle 3D terrain" onClick={() => view.current?.tilt()}>
                  <Mountain />
                </IconButton>
                <IconButton label="Measure or inspect" onClick={() => setPanel(panel ? '' : 'measure')}>
                  <Ruler />
                </IconButton>
                <IconButton
                  label={full ? 'Exit full screen' : 'Full screen'}
                  onClick={() => setFull(!full)}
                >
                  {full ? <Minimize2 /> : <Maximize2 />}
                </IconButton>
              </div>
              {panel && (
                <div className="floating layer-panel">
                  {panel === 'layers' ? (
                    <>
                      <label>
                        Base map
                        <select
                          value={base}
                          onChange={(e) => {
                            setBase(e.target.value as Base);
                            setError('');
                          }}
                        >
                          {Object.entries(bases).map(([k, v]) => (
                            <option value={k} key={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Flood layer
                        <select
                          value={variable}
                          onChange={(e) => {
                            setVariable(e.target.value as Variable);
                            setLayers({ ...layers, flood: true });
                            reset();
                          }}
                        >
                          {Object.entries(vars).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Opacity · {Math.round(opacity * 100)}%
                        <input
                          type="range"
                          min={0}
                          max={100}
                          aria-label="Flood opacity"
                          value={Math.round(opacity * 100)}
                          onChange={(e) => setOpacity(+e.target.value / 100)}
                        />
                      </label>
                      <small>
                        Select a settlement or zoom in to see mapped buildings. Flood values cover{' '}
                        {run.basin.cell} m cells
                        {run.source === 'Example' ? ' in computed runs. This replay is schematic.' : '.'}
                      </small>
                      {(Object.keys(layers) as (keyof typeof layers)[])
                        .filter((k) => k !== 'infrastructure' || run.facilities?.length)
                        .map((k) => (
                          <label key={k} className="check">
                            <input
                              type="checkbox"
                              checked={layers[k]}
                              onChange={() => setLayers({ ...layers, [k]: !layers[k] })}
                            />
                            {
                              {
                                buildings: 'Building footprints',
                                roads: 'Roads',
                                infrastructure: 'Infrastructure',
                                flood: 'Flood overlay',
                                river: 'River course',
                                source: 'Breach point',
                                settlements: 'Settlements',
                              }[k]
                            }
                          </label>
                        ))}
                    </>
                  ) : (
                    <>
                      {['Inspect', 'Distance', 'Area'].map((t) => (
                        <button
                          key={t}
                          onClick={() => {
                            reset();
                            setPanel('');
                            setTool(t);
                          }}
                        >
                          {t === 'Inspect' ? (
                            <MousePointer2 />
                          ) : t === 'Distance' ? (
                            <Ruler />
                          ) : (
                            <Triangle />
                          )}
                          {t}
                        </button>
                      ))}
                      <button
                        disabled={recording}
                        onClick={() => {
                          reset();
                          setPanel('');
                          if (begin()) {
                            onChange(0);
                            setPlaying(true);
                          }
                        }}
                      >
                        <Video />
                        Record replay
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </>
        )}
        <div className="legend floating">
          {layers.flood ? (
            <>
              <strong>
                {
                  {
                    depth: 'Water depth',
                    velocity: 'Flow velocity',
                    arrival: 'Arrival time',
                    extent: 'Flood extent',
                  }[variable]
                }{' '}
                {unit && '(' + unit + ')'}
              </strong>
              {variable === 'velocity' ? (
                <VelocityKey />
              ) : (
                <div className="ramp">
                  {range.map((c) => (
                    <span key={c} style={{ background: c }} />
                  ))}
                </div>
              )}
              {variable !== 'velocity' && range.length > 1 && (
                <div className="ticks">
                  {[0, 1, 2, 3].map((t) => (
                    <span key={t}>
                      {fmt(
                        ((limit ?? maxValue(run, variable)) * t) / 3,
                        t === 0 || variable === 'arrival' ? 0 : 1
                      )}
                    </span>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>Overlay hidden</>
          )}
        </div>
        {recording && (
          <button className="floating recording" onClick={() => setPlaying(false)}>
            Recording · Stop & save
          </button>
        )}
        <div className="north">
          <Navigation2
            size={21}
            fill="currentColor"
            style={{ transform: 'rotate(' + -bearing + 'deg)' }}
          />
          N
        </div>
        <div className="credits">
          {(layers.buildings || layers.roads) && (
            <a href="https://openfreemap.org/credits/" target="_blank" rel="noreferrer">
              OpenFreeMap · © OpenStreetMap{' '}
            </a>
          )}
          {base === 'satellite'
            ? 'Tiles © Esri'
            : base === 'streets'
              ? 'Esri · HERE · © OpenStreetMap contributors'
              : (run.basin.custom?.source ?? 'Terrain © Mapzen')}
        </div>
        {(tool || report || error) && (
          <div className="floating map-message">
            {error ||
              report ||
              (tool === 'Inspect'
                ? 'Select a point to inspect'
                : tool +
                  ' · ' +
                  (points.length < (tool === 'Area' ? 3 : 2)
                    ? 'Select points on the map'
                    : fmt(measure(points, tool === 'Area'), 2) + (tool === 'Area' ? ' km²' : ' km')))}
            <IconButton
              label="Clear"
              onClick={() => {
                reset();
                setError('');
              }}
            >
              <X />
            </IconButton>
          </div>
        )}
      </div>
      {!compact && (
        <div className="playback">
          <div className="row transport">
            <IconButton label="Restart" className="restart" onClick={() => seek(0)}>
              <RotateCcw />
            </IconButton>
            <IconButton label="Previous frame" disabled={!index} onClick={() => seek(index - 1)}>
              <StepBack fill="currentColor" />
            </IconButton>
            <IconButton
              className="play"
              label={playing ? 'Pause' : 'Play'}
              onClick={() => {
                if (index === end) onChange(0);
                setPlaying(!playing);
              }}
            >
              {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
            </IconButton>
            <IconButton label="Next frame" disabled={index === end} onClick={() => seek(index + 1)}>
              <StepForward fill="currentColor" />
            </IconButton>
          </div>
          <div className="time">
            <strong>{clock(frame.minute)}</strong> / {clock(run.frames[end].minute)}
          </div>
          <input
            className="scrub"
            type="range"
            aria-label="Simulation time"
            min={0}
            max={end}
            value={index}
            style={{ '--progress': (index / end) * 100 + '%' } as CSSProperties}
            onChange={(e) => seek(+e.target.value)}
          />
          <select aria-label="Playback speed" value={speed} onChange={(e) => setSpeed(+e.target.value)}>
            {[0.5, 1, 2, 5].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
        </div>
      )}
    </section>
  );
}
