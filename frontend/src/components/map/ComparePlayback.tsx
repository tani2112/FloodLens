import { useEffect, useState, useRef } from 'react';
import { clock, fmt, maxValue, vars, type Run, type Variable } from '../../data/model';
import { frameData } from './geometry';
import { msg } from '../common/ui';
import { FloodMap } from './FloodMap';

function nearest(run: Run, t: number) {
  return run.frames.reduce(
    (a, b, i) => (Math.abs(b.minute - t) < Math.abs(run.frames[a].minute - t) ? i : a),
    0
  );
}
function Aligned({ a, b, i, j, mode }: { a: Run; b: Run; i: number; j: number; mode: string }) {
  const [swipe, move] = useState(50),
    canvas = useRef<HTMLCanvasElement>(null);
  const [error, fail] = useState('');
  const limit = Math.max(maxValue(a, 'depth'), maxValue(b, 'depth'));
  const {
    cols,
    rows,
    bounds: [w, s, e, n],
  } = a.basin;
  const [grids, set] = useState<Float32Array[]>([]);
  useEffect(() => {
    let active = true;
    set([]);
    fail('');
    async function depths(run: Run, k: number) {
      const data = new Float32Array(cols * rows);
      for (const f of (await frameData(run, k)).features) {
        const [[x, y], , [u, v]] = f.geometry.coordinates[0];
        const c = Math.floor((((x + u) / 2 - w) * cols) / (e - w)),
          r = Math.floor(((n - (y + v) / 2) * rows) / (n - s));
        data[r * cols + c] = f.properties.depth;
      }
      return data;
    }
    Promise.all([depths(a, i), depths(b, j)])
      .then((d) => {
        if (active) set(d);
      })
      .catch((e) => {
        if (active) fail(msg(e));
      });
    return () => {
      active = false;
    };
  }, [a, b, i, j]);
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    ctx.clearRect(0, 0, cols, rows);
    if (!grids.length) return;
    const [l, r] = grids;
    const delta = mode === 'Difference';
    for (let k = 0; k < l.length; k++) {
      const x = k % cols,
        y = Math.floor(k / cols);
      const d = delta ? r[k] - l[k] : x < (cols * swipe) / 100 ? l[k] : r[k];
      if (!d) continue;
      ctx.fillStyle = delta ? (d > 0 ? '#ca3d1e' : '#005dcb') : '#025cc6';
      ctx.globalAlpha = 0.3 + 0.7 * Math.min(1, Math.abs(d) / limit);
      ctx.fillRect(x, y, 1, 1);
    }
    ctx.globalAlpha = 1;
  }, [grids, swipe, mode, limit]);
  return (
    <div className="stack">
      <div className="aligned-grid" style={{ aspectRatio: cols + '/' + rows }}>
        <canvas width={cols} height={rows} ref={canvas} />
        {mode === 'Swipe' && (
          <>
            <i style={{ left: swipe + '%' }} />
            <input
              aria-label="Swipe across runs"
              type="range"
              min="0"
              max="100"
              value={swipe}
              onChange={(e) => move(+e.target.value)}
            />
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <small>
        {mode === 'Difference'
          ? 'B minus A · orange is deeper, blue is shallower'
          : 'Drag divider · A on left, B on right'}{' '}
        · shading scales to {fmt(limit, 2)} m. North up. White includes cells below the 10 cm display
        threshold, treated as zero.
      </small>
    </div>
  );
}
export function ComparePlayback({ a, b }: { a: Run; b: Run }) {
  const [mode, choose] = useState('Side by side'),
    [v, select] = useState<Variable>('depth');
  const [playing, play] = useState(false),
    [time, seek] = useState(0);
  const end = Math.min(a.frames.at(-1)!.minute, b.frames.at(-1)!.minute);
  const times = Array.from(
    new Set([...a.frames, ...b.frames].map((f) => f.minute).filter((t) => t <= end))
  ).sort((x, y) => x - y);
  const i = nearest(a, times[time]),
    j = nearest(b, times[time]);
  const aligned =
    a.analysis &&
    b.analysis &&
    a.analysis.dataset.sha256 === b.analysis.dataset.sha256 &&
    a.basin.id === b.basin.id;
  useEffect(() => {
    if (!playing) return;
    if (time >= times.length - 1) {
      play(false);
      return;
    }
    const timer = setTimeout(() => seek((t) => t + 1), 1250);
    return () => clearTimeout(timer);
  }, [time, playing]);
  const limit = Math.max(maxValue(a, v), maxValue(b, v));
  return (
    <>
      <div className="between">
        <h2>Linked playback</h2>
        <div className="row">
          {aligned && (
            <select aria-label="Comparison mode" value={mode} onChange={(e) => choose(e.target.value)}>
              {['Side by side', 'Swipe', 'Difference'].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          )}
          {mode === 'Side by side' && (
            <select aria-label="Map layer" value={v} onChange={(e) => select(e.target.value as Variable)}>
              {Object.entries(vars).map(([k, title]) => (
                <option value={k} key={k}>
                  {title}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className="panel pad row">
        <button
          className="btn"
          onClick={() => {
            if (time === times.length - 1) seek(0);
            play(!playing);
          }}
        >
          {playing ? 'Pause' : 'Play both'}
        </button>
        <input
          type="range"
          aria-label="Linked time"
          min={0}
          max={times.length - 1}
          value={time}
          style={{ flex: 1, minWidth: 30 }}
          onChange={(e) => {
            play(false);
            seek(+e.target.value);
          }}
        />
        <strong>{clock(times[time])}</strong>
      </div>
      <small>
        Nearest saved frames · A {clock(a.frames[i].minute)} / B {clock(b.frames[j].minute)} ·{' '}
        {aligned
          ? 'Swipe and difference views use depth only.'
          : 'Difference maps require two computed runs on the same grid.'}
      </small>
      {mode === 'Side by side' ? (
        <div className="two">
          {[a, b].map((run, k) => (
            <div className="stack" key={run.id}>
              <strong>
                {k ? 'B' : 'A'} · {run.basin.name}
              </strong>
              <FloodMap
                compact
                run={run}
                index={k ? j : i}
                initial={v}
                limit={limit}
                onChange={() => {}}
              />
            </div>
          ))}
        </div>
      ) : (
        <Aligned {...{ a, b, i, j, mode }} />
      )}
    </>
  );
}
