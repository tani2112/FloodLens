import { useMemo } from 'react';
import { fmt, type Draft } from '../../data/model';
import { inflowCurve } from '../../services/inflow';
export function InflowPreview({ draft }: { draft: Draft }) {
  const summary = useMemo(() => {
    const p = draft.parameters,
      end = p.simulationDurationHr * 3600,
      dt = p.timeStepSeconds;
    if (
      !(dt >= 1 && dt <= 5 && end > 0 && end <= 43200) ||
      (draft.release && draft.release.points.at(-1)![0] < end)
    )
      return;
    const next = inflowCurve(draft),
      bins = Math.min(180, Math.ceil(end / dt)),
      values = Array<number>(bins).fill(0);
    let volume = 0;
    for (let time = 0; time < end; time += dt) {
      const step = Math.min(end - time, dt),
        v = next(time, step),
        i = Math.min(bins - 1, Math.floor((bins * time) / end));
      volume += step * v;
      values[i] = Math.max(values[i], v);
    }
    const peak = Math.max(...values);
    return Number.isFinite(peak)
      ? {
          volume,
          peak,
          line: values
            .map((v, i) => (179 * i) / Math.max(1, bins - 1) + ',' + (46 - (43 * v) / (peak || 1)))
            .join(' '),
        }
      : undefined;
  }, [draft]);
  if (!summary) return null;
  return (
    <div className="panel pad">
      <div className="between">
        <strong>Applied inflow</strong>
        <small>
          Peak {fmt(summary.peak)} m³/s · {fmt(summary.volume, 0)} m³ released
        </small>
      </div>
      <svg
        width="100%"
        height="92"
        viewBox="0 0 179 48"
        preserveAspectRatio="none"
        role="img"
        aria-label="Inflow after volume limit"
      >
        <polyline
          points={summary.line}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="between">
        <small>0 min</small>
        <small>Maximum step average per interval</small>
        <small>{fmt(draft.parameters.simulationDurationHr * 60, 0)} min</small>
      </div>
    </div>
  );
}
