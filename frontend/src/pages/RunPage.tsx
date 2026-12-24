import { Observation } from '../components/common/Observation';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, GitCompareArrows, MapPinned, TriangleAlert } from 'lucide-react';
import { msg, pathFor, useRun, useWorkspace } from '../components/common/ui';
import { Stats, Chart } from '../components/common/Charts';
import { FloodMap } from '../components/map/FloodMap';
import { RunHeading, WorkspaceMap } from './DashboardPage';
import { ParametersList } from './Wizard';
import { cancelJob, status } from '../services/api/client';
import {
  clock,
  fmt,
  metrics,
  nepal,
  peak,
  risk,
  levels,
  vars,
  type Metric,
  type Run,
  type Variable,
} from '../data/model';
import { assets } from '../data/nepal-impact.json';
import type { SimulationStatus } from '../types';

const Twin = lazy(() => import('../components/twin/Twin'));
const tabs = {
  overview: 'Overview',
  map: 'Map explorer',
  twin: '3D digital twin',
  results: 'Results',
  impact: 'Impact',
  warnings: 'Warnings',
  validation: 'Validation',
  data: 'Data & exports',
};
export function RunPage({ validation }: { validation?: boolean }) {
  const { id = '', section = 'overview' } = useParams();
  return section === 'progress' ? (
    <Progress key={id} id={id} />
  ) : (
    <Loaded key={id} id={id} tab={validation ? 'validation' : section} />
  );
}
function Progress({ id }: { id: string }) {
  const { refresh } = useWorkspace();
  const [state, set] = useState<SimulationStatus>();
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true,
      timer: number;
    async function update() {
      try {
        const s = await status(id);
        if (!alive) return;
        set(s);
        if (s.status === 'completed' || s.status === 'failed' || s.status === 'cancelled') refresh();
        if (s.status === 'pending' || s.status === 'running') timer = window.setTimeout(update, 1500);
      } catch (e) {
        if (alive) setError(msg(e));
      }
    }
    update();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id]);
  if (state?.stagePercent === 100) return <Navigate replace to={pathFor(id)} />;
  return (
    <div className="panel pad narrow stack">
      <h1>{error || state?.stage || 'Checking run status…'}</h1>
      {state && (
        <>
          <progress max="100" value={state.stagePercent} />
          {state.stages.map((s) => (
            <div className="between" key={s.name}>
              {s.name}
              <span>{s.status}</span>
            </div>
          ))}
        </>
      )}
      {state && ['pending', 'running'].includes(state.status) && state.stagePercent < 90 && (
        <button
          className="btn"
          onClick={() =>
            cancelJob(id)
              .then(set)
              .catch(() =>
                status(id)
                  .then(set)
                  .catch((e) => setError(msg(e)))
              )
          }
        >
          Cancel job
        </button>
      )}
      <Link to="/simulations">All simulations</Link>
    </div>
  );
}
function Loaded({ id, tab }: { id: string; tab: string }) {
  const { run, state } = useRun(id);
  return run ? <Report run={run} tab={tab} /> : state;
}
export function Report({ run, tab }: { run: Run; tab: string }) {
  const [params] = useSearchParams();
  const i = Number(params.get('t') ?? -1);
  const [index, set] = useState(
    Number.isInteger(i) && i >= 0 && i < run.frames.length ? i : run.frames.length - 1
  );
  useEffect(() => {
    if (Number.isInteger(i) && i >= 0 && i < run.frames.length) set(i);
  }, [i, run]);
  const metric = params.get('metric') as Metric;
  const variable = params.get('var') as Variable;
  const { id, basin } = run;
  useEffect(() => {
    const tabs = document.querySelector('.tabs');
    const active = tabs?.querySelector<HTMLElement>('[aria-current="page"]');
    if (tabs && active)
      tabs.scrollLeft = Math.max(0, active.offsetLeft - tabs.getBoundingClientRect().left - 18);
  }, [tab]);
  if (!Object.hasOwn(tabs, tab)) return <Navigate replace to={pathFor(id)} />;
  return (
    <div className="stack">
      <RunHeading run={run} index={index} />
      <div className="tabs">
        {Object.entries(tabs).map(([key, label]) => (
          <Link
            key={key}
            to={key === 'validation' ? '/validation/' + id : pathFor(id, key)}
            aria-current={key === tab ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
        <Link className="compare-link" to={'/comparison?runA=' + id}>
          <GitCompareArrows />
          Compare
        </Link>
      </div>
      {tab === 'twin' && (
        <Suspense fallback={<div className="empty">Loading 3D workspace…</div>}>
          <Twin run={run} index={index} onChange={set} />
        </Suspense>
      )}
      {tab === 'data' && <Provenance run={run} />}
      {tab === 'map' && (
        <WorkspaceMap
          run={run}
          index={index}
          onChange={set}
          initial={Object.hasOwn(vars, variable) ? variable : 'depth'}
        />
      )}
      {tab === 'overview' && (
        <>
          <div className="map-grid">
            <FloodMap run={run} index={index} onChange={set} />
            <div className="panel pad stack">
              <h2>Run overview</h2>
              <p>
                {run.source === 'Example'
                  ? 'This illustrative replay uses sample readings and a schematic flood corridor.'
                  : 'Level 1 uses a simplified diffusive wave model and resampled terrain. Each map cell represents ' +
                    basin.cell +
                    ' m.'}
              </p>
              <dl>
                <dt>Run</dt>
                <dd>{id}</dd>
                <dt>Time</dt>
                <dd>
                  {clock(run.frames[index].minute)} / {clock(run.frames.at(-1)!.minute)}
                </dd>
                <dt>River</dt>
                <dd>{basin.river}</dd>
                <dt>Peak depth</dt>
                <dd>{fmt(peak(run, 'depth'), 2)} m</dd>
                <dt>Peak area</dt>
                <dd>{fmt(peak(run, 'area'), 3)} km²</dd>
                <dt>Settlements exposed</dt>
                <dd>
                  {run.places.filter((p) => risk(p) !== 'None').length} of {run.places.length}
                </dd>
              </dl>
              <Link to={pathFor(id, 'results')} className="btn primary">
                View results
                <ArrowRight />
              </Link>
            </div>
          </div>
          {run.parameters && (
            <div className="panel pad">
              <h2>Model inputs</h2>
              <ParametersList p={run.parameters} />
            </div>
          )}
        </>
      )}
      {tab === 'results' && (
        <>
          <div className="between">
            <h2>Readings at {clock(run.frames[index].minute)}</h2>
            <Link to={pathFor(id, 'map') + '?t=' + index}>
              View on map <MapPinned />
            </Link>
          </div>
          <Stats run={run} index={index} />
          <div className="map-grid">
            <Chart
              run={run}
              index={index}
              onChange={set}
              initial={Object.hasOwn(metrics, metric) ? metric : 'depth'}
            />
            <div className="panel pad">
              <h2>{run.analysis ? 'Full-run peaks' : 'Recorded peaks'}</h2>
              <dl>
                {Object.entries(metrics).map(([k, v]) => {
                  const key = k as Metric,
                    max = peak(run, key);
                  return (
                    <div className="pair" key={k}>
                      <dt>{v.title}</dt>
                      <dd>
                        {run.frames[0][key] === null ? (
                          'Unavailable'
                        ) : (
                          <button
                            className="link"
                            onClick={() => set(run.frames.findIndex((f) => f[key] === max))}
                          >
                            {fmt(max, key === 'area' ? 3 : 2) +
                              ' ' +
                              v.unit +
                              ' · ' +
                              clock(run.frames.find((t) => t[key] === max)!.minute)}
                          </button>
                        )}
                      </dd>
                    </div>
                  );
                })}
                <dt>Final area</dt>
                <dd>{fmt(run.frames.at(-1)!.area, 3)} km²</dd>
                {run.analysis && (
                  <>
                    <dt>Ever inundated</dt>
                    <dd>{fmt(run.analysis.cumulativeAreaKm2, 3)} km²</dd>
                  </>
                )}
              </dl>
              <small>
                {run.balance === undefined
                  ? 'Mass balance unavailable'
                  : 'Mass balance error ' +
                    fmt(run.balance, 5) +
                    '% · ' +
                    fmt(run.seconds ?? 0, 2) +
                    ' s runtime'}
              </small>
            </div>
          </div>
          <div className="panel table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Elapsed</th>
                  <th>Depth (m)</th>
                  <th>Velocity (m/s)</th>
                  <th>Area (km²)</th>
                  <th>Discharge (m³/s)</th>
                </tr>
              </thead>
              <tbody>
                {run.frames.map((t, j) => (
                  <tr key={j} className={j === index ? 'picked' : ''} onClick={() => set(j)}>
                    <td>
                      <button onClick={() => set(j)}>
                        {clock(t.minute)} {t.label}
                      </button>
                    </td>
                    <td>{fmt(t.depth, 2)}</td>
                    <td>{fmt(t.velocity, 2)}</td>
                    <td>{fmt(t.area, 3)}</td>
                    <td>{fmt(t.discharge, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tab === 'impact' && <Impact run={run} index={index} set={set} />}
      {tab === 'warnings' && <Warnings run={run} />}
      {tab === 'validation' && <Validation run={run} index={index} set={set} />}
    </div>
  );
}
function Impact({ run, index, set }: { run: Run; index: number; set: (n: number) => void }) {
  const [tab, change] = useState('Settlements'),
    [query, search] = useState(''),
    [filter, choose] = useState(''),
    [sort, order] = useState('Arrival');
  const [picked, focus] = useState(-2);
  const rows = run.places
    .filter((p) => p.name.toLowerCase().includes(query.toLowerCase()) && (!filter || risk(p) === filter))
    .sort((a, b) =>
      sort === 'Arrival'
        ? (a.arrival ?? Infinity) - (b.arrival ?? Infinity)
        : sort === 'Depth'
          ? b.depth - a.depth
          : a.name.localeCompare(b.name)
    );
  return (
    <>
      <div className="toolbar">
        {['Settlements', 'Roads', 'Infrastructure', 'Exposure map'].map((t) => (
          <button className={'btn ' + (t === tab ? 'primary' : '')} key={t} onClick={() => change(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Settlements' && (
        <>
          <div className="toolbar">
            <input
              type="search"
              placeholder="Search settlements"
              aria-label="Search settlements"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <select value={filter} aria-label="Filter risk" onChange={(e) => choose(e.target.value)}>
              <option value="">All risks</option>
              {levels.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
            <select value={sort} aria-label="Sort settlements" onChange={(e) => order(e.target.value)}>
              {['Arrival', 'Depth', 'Name'].map((k) => (
                <option key={k} value={k}>
                  Sort by {k.toLowerCase()}
                </option>
              ))}
            </select>
          </div>
          <div className="panel table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Settlement</th>
                  <th>Arrival</th>
                  <th>First ≥ 0.1 m</th>
                  <th>Peak depth</th>
                  <th>Peak velocity</th>
                  <th>Risk</th>
                  <th>Location</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>{p.arrival === null ? '—' : fmt(p.arrival, 1) + ' min'}</td>
                    <td>{p.firstExposure == null ? '—' : clock(p.firstExposure)}</td>
                    <td>{fmt(p.depth, 2)} m</td>
                    <td>{p.velocity == null ? '—' : fmt(p.velocity, 2) + ' m/s'}</td>
                    <td>
                      <span className={'badge ' + risk(p)}>{risk(p)}</span>
                    </td>
                    <td>
                      <button
                        className="link"
                        onClick={() => {
                          focus(run.places.indexOf(p));
                          change('Exposure map');
                        }}
                      >
                        Show on map <MapPinned />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && <p className="pad">No settlement matches these filters.</p>}
          </div>
          <p>
            Settlement points are illustrative. Computed runs use the peak depth in a 5 × 5 cell window.
            Arrival marks the first 5 cm crossing. Population estimates require census data.
          </p>
        </>
      )}
      {tab === 'Exposure map' && (
        <FloodMap run={run} selected={picked} onSelect={focus} index={index} onChange={set} />
      )}
      {tab === 'Roads' && (
        <div className="panel pad stack">
          <h2>Road exposure</h2>
          {run.roads?.totalNetworkLengthKm ? (
            <>
              <p>
                {fmt(run.roads.affectedRoadsLengthKm, 2)} km affected across{' '}
                {fmt(run.roads.totalNetworkLengthKm, 2)} km of sample roads assessed.
              </p>
              {run.roads.affectedSegments.map((s) => (
                <div className="between" key={s.name}>
                  {s.name}
                  <strong>{fmt(s.affectedLengthKm, 2)} km</strong>
                </div>
              ))}
            </>
          ) : (
            <p>No road dataset is available for this run.</p>
          )}
        </div>
      )}
      {tab === 'Infrastructure' && (
        <div className="panel pad stack">
          <h2>Infrastructure exposure</h2>
          {run.facilities?.length ? (
            <>
              <small>User-supplied points · maximum depth in each site’s cell over the full run</small>
              {run.facilities.map((a, i) => (
                <div className="between" key={i}>
                  <button
                    className="link"
                    onClick={() => {
                      focus(run.places.length + i);
                      change('Exposure map');
                    }}
                  >
                    {a.name} <MapPinned />
                  </button>
                  <span>
                    {a.category} · {fmt(a.depth, 2)} m ·{' '}
                    {a.arrival === null ? 'No arrival' : clock(a.arrival)}
                  </span>
                </div>
              ))}
            </>
          ) : run.id === nepal.example ? (
            assets.map((a) => (
              <div className="between" key={a.assetId}>
                <strong>{a.name}</strong>
                <span>
                  {a.maxDepthM} m · {a.arrivalTimeMin} min
                </span>
              </div>
            ))
          ) : (
            <p>No bridge or infrastructure dataset is available for this run.</p>
          )}
        </div>
      )}
    </>
  );
}
function Warnings({ run }: { run: Run }) {
  const rows = run.places
    .filter((p) => risk(p) !== 'None')
    .sort(
      (a, b) =>
        levels.indexOf(risk(a)) - levels.indexOf(risk(b)) ||
        (a.arrival ?? Infinity) - (b.arrival ?? Infinity)
    );
  return (
    <>
      <p className="notice">
        <TriangleAlert /> Sites are ordered by depth-based risk, then earliest arrival. For emergencies,
        follow local authorities.
      </p>
      {!rows.length ? (
        <div className="panel empty">No settlements reached the 0.1 m exposure threshold.</div>
      ) : (
        <div className="two">
          {rows.map((p) => (
            <div className="panel pad stack" key={p.name}>
              <div className="between">
                <h2>{p.name}</h2>
                <span className={'badge ' + risk(p)}>
                  {
                    {
                      Critical: 'Critical',
                      High: 'Warning',
                      Moderate: 'Watch',
                      Low: 'Advisory',
                      None: 'None',
                    }[risk(p)]
                  }
                </span>
              </div>
              <p>
                Peak depth of {fmt(p.depth, 2)} m
                {p.arrival !== null ? ' with first arrival at ' + fmt(p.arrival, 1) + ' min' : ''}.{' '}
                {risk(p) === 'Critical'
                  ? 'The critical threshold is 2.5 m, or 1 m with arrival within 15 minutes.'
                  : ''}
              </p>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
function Validation({ run, index, set }: { run: Run; index: number; set: (i: number) => void }) {
  return (
    <div className="two">
      <div className="panel pad stack">
        <h2>Satellite validation</h2>
        <Observation run={run} index={index} set={set} />
      </div>
      <div className="panel pad">
        <h2>Run checks</h2>
        <dl>
          <dt>Recorded frames</dt>
          <dd>{run.frames.length}</dd>
          <dt>Timeline order</dt>
          <dd>
            {run.frames.every((t, i) => !i || t.minute > run.frames[i - 1].minute)
              ? 'Increasing'
              : 'Check time steps'}
          </dd>
          <dt>Mass balance error</dt>
          <dd>{run.balance === undefined ? 'Unavailable' : fmt(run.balance, 5) + '%'}</dd>
          <dt>Source</dt>
          <dd>{run.source}</dd>
        </dl>
        <Link to={pathFor(run.id, 'results')}>
          Review readings <ArrowRight />
        </Link>
      </div>
    </div>
  );
}

function Provenance({ run }: { run: Run }) {
  const a = run.analysis;
  return (
    <>
      <div className="two">
        <div className="panel pad stack">
          <h2>Data & exports</h2>
          <dl>
            <dt>Run ID</dt>
            <dd>{run.id}</dd>
            <dt>Source</dt>
            <dd>
              {run.source} · {run.status}
            </dd>
            <dt>{run.source === 'Example' ? 'Scenario date' : 'Created'}</dt>
            <dd>{run.created}</dd>
            <dt>Model</dt>
            <dd>{a?.model ?? (run.source === 'Example' ? 'Illustrative replay' : 'Legacy run')}</dd>
            <dt>Version</dt>
            <dd>{a?.version ?? 'Unavailable'}</dd>
            <dt>Inflow</dt>
            <dd>
              {run.release
                ? run.release.name + ' · ' + run.release.points.length + ' samples'
                : a
                  ? 'Breach estimate'
                  : 'Unknown'}
            </dd>
            <dt>Integration</dt>
            <dd>{a ? a.steps + ' steps · ' + a.timeStepSeconds + ' s' : 'Unavailable'}</dd>
            <dt>Frames</dt>
            <dd>{run.frames.length}</dd>
          </dl>
          <p>
            Choose a frame on the map, then use Export to save the selected extent, full timeline or
            exposure report.
          </p>
        </div>
        <div className="panel pad stack">
          <h2>Elevation & coverage</h2>
          <dl>
            <dt>Study area</dt>
            <dd>{run.basin.name}</dd>
            <dt>Display CRS</dt>
            <dd>{a?.crs ?? 'EPSG:4326'}</dd>
            <dt>Elevation</dt>
            <dd>{a?.dataset?.source ?? 'Mapzen Terrain Tiles · context'}</dd>
            <dt>Grid</dt>
            <dd>
              {run.basin.cols} × {run.basin.rows} · {run.basin.cell} m
            </dd>
            <dt>Acquired</dt>
            <dd>{a?.dataset?.acquisitionDate ?? 'Unknown'}</dd>
            {a?.dataset && (
              <>
                <dt>SHA-256</dt>
                <dd className="digest">{a.dataset.sha256}</dd>
              </>
            )}
          </dl>
          <small>
            {a
              ? 'Approximate square cells on a geographic grid. Arrival at 5 cm, inundation at 10 cm. Velocities are capped screening estimates.'
              : 'Illustrative or legacy data. No verified full-step statistics.'}
          </small>
          <Link to="/about">Model assumptions and limitations</Link>
        </div>
      </div>
      {run.parameters && (
        <div className="panel pad">
          <h2>Model inputs</h2>
          <ParametersList p={run.parameters} />
        </div>
      )}
    </>
  );
}
