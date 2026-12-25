import { VelocityKey } from '../map/VelocityKey';
import { Breach } from './Breach';
import { Component, useEffect, useState, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import { Link } from 'react-router-dom';
import { Pause, Play, RotateCcw, Map } from 'lucide-react';
import {
  clock,
  fmt,
  vars,
  palette,
  maxValue,
  type Run,
  type Flood,
  type Variable,
} from '../../data/model';
import { frameData, blank } from '../map/geometry';
import { FloodMap } from '../map/FloodMap';
import { loadElevation } from '../../services/terrain';
import { IconButton, pathFor, msg } from '../common/ui';
import Scene from './Scene';
type Props = { run: Run; index: number; onChange: (i: number) => void };
class Boundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
function Viewer({ run, index, onChange }: Props) {
  const [z, setZ] = useState<Int16Array>();
  const [error, fail] = useState('');
  const [data, setData] = useState<{ index: number; grid: Flood }>();
  const [info, inspect] = useState('');
  const [playing, play] = useState(false);
  const [variable, select] = useState<Variable>('velocity');
  const [options, toggle] = useState({
    Infrastructure: true,
    Water: true,
    Buildings: true,
    River: true,
    Gradients: false,
    Settlements: true,
    Source: true,
  });
  const [opacity, fade] = useState(0.96);
  const [exaggeration, scale] = useState(1.5);
  const [preset, view] = useState<{ name: string; coords?: number[] }>({ name: 'Basin' });
  const [coverage, report] = useState('');
  const sites = [
    { name: run.basin.origin, coords: run.basin.route[0] },
    ...run.places,
    ...(run.facilities ?? []),
  ];
  const end = run.frames.length - 1;
  useEffect(() => {
    const abort = new AbortController();
    if (run.analysis?.dataset?.sha256 && run.analysis.dataset.sha256 !== run.basin.sha256) {
      fail('Terrain checksum differs from this run.');
      return;
    }
    loadElevation(run.basin, abort.signal)
      .then(setZ)
      .catch((e) => {
        if (!abort.signal.aborted) fail(msg(e));
      });
    return () => abort.abort();
  }, [run]);
  useEffect(() => {
    let active = true;
    inspect('');
    frameData(run, index)
      .then((grid) => {
        if (active) setData({ index, grid });
      })
      .catch((e) => {
        if (active) {
          fail(msg(e));
          play(false);
        }
      });
    return () => {
      active = false;
    };
  }, [run, index]);
  useEffect(() => {
    if (!playing || !z || data?.index !== index) return;
    if (index === end) {
      play(false);
      return;
    }
    const timer = setTimeout(() => onChange(index + 1), 950);
    return () => clearTimeout(timer);
  }, [playing, index, onChange, end, z, data]);
  if (error)
    return (
      <div role="alert" className="panel pad">
        {error} <Link to={pathFor(run.id, 'map')}>Open map</Link>
      </div>
    );
  const unit = { depth: 'm', velocity: 'm/s', arrival: 'min', extent: '' }[variable];
  const ready = data?.index === index;
  return (
    <div className="map-grid twin">
      <section className="panel map-card">
        <div className="scene">
          {z && (
            <Canvas
              frameloop="demand"
              dpr={[1, 1.5]}
              gl={{ antialias: true, alpha: true }}
              camera={{ fov: 46, near: 0.001, far: 150 }}
              onCreated={({ gl }) =>
                gl.domElement.addEventListener('webglcontextlost', () => fail('Graphics context lost.'), {
                  once: true,
                })
              }
            >
              <Scene
                coverage={report}
                {...{ run, z, variable, options, opacity, exaggeration, preset, inspect }}
                data={ready ? data.grid : blank()}
              />
            </Canvas>
          )}
          {(!z || !ready) && (
            <div role="status" className="empty">
              Loading elevation and flood cells…
            </div>
          )}
          <div className="scene-presets row">
            {['Basin', 'Overhead', 'Source'].map((name) => (
              <button className="btn" key={name} onClick={() => view({ name })}>
                {name}
              </button>
            ))}
          </div>
          {options.Water && (
            <div className="legend floating">
              <strong>
                {vars[variable]} {unit} · {run.source === 'Example' ? 'Illustrative' : 'Modelled'}
              </strong>
              {variable === 'velocity' ? (
                <VelocityKey />
              ) : (
                <div className="ramp">
                  {palette[variable].map((c) => (
                    <span key={c} style={{ background: c }} />
                  ))}
                </div>
              )}
              {variable !== 'velocity' && unit && (
                <div className="ticks">
                  <span>0</span>
                  <span>{fmt(maxValue(run, variable), 2)}</span>
                </div>
              )}
            </div>
          )}
          <small className="credits">
            {preset.coords && options.Buildings && 'OpenFreeMap · © OpenStreetMap · '}
            {run.basin.custom?.source ?? 'Terrain © Mapzen'}
          </small>
        </div>
        <div className="row twin-time">
          <IconButton
            label="Reset view"
            onClick={() => {
              view({ name: 'Basin' });
              scale(1.5);
              inspect('');
            }}
          >
            <RotateCcw />
          </IconButton>
          <IconButton
            className="play"
            label={playing ? 'Pause' : 'Play'}
            onClick={() => {
              if (index === end) onChange(0);
              play(!playing);
            }}
          >
            {playing ? <Pause /> : <Play />}
          </IconButton>
          <strong>{clock(run.frames[index].minute)}</strong>
          <input
            aria-label="Simulation time"
            type="range"
            min={0}
            max={end}
            value={index}
            onChange={(e) => {
              play(false);
              onChange(+e.target.value);
            }}
          />
          <Link to={pathFor(run.id, 'map') + '?t=' + index + '&var=' + variable} className="btn">
            <Map />
            2D
          </Link>
        </div>
      </section>
      <aside className="panel pad stack">
        <h2>3D digital twin</h2>
        <label>
          Focus on buildings
          <select
            aria-label="Focus on buildings"
            value={preset.coords ? sites.findIndex((p) => p.coords === preset.coords) : ''}
            onChange={(e) => {
              if (!e.target.value) {
                view({ name: 'Basin' });
                return;
              }
              const site = sites[+e.target.value];
              view({ name: site.name, coords: site.coords });
              scale(1);
              fade(0.54);
              toggle({ ...options, Buildings: true });
            }}
          >
            <option value="">Whole basin</option>
            {sites.map((site, i) => (
              <option value={i} key={i}>
                {site.name}
              </option>
            ))}
          </select>
        </label>
        {preset.coords && options.Buildings && (
          <small role="status">
            {coverage}. OpenStreetMap coverage varies. Water is shown at {run.basin.cell} m grid
            resolution or as illustrative strips in replays.
          </small>
        )}
        <Breach run={run} index={index} />
        <div className="stack">
          <div className="between">
            <small>Frame maximum</small>
            <strong>{fmt(run.frames[index].depth, 2)} m</strong>
          </div>
          <div className="water-level">
            <i style={{ width: (100 * run.frames[index].depth) / maxValue(run, 'depth') + '%' }} />
          </div>
          {run.frames[index].discharge !== null && (
            <>
              <div className="between">
                <small>Source discharge</small>
                <strong>{fmt(run.frames[index].discharge, 1)} m³/s</strong>
              </div>
              <div className="water-level">
                <i
                  style={{
                    width:
                      (100 * run.frames[index].discharge!) /
                        Math.max(1, ...run.frames.map((f) => f.discharge ?? 0)) +
                      '%',
                  }}
                />
              </div>
            </>
          )}
          {options.Gradients && (
            <small>
              {run.source === 'Browser' && run.analysis?.version === 'level1-1.2'
                ? 'Arrows show net outgoing transfer direction for this step.'
                : 'Arrows point down the estimated water surface between wet cells. Momentum may carry flow elsewhere.'}
            </small>
          )}
        </div>
        <small>
          {run.source === 'Example'
            ? 'Illustrative flood corridor on real terrain. Run a simulation for cell-level results.'
            : 'Simulated water depth draped over interpolated elevations. Heights use the same vertical scale.'}
        </small>
        <label className="between">
          Flood layer
          <select value={variable} onChange={(e) => select(e.target.value as Variable)}>
            {Object.entries(vars).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Vertical scale · {fmt(exaggeration, 1)}×
          <input
            type="range"
            min={1}
            max={5}
            step={0.1}
            value={exaggeration}
            onChange={(e) => scale(+e.target.value)}
          />
        </label>
        <label>
          Water opacity · {Math.round(opacity * 100)}%
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={opacity}
            onChange={(e) => fade(+e.target.value)}
          />
        </label>
        <div className="two">
          {(Object.keys(options) as (keyof typeof options)[])
            .filter(
              (k) =>
                (k !== 'Gradients' || run.analysis) &&
                (k !== 'River' || !run.basin.custom) &&
                (k !== 'Infrastructure' || run.facilities?.length)
            )
            .map((k) => (
              <label key={k} className="check">
                <input
                  type="checkbox"
                  checked={options[k]}
                  onChange={() => toggle({ ...options, [k]: !options[k] })}
                />
                {k === 'Gradients' ? 'Flow direction' : k}
              </label>
            ))}
        </div>
        <div>
          <h3>Inspect location</h3>
          <p aria-live="polite">{info || 'Select terrain, a marker or water to inspect it.'}</p>
        </div>
        <small>
          Drag to orbit. Right-drag to pan. Scroll or pinch to zoom. Select a preset to recenter.
        </small>
      </aside>
    </div>
  );
}
export default function Twin(props: Props) {
  const [supported] = useState(() => {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      return !!gl;
    } catch {
      return false;
    }
  });
  const fallback = (
    <>
      <p className="notice">3D rendering is unavailable on this device. Explore the same frame in 2D.</p>
      <FloodMap {...props} />
    </>
  );
  return supported ? (
    <Boundary fallback={fallback}>
      <Viewer {...props} />
    </Boundary>
  ) : (
    fallback
  );
}
