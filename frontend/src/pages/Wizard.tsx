import { InflowPreview } from '../components/common/InflowPreview';
import { lazy, Suspense, useState, useRef, useEffect } from 'react';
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
import { readFacilities } from '../services/facilities';
import { readRelease } from '../services/release';
import { launch } from '../services/api/client';
import { newPath } from '../components/layout/TopNav';
const AreaPicker = lazy(() => import('../components/map/AreaPicker'));
const steps = ['study-area', 'scenario', 'model', 'review'];
const titles = ['Study area', 'Scenario', 'Model', 'Review'];
const fields: [keyof Parameters, string, string, number, number, number][] = [
  ['initialWaterLevelM', 'Water head', 'm', 1, 500, 0.1],
  ['reservoirVolumeMm3', 'Reservoir volume', 'Mm³', 0.1, 10000, 0.1],
  ['breachWidthM', 'Breach width', 'm', 1, 5000, 1],
  ['breachFormationTimeMin', 'Breach formation time', 'min', 1, 720, 1],
  ['simulationDurationHr', 'Duration', 'hours', 0.05, 12, 0.05],
  ['timeStepSeconds', 'Time step', 's', 1, 5, 1],
  ['roughnessCoefficient', 'Manning’s roughness', 'n', 0.005, 0.2, 0.001],
];
export function ParametersList({ p }: { p: Parameters }) {
  return (
    <dl>
      {fields.map(([k, label, unit]) => (
        <div key={k} className="pair">
          <dt>{label}</dt>
          <dd>
            {p[k] ?? '—'} {unit}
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
      (d.custom || basins.some((b) => b.key === d.basin))
    )
      return { ...d, parameters: { ...initial, ...d.parameters } };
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
  const [facilityError, setFacilityError] = useState('');
  const [fileError, badFile] = useState(''),
    [loading, reading] = useState(false);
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
    if (idx === 0) {
      const project = query.get('project') ?? undefined;
      set((d) => ({ ...d, projectId: project, mode: project && !d.custom ? 'server' : d.mode }));
    }
    const pick = basins.find((b) => b.id === query.get('studyAreaId'));
    if (pick)
      set((d) => ({
        ...d,
        facilities: pick.key === d.basin ? d.facilities : undefined,
        custom: undefined,
        basin: pick.key,
        type: pick.key === 'NP' ? 'glof' : 'dam_break',
      }));
  }, [query, idx]);
  useEffect(() => {
    try {
      sessionStorage.setItem(stored, JSON.stringify(draft));
    } catch {
      /* Continue without draft persistence. */
    }
  }, [draft]);
  const [draw, showDraw] = useState(false);
  const basin = draft.custom ?? basins.find((b) => b.key === draft.basin)!;
  const update = (v: Partial<Draft>) =>
    set((d) => ({ ...d, ...(v.basin && v.basin !== d.basin ? { facilities: undefined } : {}), ...v }));
  const p = draft.parameters;
  const short = !!draft.release && draft.release.points.at(-1)![0] < p.simulationDurationHr * 3600 - 1e-6;
  const blocked = !!facilityError || !!fileError || loading || short;
  const jump = (to: number) =>
    '/simulations/new/' + steps[to] + (draft.projectId ? '?project=' + draft.projectId : '');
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
          if ((idx === 0 && draw) || (idx > 0 && blocked)) return;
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
            <button type="button" className="btn" onClick={() => showDraw(!draw)}>
              {draw ? 'Close map' : 'Draw area or upload DEM'}
            </button>
            {draw && (
              <Suspense fallback={<p>Loading map…</p>}>
                <AreaPicker
                  basin={basin}
                  apply={(custom) => {
                    update({
                      custom,
                      basin: custom.key,
                      mode: 'local',
                      type: 'dam_break',
                      facilities: undefined,
                      level: 'level1',
                      projectId: undefined,
                    });
                    showDraw(false);
                  }}
                />
              </Suspense>
            )}
            {draft.custom && (
              <p className="notice">
                Selected · {basin.location} · {basin.cell} m · {basin.custom?.source}
              </p>
            )}
            <div className="area-grid">
              {basins.map((b) => (
                <button
                  type="button"
                  className="choice basin-choice"
                  aria-pressed={b.key === basin.key}
                  key={b.id}
                  onClick={() => {
                    showDraw(false);
                    update({
                      custom: undefined,
                      basin: b.key,
                      type: b.key === 'NP' ? 'glof' : 'dam_break',
                    });
                  }}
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
                {basin.name} · {basin.origin} · {basin.cell} m DEM · {basin.rows} × {basin.cols} cells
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
            <details open={!!draft.facilities?.length || !!facilityError}>
              <summary>Infrastructure · optional GeoJSON</summary>
              <p>
                Upload 1–250 WGS 84 points in a FeatureCollection. Each point needs name and category
                properties, such as a school or bridge. Optional population counts require a source
                property. Only share data you have permission to use.
              </p>
              <input
                type="file"
                aria-label="Infrastructure GeoJSON"
                accept=".geojson,.json"
                disabled={loading}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  e.target.value = '';
                  reading(true);
                  setFacilityError('');
                  try {
                    update({ facilities: await readFacilities(f, basin) });
                  } catch (err) {
                    setFacilityError(msg(err));
                    update({ facilities: undefined });
                  } finally {
                    reading(false);
                  }
                }}
              />
              {draft.facilities && (
                <strong>
                  {draft.facilities.length} infrastructure{' '}
                  {draft.facilities.length === 1 ? 'point' : 'points'}
                </strong>
              )}
              {facilityError && <p role="alert">{facilityError}</p>}
              {(draft.facilities || facilityError) && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setFacilityError('');
                    update({ facilities: undefined });
                  }}
                >
                  Remove infrastructure
                </button>
              )}
            </details>
            <details open={!!draft.release || !!fileError}>
              <summary>Custom release hydrograph · optional CSV</summary>
              <p>
                Use the header time_s,discharge_m3s and 2–5,000 numeric rows. Start at 0 seconds and cover
                the full duration. Linear interpolation replaces the breach estimate. The volume limit
                still applies.
              </p>
              <input
                type="file"
                aria-label="Release hydrograph"
                accept=".csv,text/csv"
                disabled={loading}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  e.target.value = '';
                  reading(true);
                  badFile('');
                  try {
                    update({ release: await readRelease(f) });
                  } catch (err) {
                    badFile(msg(err));
                    update({ release: undefined });
                  } finally {
                    reading(false);
                  }
                }}
              />
              {draft.release && (
                <strong>
                  {draft.release.name} · {draft.release.points.length} readings
                </strong>
              )}
              {short && <p role="alert">Release data ends before the simulation does.</p>}
              {fileError && <p role="alert">{fileError}</p>}
              {(draft.release || fileError) && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    badFile('');
                    update({ release: undefined });
                  }}
                >
                  Use breach estimate
                </button>
              )}
            </details>
            <InflowPreview draft={draft} />
            <div className="notice between">
              <span>
                {draft.release ? 'Input peak' : 'Estimated peak inflow'}{' '}
                <strong>
                  {draft.release
                    ? fmt(Math.max(...draft.release.points.map((v) => v[1])), 1)
                    : Number.isFinite(discharge(draft.type, p))
                      ? fmt(discharge(draft.type, p), 0)
                      : '—'}{' '}
                  m³/s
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
              {draft.release
                ? 'Custom inflow overrides the estimated breach rate. Head, width and formation time do not change the uploaded rate.'
                : draft.type === 'water_release'
                  ? 'Collapse starts at peak flow. Reservoir volume sets the exponential decay time. Formation time is unused.'
                  : 'Estimated peak before the reservoir volume limit. Piping uses head and volume to estimate peak inflow. Width applies to the other mechanisms.'}
            </small>
          </>
        )}
        {idx === 2 && (
          <>
            <div>
              <h2>Choose a simulation engine</h2>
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
                onClick={() => update({ mode: 'local', level: 'level1' })}
              >
                <Monitor />
                <span>
                  This browser<small>Saved on this device in browser storage</small>
                </span>
              </button>
              <button
                type="button"
                className="choice"
                disabled={!connected || !!draft.custom}
                aria-pressed={draft.mode === 'server'}
                onClick={() => update({ mode: 'server' })}
              >
                <Server />
                <span>
                  FloodLens server
                  <small>
                    {connected
                      ? draft.projectId
                        ? 'Saved to the selected project'
                        : 'Signed-in runs are private. Guest runs are public.'
                      : 'FastAPI is offline'}
                  </small>
                </span>
              </button>
            </div>
            {draft.mode === 'server' && (
              <label>
                Solver
                <select
                  value={draft.level ?? 'level1'}
                  onChange={(e) => update({ level: e.target.value as Draft['level'] })}
                >
                  <option value="level1">Level 1 · diffusive wave</option>
                  <option value="level2">Level 2 · shallow water (experimental)</option>
                </select>
              </label>
            )}
            <p>
              {draft.level === 'level2'
                ? 'Conserves mass and solves momentum with adaptive substeps. Allow more time. '
                : ''}
              Uncalibrated scenario screening only.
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
                  {draft.facilities && (
                    <>
                      <dt>Infrastructure</dt>
                      <dd>{draft.facilities.length} points</dd>
                    </>
                  )}
                  <dt>Inflow</dt>
                  <dd>{draft.release?.name ?? 'Breach estimate'}</dd>
                  <dt>Grid</dt>
                  <dd>{basin.cell} m</dd>
                  <dt>Solver</dt>
                  <dd>
                    {draft.level === 'level2' ? 'Level 2 · experimental' : 'Level 1'} ·{' '}
                    {draft.mode === 'local' ? 'Browser' : 'Server'}
                  </dd>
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
            disabled={
              (idx === 0 && draw) ||
              (idx > 0 && blocked) ||
              progress !== null ||
              (idx >= 2 && draft.mode === 'server' && !connected)
            }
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
