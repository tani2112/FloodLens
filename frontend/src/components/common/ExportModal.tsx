import { useState } from 'react';
import { Globe2, Download, FileJson, Map, Printer, Table2, ChartSpline } from 'lucide-react';
import type { Run } from '../../data/model';
import { risk } from '../../data/model';
import { frameData } from '../map/geometry';
import { Modal, msg } from './ui';
export function download(name: string, body: string | Blob, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
export function ExportModal({ run, close, index }: { run: Run; close: () => void; index: number }) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const meta = {
    simulationId: run.id,
    source: run.source,
    basin: run.basin.name,
    event: run.event,
    parameters: run.parameters,
  };
  const json = (filename: string, value: unknown) =>
    download(
      run.id + '-' + filename,
      JSON.stringify(value, null, 2),
      filename.endsWith('geojson') ? 'application/geo+json' : 'application/json'
    );
  async function geo(kml = false) {
    setBusy(true);
    setError('');
    try {
      const fc = await frameData(run, index);
      if (!kml) json('extent-' + index + '.geojson', { ...fc, ...meta, minute: run.frames[index].minute });
      else {
        const rings = fc.features
          .map(
            (f) =>
              '<Polygon><outerBoundaryIs><LinearRing><coordinates>' +
              f.geometry.coordinates[0].map(([x, y]) => x + ',' + y + ',0').join(' ') +
              '</coordinates></LinearRing></outerBoundaryIs></Polygon>'
          )
          .join('');
        const title = run.source + ' · ' + run.id + ' · ' + run.frames[index].minute.toFixed(1) + ' min';
        const content =
          '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>' +
          title +
          '</name><MultiGeometry>' +
          rings +
          '</MultiGeometry></Placemark></kml>';
        download(run.id + '-extent-' + index + '.kml', content, 'application/vnd.google-earth.kml+xml');
      }
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  }
  function csv() {
    const rows = run.places.map((p) =>
      [run.id, run.source, p.name, ...p.coords, p.depth, p.arrival ?? '', risk(p)]
        .map((v) => '"' + String(v).replaceAll('"', '""') + '"')
        .join(',')
    );
    download(
      run.id + '-settlements.csv',
      ['Run,Source,Settlement,Longitude,Latitude,Depth (m),Arrival (min),Risk', ...rows].join('\r\n'),
      'text/csv'
    );
  }
  return (
    <Modal title="Export simulation" close={close}>
      <p>
        {run.basin.name} · {run.id}
      </p>
      <div className="export-list">
        <button disabled={busy} onClick={() => geo()}>
          <Map />
          <span>
            Flood extent · GeoJSON<small>Selected frame at {run.frames[index].minute.toFixed(1)} min</small>
          </span>
          <Download />
        </button>
        <button onClick={() => json('timeline.json', { ...meta, timesteps: run.frames })}>
          <ChartSpline />
          <span>
            Simulation timeline · JSON<small>All {run.frames.length} recorded time steps</small>
          </span>
          <Download />
        </button>
        <button
          onClick={() =>
            json('impact.json', {
              ...meta,
              settlements: run.places.map((p) => ({ ...p, risk: risk(p) })),
              roads: run.roads ?? null,
            })
          }
        >
          <FileJson />
          <span>
            Impact summary · JSON<small>Settlement and available road data</small>
          </span>
          <Download />
        </button>
        <button onClick={csv}>
          <Table2 />
          <span>
            Settlement exposure · CSV<small>Coordinates, arrival, depth and risk</small>
          </span>
          <Download />
        </button>
        <button disabled={busy} onClick={() => geo(true)}>
          <Globe2 />
          <span>
            Google Earth · KML<small>Flood extent at the selected frame</small>
          </span>
          <Download />
        </button>
        <button
          onClick={() => {
            close();
            setTimeout(() => window.print(), 100);
          }}
        >
          <Printer />
          <span>
            Print current view<small>Use your browser to save a PDF</small>
          </span>
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </Modal>
  );
}
