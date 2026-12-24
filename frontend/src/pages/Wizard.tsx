import { useState, useRef, useEffect } from 'react';
import { useNavigate, Link, useParams, Navigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Play, LoaderCircle, Monitor, Server } from 'lucide-react';
import {
  initial,
  basins,
  type Draft,
  type Kind,
  type Parameters,
  fmt,
  kinds,
  discharge,
} from '../data/model';
import { Modal, msg, pathFor, useWorkspace } from '../components/common/ui';
import { launch } from '../services/api/client';
import { newPath } from '../components/layout/TopNav';
const steps = ['study-area', 'scenario', 'model', 'review'];
const titles = ['Study area', 'Scenario', 'Model', 'Review'];
const fields: [keyof Parameters, string, string, number, number, number][] = [
  ['initialWaterLevelM', 'Water head', 'm', 1, 500, 0.1],
  ['reservoirVolumeMm3', 'Reservoir volume', 'Mm³', 0.1, 10000, 0.1],
  ['breachWidthM', 'Breach width', 'm', 1, 5000, 1],
  ['breachFormationTimeMin', 'Breach formation time', 'min', 1, 720, 1],
  ['simulationDurationHr', 'Duration', 'hours', 0.05, 12, 0.05],
  ['roughnessCoefficient', 'Manning’s roughness', 'n', 0.005, 0.2, 0.001],
];
export function ParametersList({ p }: { p: Parameters }) {
  return (
    <dl>
      {fields.map(([k, label, unit]) => (
        <div key={k} className="pair">
          <dt>{label}</dt>
          <dd>
            {p[k]} {unit}
          </dd>
        </div>
      ))}
    </dl>
  );
}
const stored = 'floodlens:draft';
function retrieve(): Draft {
  try {
    const d = JSON.parse(sessionStorage.getItem(stored) || 'null');
    if (
      d?.parameters &&
      Object.hasOwn(kinds, d.type) &&
      ['local', 'server'].includes(d.mode) &&
      basins.some((b) => b.key === d.basin)
    )
      return d;
  } catch {}
  return { basin: 'NP', parameters: initial, mode: 'local', type: 'glof' };
}
export function Wizard() {
  const { step } = useParams(),
    idx = steps.indexOf(step!);
  const [query] = useSearchParams();
  const { connected, refresh } = useWorkspace();
  const [draft, set] = useState<Draft>(retrieve);
  const [confirm, setConfirm] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const running = useRef(false),
    active = useRef(false);
  const navigate = useNavigate();
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    const pick = basins.find((b) => b.id === query.get('studyAreaId'));
    if (pick) set((d) => ({ ...d, basin: pick.key, type: pick.key === 'NP' ? 'glof' : 'dam_break' }));
  }, [query]);
  useEffect(() => {
    sessionStorage.setItem(stored, JSON.stringify(draft));
  }, [draft]);
  const basin = basins.find((b) => b.key === draft.basin)!;
  const update = (v: Partial<Draft>) => set((d) => ({ ...d, ...v }));
  const p = draft.parameters;
  const jump = (to: number) => '/simulations/new/' + steps[to];
  async function submit() {
    if (running.current) return;
    running.current = true;
    setConfirm(false);
    setProgress(0);
    setError('');
    try {
      const id = await launch(draft, setProgress);
      refresh();
      if (active.current) navigate(pathFor(id, draft.mode === 'local' ? 'overview' : 'progress'));
    } catch (e) {
      setError(msg(e));
      setProgress(null);
      running.current = false;
    }
  }
  if (idx > 1 && fields.some(([k, , , min, max]) => !Number.isFinite(p[k]) || p[k] < min || p[k] > max)) {
    return <Navigate to={jump(1)} replace />;
  }
  if (idx < 0) return <Navigate to={newPath} replace />;
  return (
    <div className="narrow stack">
      <div className="between">
        <h1>New simulation</h1>
        <Link to="/simulations">Close</Link>
      </div>
      <div className="steps">
        {titles.map((title, i) => (
          <button
            key={title}
            disabled={i >= idx || progress !== null}
            className={i <= idx ? 'visited' : ''}
            onClick={() => navigate(jump(i))}
          >
            <span>{i < idx ? <Check /> : i + 1}</span>
            {title}
          </button>
        ))}
      </div>
      <form
        className="panel pad stack"
        key={step}
        onSubmit={(e) => {
          e.preventDefault();
          if (idx === 3) setConfirm(true);
          else navigate(jump(idx + 1));
        }}
      >
        {idx === 0 && (
          <>
            <div>
              <h2>Choose a study area</h2>
              <p>The selected basin determines the terrain, breach location and settlements.</p>
            </div>
            <div className="area-grid">
              {basins.map((b) => (
                <button
                  type="button"
                  className="choice basin-choice"
                  aria-pressed={b.key === basin.key}
                  key={b.id}
                  onClick={() => update({ basin: b.key, type: b.key === 'NP' ? 'glof' : 'dam_break' })}
                >
                  <img src={'/terrain/' + b.key + '.webp'} alt="" />
                  <span>
                    <strong>{b.name}</strong>
                    <small>{b.location}</small>
                  </span>
                  {basin.key === b.key && <Check />}
                </button>
              ))}
            </div>
          </>
        )}
        {idx === 1 && (
          <>
            <div>
              <h2>Configure the flood scenario</h2>
              <p>
                {basin.name} · {basin.origin}
              </p>
            </div>
            <label>
              Failure mechanism
              <select value={draft.type} onChange={(e) => update({ type: e.target.value as Kind })}>
                {Object.entries(kinds).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <div className="two">
              {fields.map(([k, label, unit, min, max, step]) => (
                <label key={k}>
                  {label} ({unit})
                  <input
                    name={k}
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    required
                    defaultValue={p[k]}
                    onChange={(e) => update({ parameters: { ...p, [k]: +e.target.value } })}
                  />
                </label>
              ))}
            </div>
            <div className="notice between">
              <span>
                Estimated peak inflow{' '}
                <strong>
                  {Number.isFinite(discharge(draft.type, p)) ? fmt(discharge(draft.type, p), 0) : '—'} m³/s
                </strong>
              </span>
              <button
                type="button"
                onClick={(e) => {
                  const form = e.currentTarget.form!;
                  fields.forEach(([k]) => {
                    (form.elements.namedItem(k) as HTMLInputElement).value = String(initial[k]);
                  });
                  update({ parameters: initial });
                }}
              >
                Reset values
              </button>
            </div>
            <small>
              Estimated peak before the reservoir volume limit. Piping uses head and volume to estimate peak
              inflow. Width applies to the other mechanisms.
            </small>
          </>
        )}
        {idx === 2 && (
          <>
            <div>
              <h2>Level 1 · 2D diffusive wave</h2>
              <p>
                Routes water between neighbouring cells on a {basin.cell} m grid. Each run saves the flood
                extent, timeline and settlement exposure.
              </p>
            </div>
            <h3>Run and save on</h3>
            <div className="two">
              <button
                type="button"
                className="choice"
                aria-pressed={draft.mode === 'local'}
                onClick={() => update({ mode: 'local' })}
              >
                <Monitor />
                <span>
                  This browser<small>Saved on this device in browser storage</small>
                </span>
              </button>
              <button
                type="button"
                className="choice"
                disabled={!connected}
                aria-pressed={draft.mode === 'server'}
                onClick={() => update({ mode: 'server' })}
              >
                <Server />
                <span>
                  FloodLens server
                  <small>{connected ? 'Saved in the connected database' : 'FastAPI is offline'}</small>
                </span>
              </button>
            </div>
            <p>
              Only the Level 1 solver is implemented. These coarse estimates are for exploring scenarios.
            </p>
          </>
        )}
        {idx === 3 && (
          <>
            <h2>Review simulation</h2>
            <div className="two">
              <div>
                <h3>{basin.name}</h3>
                <p>{basin.location}</p>
                <dl>
                  <dt>Failure</dt>
                  <dd>{kinds[draft.type]}</dd>
                  <dt>Grid</dt>
                  <dd>{basin.cell} m</dd>
                  <dt>Solver</dt>
                  <dd>Level 1 · {draft.mode === 'local' ? 'Browser' : 'Server'}</dd>
                </dl>
              </div>
              <div>
                <h3>Inputs</h3>
                <ParametersList p={p} />
              </div>
            </div>
            {progress !== null && (
              <div className="notice row" role="status">
                <LoaderCircle className="spin" />
                {draft.mode === 'local'
                  ? 'Running in this browser · ' + progress + '%'
                  : 'Running on the server…'}
              </div>
            )}
            {error && <div role="alert">{error}</div>}
          </>
        )}
        <div className="between form-end">
          {idx > 0 ? (
            <button
              className="btn"
              disabled={progress !== null}
              type="button"
              onClick={() => navigate(jump(idx - 1))}
            >
              <ArrowLeft />
              Back
            </button>
          ) : (
            <Link to="/" className="btn">
              Cancel
            </Link>
          )}
          <button
            className="btn primary"
            disabled={progress !== null || (idx >= 2 && draft.mode === 'server' && !connected)}
            type="submit"
          >
            {idx === 3 ? (
              <>
                <Play />
                Run simulation
              </>
            ) : (
              <>
                Continue
                <ArrowRight />
              </>
            )}
          </button>
        </div>
      </form>
      {confirm && (
        <Modal title="Start simulation?" close={() => setConfirm(false)}>
          <p>
            {basin.name} · {p.simulationDurationHr} hours. Results will be stored{' '}
            {draft.mode === 'server' ? 'on the connected server' : 'in this browser'}.
          </p>
          <div className="between">
            <button className="btn" onClick={() => setConfirm(false)}>
              Edit inputs
            </button>
            <button className="btn primary" onClick={submit}>
              Confirm and run
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
