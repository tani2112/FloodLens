import { useState } from 'react';
import { MapPinned } from 'lucide-react';
import { clock, fmt, levels, nepal, risk, type Run } from '../../data/model';
import { assets } from '../../data/nepal-impact.json';
import { FloodMap } from '../map/FloodMap';

export function Impact({ run, index, set }: { run: Run; index: number; set: (n: number) => void }) {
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
      {tab === 'Settlements' && !run.places.length && (
        <p>
          No settlement inventory supplied. Add point data in the scenario wizard to assess sites under
          Infrastructure.
        </p>
      )}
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
              {run.facilities.some((a) => a.population != null) && (
                <p>
                  Population at exposed points ·{' '}
                  {fmt(
                    run.facilities
                      .filter((a) => a.depth >= 0.1)
                      .reduce((n, a) => n + (a.population ?? 0), 0),
                    0
                  )}
                  . Supplied counts only. Check for overlapping populations.
                </p>
              )}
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
                    {a.population != null && (
                      <small>
                        {a.population} people · {a.source}
                      </small>
                    )}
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
