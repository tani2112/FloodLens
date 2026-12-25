import { useState } from 'react';
import { Link } from 'react-router-dom';
import { kinds, peak, fmt, type Kind, type Run } from '../../data/model';
import { launch, loadRun } from '../../services/api/client';
import { msg, pathFor, useWorkspace } from './ui';

export function Sensitivity({ run }: { run: Run }) {
  const [key, choose] = useState<'breachWidthM' | 'roughnessCoefficient' | 'initialWaterLevelM'>(
    'roughnessCoefficient'
  );
  const [results, show] = useState<Run[]>([]),
    [progress, set] = useState(''),
    [error, fail] = useState('');
  const { refresh } = useWorkspace();
  const type = (Object.keys(kinds) as Kind[]).find((t) => kinds[t] === run.event);
  const p = run.parameters;
  if (!type || !p || !run.analysis?.version.startsWith('level1-1.2')) return null;
  async function sweep() {
    if (!type || !p) return;
    fail('');
    show([]);
    const output: Run[] = [];
    try {
      for (const factor of [0.8, 1, 1.2]) {
        const value = p[key] * factor;
        const ranges = {
          breachWidthM: [1, 5000],
          initialWaterLevelM: [1, 500],
          roughnessCoefficient: [0.005, 0.2],
        };
        if (value < ranges[key][0] || value > ranges[key][1])
          throw Error('Variation exceeds input limits. Select another parameter.');
      }
      for (const factor of [0.8, 1, 1.2]) {
        if (factor === 1) {
          output.push(run);
          continue;
        }
        const id = await launch(
          {
            mode: 'local',
            type,
            parameters: { ...p, [key]: p[key] * factor },
            basin: run.basin.key,
            custom: run.basin.custom ? run.basin : undefined,
            release: run.release,
            facilities: run.facilities,
          },
          (n) => set((factor < 1 ? 'Lower' : 'Upper') + ' run · ' + n + '%')
        );
        output.push(await loadRun(id));
      }
      show(output);
    } catch (e) {
      fail(msg(e));
    } finally {
      set('');
      refresh();
    }
  }
  return (
    <section className="panel pad stack">
      <h2>Sensitivity analysis</h2>
      <p>
        Vary one input by ±20%. Two extra runs are saved in this browser. This range measures input
        sensitivity. Statistical uncertainty remains unknown.
      </p>
      <div className="between">
        <select
          aria-label="Sensitivity input"
          value={key}
          disabled={!!progress}
          onChange={(e) => {
            choose(e.target.value as typeof key);
            show([]);
          }}
        >
          <option value="roughnessCoefficient">Manning’s roughness</option>
          {!run.release && type !== 'natural_blockage' && (
            <option value="breachWidthM">Breach width (m)</option>
          )}
          {!run.release && <option value="initialWaterLevelM">Water head (m)</option>}
        </select>
        <button className="btn" disabled={!!progress} onClick={sweep}>
          {progress || 'Run sensitivity analysis'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {results.map((r) => (
        <div key={r.id} className="between">
          <Link to={pathFor(r.id)}>
            {fmt(r.parameters![key], 4)} {run === r ? '· baseline' : ''}
          </Link>
          <span>
            {fmt(peak(r, 'depth'), 2)} m peak · {fmt(peak(r, 'area'), 3)} km²
          </span>
        </div>
      ))}
      {results.length === 3 && (
        <Link to={'/comparison/' + results[0].id + '/' + results[2].id}>
          Compare lower and upper runs →
        </Link>
      )}
    </section>
  );
}
