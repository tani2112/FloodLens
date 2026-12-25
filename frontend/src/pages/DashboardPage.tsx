import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  PanelRight,
  Box,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  Download,
  MapPin,
  Waves,
  ChartNoAxesCombined,
} from 'lucide-react';
import { clock, colors, fmt, levels, nepal, risk, type Run, type Variable } from '../data/model';
import { ExportModal } from '../components/common/ExportModal';
import { Stats, Chart } from '../components/common/Charts';
import { FloodMap } from '../components/map/FloodMap';
import { pathFor, Source, useDismiss, useRun, useWorkspace } from '../components/common/ui';
export function RunHeading({
  run,
  index,
  picker = false,
}: {
  run: Run;
  index: number;
  picker?: boolean;
}) {
  const { runs } = useWorkspace();
  const [open, setOpen] = useState(false),
    [exporting, setExporting] = useState(false);
  const ref = useDismiss(() => setOpen(false));
  const duration = clock(run.frames.at(-1)!.minute).split(':');
  return (
    <div className="between heading">
      <div className="relative" ref={ref}>
        <div className="row title-line">
          <h1>
            {picker ? (
              <button className="title-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
                {run.basin.name}
                <ChevronDown />
              </button>
            ) : (
              run.basin.name
            )}
          </h1>
          <Source run={run} />
        </div>
        {open && (
          <div className="pop run-picker">
            <h3>Switch simulation</h3>
            {runs
              .filter((s) => s.status === 'completed')
              .map((s) => (
                <Link key={s.id} to={'/?run=' + s.id} onClick={() => setOpen(false)}>
                  <div>
                    {s.basin.name}
                    <small>
                      {s.id} · {s.source}
                    </small>
                  </div>
                  {s.id === run.id && <Check color="var(--accent)" />}
                </Link>
              ))}
          </div>
        )}
        <div className="meta">
          <span>
            <MapPin />
            {run.basin.location}
          </span>
          <span>
            <Waves />
            {run.event}
          </span>
          <span>
            <Clock3 />
            {Number(duration[0])}h {Number(duration[1])}m
          </span>
        </div>
      </div>
      <div className="row heading-btns">
        {picker ? (
          <Link className="btn" to={pathFor(run.id, 'results')}>
            <ChartNoAxesCombined />
            View results
          </Link>
        ) : (
          <Link className="btn" to={'/?run=' + run.id}>
            Dashboard
            <ArrowUpRight />
          </Link>
        )}
        <button className="btn" onClick={() => setExporting(true)}>
          <Download />
          Export
        </button>
      </div>
      {exporting && <ExportModal run={run} index={index} close={() => setExporting(false)} />}
    </div>
  );
}
function RiskList({
  run,
  selected,
  choose,
}: {
  run: Run;
  selected: number;
  choose: (n: number) => void;
}) {
  const grouped = levels
    .map((name) => ({ name, count: run.places.filter((p) => risk(p) === name).length }))
    .filter((v) => v.count);
  return (
    <section className="panel risks">
      <div className="risk-title">
        <h2>Full-run risk</h2>
        <span>{run.places.length}</span>
      </div>
      {!run.places.length && <p>Settlement coverage unavailable. Check uploaded points under Impact.</p>}
      <div className="severity-scale">
        {grouped.map(({ name, count }) => (
          <div key={name} style={{ flex: count, background: colors[name] }} />
        ))}
      </div>
      <div className="risk-key">
        {grouped.map(({ name, count }) => (
          <span key={name}>
            <i style={{ background: colors[name] }} />
            {count} {name}
          </span>
        ))}
      </div>
      <div className="risk-table">
        <div className="risk-row labels">
          <span>Settlement</span>
          <span>Arrival</span>
          <span>Risk</span>
        </div>
        {run.places.map((p, i) => (
          <button
            className="risk-row"
            key={i}
            onClick={() => choose(selected === i ? -2 : i)}
            aria-pressed={selected === i}
          >
            <strong>{p.name}</strong>
            <span>
              {p.arrival === null ? '—' : fmt(p.arrival, Number.isInteger(p.arrival) ? 0 : 1) + ' min'}
            </span>
            <span className={'badge ' + risk(p)}>{risk(p)}</span>
          </button>
        ))}
      </div>
      <Link className="impact-link" to={pathFor(run.id, 'impact')}>
        View impact analysis <ArrowRight />
      </Link>
    </section>
  );
}
export function WorkspaceMap({
  run,
  index,
  onChange,
  initial,
}: {
  run: Run;
  index: number;
  onChange: (n: number) => void;
  initial?: Variable;
}) {
  const [selected, set] = useState(-2);
  const [query, search] = useState('');
  const [show, toggle] = useState(true);
  return (
    <div className={'map-grid workspace-map' + (show ? '' : ' expanded')}>
      <div className="map-actions row">
        <Link className="btn" to={pathFor(run.id, 'twin') + '?t=' + index}>
          <Box />
          3D view
        </Link>
        <button className="btn" aria-expanded={show} onClick={() => toggle(!show)}>
          <PanelRight />
          {show ? 'Hide' : 'Show'} risk
        </button>
      </div>
      <FloodMap
        run={run}
        index={index}
        onChange={onChange}
        selected={selected}
        onSelect={set}
        initial={initial}
      />
      {show && (
        <div className="stack">
          <input
            type="search"
            placeholder="Find village, river or dam"
            aria-label="Find on map"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {query.trim() && (
            <div className="panel pad stack">
              {[
                { name: run.basin.river + ' · ' + run.basin.origin },
                ...run.places,
                ...(run.facilities ?? []),
              ].map(
                (p, i) =>
                  p.name.toLowerCase().includes(query.trim().toLowerCase()) && (
                    <button
                      key={i}
                      className="link"
                      onClick={() => {
                        set(i - 1);
                        search('');
                      }}
                    >
                      {p.name}
                    </button>
                  )
              )}
            </div>
          )}
          <RiskList run={run} selected={selected} choose={set} />
        </div>
      )}
    </div>
  );
}
function Dashboard({ run }: { run: Run }) {
  const [index, set] = useState(
    run.source === 'Example' ? Math.min(7, run.frames.length - 1) : run.frames.length - 1
  );
  return (
    <div className="stack">
      <RunHeading run={run} index={index} picker />
      <div className="between">
        <strong>Readings at {clock(run.frames[index].minute)}</strong>
        <small>
          {run.source === 'Example'
            ? 'Illustrative values · schematic flood boundary'
            : 'Uncalibrated model · scenario screening only'}
        </small>
      </div>
      <Stats run={run} index={index} />
      <WorkspaceMap run={run} index={index} onChange={set} />
      <div className="map-grid below">
        <Chart run={run} index={index} onChange={set} />
        <section className="panel pad details">
          <h2>Simulation details</h2>
          <dl>
            <dt>Source</dt>
            <dd>
              {run.source === 'Example'
                ? 'Illustrative replay'
                : (run.analysis?.model ?? 'Screening') + ' · ' + run.source}
            </dd>
            <dt>Origin</dt>
            <dd>{run.basin.origin}</dd>
            <dt>Simulation ID</dt>
            <dd>{run.id}</dd>
          </dl>
          <Link to={pathFor(run.id)}>
            Open overview <ArrowUpRight />
          </Link>
        </section>
      </div>
    </div>
  );
}
export function DashboardPage() {
  const [params] = useSearchParams();
  const { run, state } = useRun(params.get('run') || nepal.example);
  return run ? <Dashboard key={run.id} run={run} /> : state;
}
