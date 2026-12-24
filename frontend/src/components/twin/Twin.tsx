import { Component, useEffect, useState, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import { Link } from 'react-router-dom';
import { Pause, Play, RotateCcw, Map } from 'lucide-react';
import { clock, fmt, vars, palette, maxValue, type Run, type Flood, type Variable } from '../../data/model';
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
  const [variable, select] = useState<Variable>('depth');
  const [options, toggle] = useState({
    Infrastructure: true,
    Water: true,
    River: true,
    Settlements: true,
    Source: true,
  });
  const [opacity, fade] = useState(0.96);
  const [exaggeration, scale] = useState(1.5);
  const [preset, view] = useState({ name: 'Basin' });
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
              camera={{ fov: 46, near: 0.01, far: 150 }}
              onCreated={({ gl }) =>
                gl.domElement.addEventListener('webglcontextlost', () => fail('Graphics context lost.'), {
                  once: true,
                })
              }
            >
              <Scene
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
              <div className="ramp">
                {palette[variable].map((c) => (
                  <span key={c} style={{ background: c }} />
                ))}
              </div>
              {unit && (
                <div className="ticks">
                  <span>0</span>
                  <span>{fmt(maxValue(run, variable), 2)}</span>
                </div>
              )}
            </div>
          )}
          <small className="credits">Terrain © Mapzen</small>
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
        <small>
          {run.source === 'Example'
            ? 'Illustrative flood corridor on real terrain. Run a simulation for cell-level results.'
            : 'Level 1 · Water depth draped over interpolated elevations. Heights use the same vertical scale.'}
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
            .filter((k) => k !== 'Infrastructure' || run.facilities?.length)
            .map((k) => (
              <label key={k} className="check">
                <input
                  type="checkbox"
                  checked={options[k]}
                  onChange={() => toggle({ ...options, [k]: !options[k] })}
                />
                {k}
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
