import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, MoveVertical, Scan, Waves } from 'lucide-react';
import { clock, fmt, metrics, peak, type Metric, type Run } from '../../data/model';
import { pathFor } from './ui';

const icons = { depth: MoveVertical, velocity: Waves, area: Scan, discharge: Activity };
function Trace({
  run,
  metric,
  index,
  large = false,
}: {
  run: Run;
  metric: Metric;
  index: number;
  large?: boolean;
}) {
  const uid = 'line' + useId().replaceAll(':', '');
  const frames = run.frames;
  const color = 'var(--plot-' + metric + ', ' + metrics[metric].color + ')';
  const max = peak(run, metric) || 1;
  const coords = frames.map((f) => [
    (100 * f.minute) / (frames.at(-1)!.minute || 1),
    39 - ((f[metric] ?? 0) * 35) / max,
  ]);
  const line = coords
    .map(([x, y], i) => {
      if (!i) return 'M ' + x + ' ' + y;
      const [px, py] = coords[i - 1],
        mid = (x + px) / 2;
      return 'C ' + mid + ' ' + py + ' ' + mid + ' ' + y + ' ' + x + ' ' + y;
    })
    .join(' ');
  const [x, y] = coords[index];
  return (
    <div className={large ? 'trace large' : 'trace'}>
      <svg aria-hidden="true" viewBox="0 0 100 43" preserveAspectRatio="none">
        <defs>
          <linearGradient id={uid} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={color} stopOpacity=".23" />
            <stop offset="100%" stopColor={color} stopOpacity=".01" />
          </linearGradient>
        </defs>
        {large &&
          [4, 13, 22, 31, 40].map((v) => (
            <path
              key={v}
              d={'M0 ' + v + 'h100'}
              vectorEffect="non-scaling-stroke"
              stroke="var(--line)"
              strokeDasharray="4 4"
            />
          ))}
        <path d={line + ' L100 43 H0 Z'} fill={'url(#' + uid + ')'} />
        <path
          d={line}
          fill="none"
          stroke={color}
          vectorEffect="non-scaling-stroke"
          strokeWidth={large ? 2.4 : 1.85}
          strokeLinecap="round"
        />
      </svg>
      <span
        className="chart-point"
        style={{ left: x + '%', top: (y / 43) * 100 + '%', background: color }}
      />
    </div>
  );
}
export function Stats({ run, index }: { run: Run; index: number }) {
  return (
    <div className="stats">
      {(Object.keys(metrics) as Metric[]).map((key) => {
        const f = run.frames[index],
          m = metrics[key],
          Icon = icons[key];
        const missing = f[key] === null;
        return (
          <Link
            to={pathFor(run.id, 'results') + '?metric=' + key + '&t=' + index}
            key={key}
            className="panel stat"
          >
            <div>
              <span className="stat-label">
                <Icon color={'var(--plot-' + key + ', ' + m.color + ')'} />
                {m.title}
              </span>
              <strong className={(f[key] ?? 0) >= 10000 ? 'long' : ''}>
                {fmt(f[key], key === 'discharge' ? 0 : (f[key] ?? 0) > 0 && (f[key] ?? 0) < 0.1 ? 3 : 1)}{' '}
                <small>{m.unit}</small>
              </strong>
            </div>
            {!missing && <Trace run={run} index={index} metric={key} />}
          </Link>
        );
      })}
    </div>
  );
}
export function Chart({
  run,
  index,
  onChange,
  initial = 'depth',
}: {
  run: Run;
  index: number;
  onChange: (n: number) => void;
  initial?: Metric;
}) {
  const [metric, setMetric] = useState<Metric>(initial);
  useEffect(() => setMetric(initial), [initial]);
  const f = run.frames[index],
    m = metrics[metric];
  const end = run.frames.at(-1)!.minute;
  return (
    <div className="panel pad chart">
      <div className="between">
        <h2>Flood progression</h2>
        <select
          aria-label="Chart metric"
          value={metric}
          onChange={(e) => setMetric(e.target.value as Metric)}
        >
          {Object.entries(metrics).map(([key, v]) => (
            <option value={key} key={key}>
              {v.title}
            </option>
          ))}
        </select>
      </div>
      <p>
        {fmt(f[metric], metric === 'discharge' ? 0 : 2)} {m.unit} at {clock(f.minute)} · Peak{' '}
        {fmt(peak(run, metric))} {m.unit}
      </p>
      <div
        className="plot"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect(),
            time = (end * (e.clientX - r.left)) / r.width;
          onChange(
            run.frames.reduce(
              (best, v, i) =>
                Math.abs(time - v.minute) < Math.abs(time - run.frames[best].minute) ? i : best,
              0
            )
          );
        }}
      >
        <Trace run={run} index={index} metric={metric} large />
        <div className="ticks">
          {[0, 0.25, 0.5, 0.75, 1].map((x) => (
            <span key={x}>{clock(end * x)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
