import { fmt, type Run } from '../../data/model';
export function Breach({ run, index }: { run: Run; index: number }) {
  const p = run.parameters;
  if (!p || run.release || !run.analysis?.injectedM3) return null;
  const f = run.frames[index];
  const ratio = Math.max(0, (f.discharge ?? 0) / Math.max(1, run.analysis.peaks.discharge));
  const opening = run.event.startsWith('Instantaneous')
    ? 1
    : Math.min(1, f.minute / p.breachFormationTimeMin);
  const gap = opening * 32;
  return (
    <figure style={{ margin: 0 }}>
      <svg
        role="img"
        aria-label="Illustrative breach opening and relative discharge"
        viewBox="0 0 240 68"
      >
        <rect width="240" height="68" rx="7" fill="var(--soft)" />
        <path d="M0 0H240V26H0Z" fill="#60bde3" />
        <path
          className="breach-flow"
          d={`M${120 - gap} 25 L${120 + gap} 25 L${120 + ratio * 62} 68 H${120 - ratio * 62}Z`}
          fill="#0e82dc"
          opacity={ratio ? 0.85 : 0}
        />
        <rect y="23" width={120 - gap} height="12" fill="#56657e" />
        <rect x={120 + gap} y="23" width={120 - gap} height="12" fill="#56657e" />
      </svg>
      <figcaption>
        <small>Illustrative breach · {fmt(f.discharge, 1)} m³/s. Opening is schematic.</small>
      </figcaption>
    </figure>
  );
}
