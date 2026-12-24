import { serverPage } from '../services/api/client';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowRightLeft, GitCompareArrows, RefreshCw, MapPin, Plus } from 'lucide-react';
import { useWorkspace, pathFor, useRun, IconButton, Source } from '../components/common/ui';
import { newPath } from '../components/layout/TopNav';
import {
  basins,
  fmt,
  metrics,
  peak,
  risk,
  type Run,
  type Metric,
  type RecordInfo,
  type Variable,
  vars,
  nepal,
} from '../data/model';
import { FloodMap } from '../components/map/FloodMap';
export function SimulationsPage() {
  const [params] = useSearchParams();
  const project = params.get('project') || '';
  const { runs, connected, refresh, error } = useWorkspace();
  const [search, set] = useState(''),
    [status, filter] = useState(''),
    [sort, order] = useState('Newest'),
    [source, choose] = useState('');
  const [page, go] = useState(1),
    [size, limit] = useState(10);
  const [remote, update] = useState<Awaited<ReturnType<typeof serverPage>>>();
  const [failure, fail] = useState('');
  const server = connected && (!!project || !source || source === 'Server');
  useEffect(() => go(1), [search, status, sort, source, size]);
  useEffect(() => {
    let active = true;
    fail('');
    update(undefined);
    if (!server) return;
    const timer = setTimeout(
      () =>
        serverPage(page, size, search, status, sort, project)
          .then((r) => {
            if (!active) return;
            if (page > Math.max(1, r.pages)) {
              go(Math.max(1, r.pages));
              return;
            }
            update(r);
          })
          .catch((e) => {
            if (active) fail(e.message);
          }),
      160
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [page, size, server, search, status, sort, runs, project]);
  const local = runs
    .filter((r) => r.source !== 'Server')
    .filter(
      (r) =>
        (!source || source === 'Device' || r.source === source) &&
        (!status || r.status === status) &&
        [r.basin.name, r.id, r.event, r.basin.location]
          .join(' ')
          .toLowerCase()
          .includes(search.toLowerCase())
    )
    .sort((a, b) =>
      sort === 'ID'
        ? a.id.localeCompare(b.id)
        : (sort === 'Newest' ? -1 : 1) * a.created.localeCompare(b.created) || a.id.localeCompare(b.id)
    );
  const total = server ? (remote?.total ?? 0) : local.length,
    pages = Math.ceil(total / size);
  const active = Math.min(page, Math.max(1, pages));
  const rows = server ? (remote?.items ?? []) : local.slice((active - 1) * size, active * size);
  const start = Math.max(1, Math.min(active - 2, pages - 4));
  return (
    <div className="stack">
      <div className="between">
        <div>
          <h1>{project ? 'Project simulations' : 'Simulations'}</h1>
          {project && <Link to="/projects">Back to projects</Link>}
          <p>
            {server && !remote ? 'Server history' : total + ' runs'} ·{' '}
            {server ? 'Server connected' : 'Browser storage and examples'}
          </p>
        </div>
        <div className="row">
          <IconButton label="Refresh simulations" onClick={refresh}>
            <RefreshCw />
          </IconButton>
          <Link to={newPath + (project ? '?project=' + encodeURIComponent(project) : '')} className="btn">
            <Plus />
            New simulation
          </Link>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="toolbar">
        <input
          type="search"
          placeholder="Search by basin, event or ID"
          aria-label="Search simulations"
          value={search}
          onChange={(e) => set(e.target.value)}
        />
        <select aria-label="Run status" value={status} onChange={(e) => filter(e.target.value)}>
          <option value="">All statuses</option>
          {['completed', 'pending', 'running', 'failed', 'cancelled'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select
          disabled={!!project}
          aria-label="Data source"
          value={source}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">{connected ? 'Server' : 'On this device'}</option>
          {(connected ? ['Device', 'Browser', 'Example'] : ['Browser', 'Example']).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select aria-label="Order" value={sort} onChange={(e) => order(e.target.value)}>
          {['Newest', 'Oldest', 'ID'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <button
          className="link"
          onClick={() => {
            set('');
            choose('');
            filter('');
            order('Newest');
          }}
        >
          Reset
        </button>
      </div>
      <div className="panel registry">
        {rows.map((r) => {
          const done = r.status === 'completed';
          return (
            <div className="registry-row" key={r.id}>
              <img src={'/terrain/' + r.basin.key + '.webp'} alt="" />
              <div>
                <Link to={pathFor(r.id, done ? 'overview' : 'progress')}>{r.basin.name}</Link>
                <small>
                  {r.id} · {r.event}
                </small>
              </div>
              <Source run={r} />
              <span className={'badge ' + r.status}>{r.status}</span>
              <span>
                {new Date(r.created).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'UTC',
                })}
              </span>
              {done ? (
                <div className="row">
                  <Link to={pathFor(r.id, 'map')}>Map</Link>
                  <Link to={pathFor(r.id, 'results')}>Results</Link>
                  <Link to={pathFor(r.id, 'impact')}>Impact</Link>
                  <Link to={'/comparison?runA=' + r.id} title="Compare run" aria-label={'Compare ' + r.id}>
                    <GitCompareArrows />
                  </Link>
                </div>
              ) : (
                <Link to={pathFor(r.id, 'progress')}>View status</Link>
              )}
            </div>
          );
        })}
        {failure ? (
          <div className="empty" role="alert">
            {failure}
          </div>
        ) : server && !remote ? (
          <div role="status" className="empty">
            Loading history…
          </div>
        ) : (
          !rows.length && <div className="empty">No runs match these filters.</div>
        )}
      </div>
      <div className="between pagination">
        <label className="row">
          Rows
          <select value={size} onChange={(e) => limit(+e.target.value)}>
            {[5, 10, 20, 50].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        {pages > 0 && (
          <div className="row">
            <button disabled={active === 1} onClick={() => go(1)}>
              First
            </button>
            <button disabled={active === 1} onClick={() => go(active - 1)}>
              Previous
            </button>
            {Array.from({ length: Math.min(5, pages) }, (_, i) => i + start).map((n) => (
              <button key={n} aria-current={active === n ? 'page' : undefined} onClick={() => go(n)}>
                {n}
              </button>
            ))}
            <button disabled={active === pages} onClick={() => go(active + 1)}>
              Next
            </button>
            <button disabled={active === pages} onClick={() => go(pages)}>
              Last
            </button>
          </div>
        )}
        <small>
          {total
            ? (active - 1) * size + 1 + '–' + Math.min(active * size, total) + ' of ' + total + ' · '
            : ''}
          {pages} pages
        </small>
      </div>
    </div>
  );
}
export function StudyAreasPage({ cases = false }: { cases?: boolean }) {
  return (
    <div className="stack">
      <h1>{cases ? 'Case studies' : 'Study areas'}</h1>
      {cases && (
        <p>
          Explore five illustrative replays. Timings, flood boundaries and exposure values are examples for
          testing the model interface.
        </p>
      )}
      <div className="cards">
        {basins
          .filter((b) => !cases || b.example)
          .map((b) => (
            <article className="panel area-card" key={b.id}>
              <img src={'/terrain/' + b.key + '.webp'} alt={b.river + ' terrain'} />
              <div className="pad stack">
                <div>
                  <h2>{b.name}</h2>
                  <div className="meta">
                    <span>
                      <MapPin />
                      {b.location}
                    </span>
                  </div>
                </div>
                <p>
                  {b.origin} · {b.cell} m grid
                </p>
                {cases && (
                  <p>
                    {b.event} along the {b.river} corridor. The replay tracks{' '}
                    {b.places.map((p) => p.name).join(', ')} over {b.frames.at(-1)!.minute} minutes.
                  </p>
                )}
                <div className="between">
                  {b.example && (
                    <Link to={cases ? pathFor(b.example) : '/?run=' + b.example}>
                      {cases ? 'Open case' : 'Explore map'} <ArrowRight />
                    </Link>
                  )}
                  <Link className="btn" to={newPath + '?studyAreaId=' + b.id}>
                    Simulate
                  </Link>
                </div>
              </div>
            </article>
          ))}
      </div>
    </div>
  );
}
const label = (r: RecordInfo) => r.basin.river + ' · ' + r.id;
export function ComparisonPage() {
  const { idA, idB } = useParams();
  const [params] = useSearchParams();
  const { runs } = useWorkspace(),
    navigate = useNavigate();
  const options = runs.filter((s) => s.status === 'completed').map((r) => ({ id: r.id, title: label(r) }));
  const [a, setA] = useState(idA || params.get('runA') || nepal.example);
  const [b, setB] = useState(idB || params.get('runB') || '');
  for (const id of [a, b]) if (id && !options.some((s) => s.id === id)) options.push({ id, title: id });
  const second = (b && b !== a ? b : options.find((s) => s.id !== a)?.id) || '';
  return (
    <div className="stack">
      <h1>Compare simulations</h1>
      <div className="panel pad comparison">
        <label>
          Baseline
          <select value={a} onChange={(e) => setA(e.target.value)}>
            {options.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        <IconButton
          label="Swap runs"
          onClick={() => {
            setA(second);
            setB(a);
          }}
        >
          <ArrowRightLeft />
        </IconButton>
        <label>
          Comparison
          <select value={second} onChange={(e) => setB(e.target.value)}>
            {options
              .filter((s) => s.id !== a)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
          </select>
        </label>
        <button
          className="btn primary"
          disabled={!a || !second || a === second}
          onClick={() => navigate('/comparison/' + a + '/' + second)}
        >
          Compare <ArrowRight />
        </button>
      </div>
      {a === second && <p role="alert">Choose two different runs.</p>}
      {idA && idB ? (
        <Difference key={idA + idB} a={idA} b={idB} />
      ) : (
        <p>
          Choose two completed runs to compare peak readings and exposure. Differences use the baseline as
          the reference.
        </p>
      )}
    </div>
  );
}
function Difference({ a, b }: { a: string; b: string }) {
  const left = useRun(a),
    right = useRun(b),
    [v, set] = useState<Variable>('depth');
  if (!left.run) return left.state;
  if (!right.run) return right.state;
  const l = left.run,
    r = right.run;
  const values: [string, (x: Run) => number][] = (Object.keys(metrics) as Metric[])
    .filter((k) => k !== 'discharge' || (l.frames[0].discharge !== null && r.frames[0].discharge !== null))
    .map((k) => [metrics[k].title + ' (' + metrics[k].unit + ')', (x) => peak(x, k)]);
  values.push(
    ['Settlements exposed', (x) => x.places.filter((p) => risk(p) !== 'None').length],
    ['Critical risk', (x) => x.places.filter((p) => risk(p) === 'Critical').length],
    ['Duration (min)', (x) => x.frames.at(-1)!.minute]
  );
  values.push(['Final area (km²)', (x) => x.frames.at(-1)!.area]);
  if (l.analysis && r.analysis) values.push(['Ever inundated (km²)', (x) => x.analysis!.cumulativeAreaKm2]);
  if (l.roads?.totalNetworkLengthKm && r.roads?.totalNetworkLengthKm)
    values.push(['Roads affected (km)', (x) => x.roads!.affectedRoadsLengthKm]);
  return (
    <>
      {(l.basin.key !== r.basin.key || l.source === 'Example' || r.source === 'Example') && (
        <p className="notice">
          These runs include different basins or illustrative samples. Differences cannot be attributed to
          breach conditions alone.
        </p>
      )}
      <div className="panel table-scroll">
        <table>
          <thead>
            <tr>
              <th>Peak or total</th>
              <th>{label(l)}</th>
              <th>{label(r)}</th>
              <th>Difference</th>
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            {values.map(([key, fn]) => {
              const first = fn(l),
                last = fn(r),
                d = last - first;
              return (
                <tr key={key}>
                  <td>{key}</td>
                  <td>{fmt(first, 2)}</td>
                  <td>{fmt(last, 2)}</td>
                  <td>
                    {d > 0 ? '+' : ''}
                    {fmt(d, 2)}
                  </td>
                  <td>{first ? fmt((d / first) * 100) + '%' : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="between">
        <h2>Peak extent frames</h2>
        <select aria-label="Map layer" value={v} onChange={(e) => set(e.target.value as Variable)}>
          {Object.entries(vars).map(([k, title]) => (
            <option value={k} key={k}>
              {title}
            </option>
          ))}
        </select>
      </div>
      <div className="two">
        {[l, r].map((run, i) => (
          <div className="stack" key={i}>
            <div className="between">
              <Link to={pathFor(run.id)}>{label(run)}</Link>
              <Source run={run} />
            </div>
            <FloodMap
              compact
              run={run}
              index={run.frames.findIndex((f) => f.area === peak(run, 'area'))}
              initial={v}
              onChange={() => {}}
            />
          </div>
        ))}
      </div>
    </>
  );
}
export function Resources({ cases }: { cases?: boolean }) {
  if (cases) return <StudyAreasPage cases />;
  return (
    <article className="narrow stack">
      <h1>About FloodLens</h1>
      <div className="panel pad stack">
        <h2>Explore flood scenarios</h2>
        <p>
          Choose a basin with the dashboard title, then use the play button or drag the time slider. Select
          a settlement to locate it. The readings follow the selected frame and the risk list summarizes the
          full run.
        </p>
        <h2>How the model works</h2>
        <p>
          Level 1 spreads water across a grid using elevation differences, a Manning velocity estimate and a
          capped flux to each neighbouring cell. The flow rate is constrained by the available water. Values
          represent coarse screening estimates. Structures, debris transport and local drainage can change
          the actual flood path.
        </p>
        <h2>Reading the results</h2>
        <p>
          Illustrative replays use sample readings and simplified flood corridors. New browser simulations
          stay in this browser. Server runs are saved in the connected FloodLens database. Export GeoJSON
          for a selected frame or download the full timeline and settlement table.
        </p>
        <p>
          Depths from 0.1 m are counted as exposed. Risk rises at 0.3 m, 1 m and 2.5 m. Water reaching 1 m
          with arrival under 15 minutes also triggers critical risk. Sample infrastructure is illustrative.
          A validation score requires a time-matched mask. Use official sources for safety decisions.
        </p>
        <h2>Terrain and maps</h2>
        <p>
          Elevation and shaded relief use{' '}
          <a href="https://registry.opendata.aws/terrain-tiles/">Mapzen Terrain Tiles</a> with data from
          USGS, NASA and other{' '}
          <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">
            elevation contributors
          </a>
          . Online layers use{' '}
          <a href="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer">
            Esri World Imagery
          </a>{' '}
          and{' '}
          <a href="https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer">
            Esri World Street Map
          </a>
          . Street data includes Esri, HERE, Garmin, USGS, the GIS User Community and ©{' '}
          <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.
        </p>
        <Link to="/case-studies/bhotekoshi-trishuli">
          Browse case studies <ArrowRight />
        </Link>
      </div>
    </article>
  );
}
