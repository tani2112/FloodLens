import { useEffect, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, GitCompareArrows, MapPinned, TriangleAlert } from 'lucide-react';
import { msg, pathFor, useRun } from '../components/common/ui';
import { Stats, Chart } from '../components/common/Charts';
import { FloodMap } from '../components/map/FloodMap';
import { RunHeading, WorkspaceMap } from './DashboardPage';
import { ParametersList } from './Wizard';
import { status } from '../services/api/client';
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

const tabs = {
  overview: 'Overview',
  map: 'Map explorer',
  results: 'Results',
  impact: 'Impact',
  warnings: 'Warnings',
  validation: 'Validation',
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
        if (s.stagePercent < 100 && !s.stages.some((a) => a.status === 'failed'))
          timer = window.setTimeout(update, 1500);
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
  const metric = params.get('metric') as Metric;
  const variable = params.get('var') as Variable;
  const { id, basin } = run;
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
              <h2>Peak conditions</h2>
              <dl>
                {Object.entries(metrics).map(([k, v]) => {
                  const key = k as Metric,
                    max = peak(run, key);
                  return (
                    <div className="pair" key={k}>
                      <dt>{v.title}</dt>
                      <dd>
                        {run.frames[0][key] === null
                          ? 'Unavailable'
                          : fmt(max, key === 'area' ? 3 : 2) +
                            ' ' +
                            v.unit +
                            ' · ' +
                            clock(run.frames.find((t) => t[key] === max)!.minute)}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              <small>
                {run.balance === undefined
                  ? 'Sample replay · No mass balance audit'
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
      {tab === 'validation' && <Validation run={run} />}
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
                  <th>Peak depth</th>
                  <th>Risk</th>
                  <th>Location</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>{p.arrival === null ? '—' : fmt(p.arrival, 1) + ' min'}</td>
                    <td>{fmt(p.depth, 2)} m</td>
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
            Exposure uses peak depth near each settlement. Arrival is the first time nearby water reaches 5
            cm. A population estimate requires census data.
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
                {fmt(run.roads.totalNetworkLengthKm, 2)} km assessed.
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
          {run.id === nepal.example ? (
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
  const rows = run.places.filter((p) => risk(p) !== 'None');
  return (
    <>
      <p className="notice">
        <TriangleAlert /> Scenario warnings are calculated from depth and arrival time. For emergencies,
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
function Validation({ run }: { run: Run }) {
  return (
    <div className="two">
      <div className="panel pad stack">
        <h2>Satellite validation</h2>
        <p>
          Validation compares the modeled flood extent with an independently mapped flood boundary at the
          same time. No observed satellite mask is attached to this run.
        </p>
        {run.id === nepal.example && (
          <>
            <h3>Example scores · sample data</h3>
            <dl>
              <dt>Intersection over union</dt>
              <dd>84.2%</dd>
              <dt>Precision</dt>
              <dd>88.5%</dd>
              <dt>Recall</dt>
              <dd>91.2%</dd>
              <dt>F1 score</dt>
              <dd>89.8%</dd>
            </dl>
          </>
        )}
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
