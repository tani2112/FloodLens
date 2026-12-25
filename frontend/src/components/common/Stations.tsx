import { useState } from 'react';
import { fmt, type Run } from '../../data/model';
import { msg } from './ui';

async function observations(file: File) {
  if (file.size > 500000) throw Error('Choose a file under 500 kB.');
  const [header, ...lines] = (await file.text()).trim().split(/\r?\n/);
  if (header !== 'time_utc,rain_mm,stage_m,discharge_m3s' || lines.length < 2)
    throw Error('Expected the displayed header and at least two observations.');
  let previous = -Infinity;
  const rows = lines.map((line, i) => {
    const fields = line.split(','),
      [stamp, rain, stage, q] = fields,
      t = Date.parse(stamp);
    if (
      fields.length !== 4 ||
      !stamp.endsWith('Z') ||
      !Number.isFinite(t) ||
      t <= previous ||
      fields.slice(1).some((x) => !x.trim() || !Number.isFinite(+x)) ||
      +rain < 0 ||
      +q < 0
    )
      throw Error('Check UTC time and measurements on row ' + (i + 2));
    previous = t;
    return { stamp, t, rain: +rain, stage: +stage, q: +q };
  });
  return rows;
}
export function Stations({ run }: { run: Run }) {
  const [rows, show] = useState<Awaited<ReturnType<typeof observations>>>([]),
    [error, fail] = useState('');
  const max = Math.max(1, ...rows.map((r) => r.q), ...run.frames.map((f) => f.discharge ?? 0));
  const end = run.frames.at(-1)!.minute * 60000;
  return (
    <div className="panel pad stack">
      <h2>Rain and river gauge observations</h2>
      <p>
        Upload one station’s CSV with interval rainfall and measured river levels. The first timestamp
        defines scenario start. Compare inflow only for a gauge at the breach. Rainfall is context and
        does not drive the solver.
      </p>
      <code style={{ overflowWrap: 'anywhere' }}>time_utc,rain_mm,stage_m,discharge_m3s</code>
      <input
        type="file"
        aria-label="Station readings"
        accept=".csv"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          fail('');
          show([]);
          try {
            show(await observations(file));
          } catch (e) {
            fail(msg(e));
          }
        }}
      />
      {error && <p role="alert">{error}</p>}
      {!!rows.length && (
        <>
          <small>
            {rows[0].stamp} – {rows.at(-1)!.stamp} · supplied observations
          </small>
          <dl>
            <dt>Total rain</dt>
            <dd>{fmt(rows.reduce((a, b) => a + b.rain, 0))} mm</dd>
            <dt>Peak gauge stage</dt>
            <dd>{fmt(Math.max(...rows.map((r) => r.stage)), 2)} m</dd>
            <dt>Peak discharge</dt>
            <dd>{fmt(Math.max(...rows.map((r) => r.q)))} m³/s</dd>
          </dl>
          <svg role="img" aria-label="Gauge and scenario flow" viewBox="0 0 400 112">
            {run.frames.every((f) => f.discharge !== null) && (
              <polyline
                fill="none"
                stroke="#2e6bea"
                strokeWidth={2}
                points={run.frames
                  .map((f) =>
                    [((f.minute * 60000) / end) * 400, 106 - (100 * f.discharge!) / max].join(',')
                  )
                  .join(' ')}
              />
            )}
            <polyline
              fill="none"
              stroke="#e38b1c"
              strokeWidth={2}
              points={rows
                .map((r) => [((r.t - rows[0].t) / end) * 400, 106 - (100 * r.q) / max].join(','))
                .join(' ')}
            />
          </svg>
          <small>
            Orange · gauge | Blue · scenario inflow where recorded | 0–{fmt(max)} m³/s over the simulation
          </small>
        </>
      )}
    </div>
  );
}
