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
    created: run.created,
    status: run.status,
    coordinateSystem: 'EPSG:4326',
    analysis: run.analysis ?? null,
    description:
      run.source === 'Example'
        ? 'Illustrative flood corridor and sample readings'
        : (run.analysis?.model ?? 'Simulation') + ' · uncalibrated screening only',
    parameters: run.parameters,
    release: run.release,
  };
  const json = (filename: string, value: unknown) =>
    download(
      run.id + '-' + filename,
      JSON.stringify(value, null, 2),
      filename.endsWith('geojson') ? 'application/geo+json' : 'application/json'
    );
  const escapeXML = (text: string) =>
    text
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  async function geo(kml: boolean | 'shp' = false) {
    setBusy(true);
    setError('');
    try {
      const fc = await frameData(run, index);
      if (kml === 'shp') {
        const { shapefile } = await import('../../services/shapefile');
        download(
          run.id + '-extent-' + index + '.zip',
          shapefile(fc, { ...meta, minute: run.frames[index].minute }),
          'application/zip'
        );
      } else if (!kml)
        json('extent-' + index + '.geojson', { ...fc, ...meta, minute: run.frames[index].minute });
      else {
        const rings = fc.features
          .map(
            (f) =>
              '<Placemark><ExtendedData>' +
              Object.entries(f.properties)
                .map(
                  ([name, value]) =>
                    '<Data name="' +
                    escapeXML(name) +
                    '"><value>' +
                    escapeXML(String(value ?? '')) +
                    '</value></Data>'
                )
                .join('') +
              '</ExtendedData><Polygon><outerBoundaryIs><LinearRing><coordinates>' +
              f.geometry.coordinates[0].map(([x, y]) => x + ',' + y + ',0').join(' ') +
              '</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>'
          )
          .join('');
        const title = run.source + ' · ' + run.id + ' · ' + run.frames[index].minute.toFixed(5) + ' min';
        const content =
          '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>' +
          escapeXML(title) +
          '</name><description>' +
          escapeXML(JSON.stringify(meta)) +
          '</description>' +
          rings +
          '</Document></kml>';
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
            Flood extent · GeoJSON
            <small>Selected frame at {run.frames[index].minute.toFixed(1)} min</small>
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
              infrastructure: run.facilities ?? null,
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
        <button disabled={busy} onClick={() => geo('shp')}>
          <Map />
          <span>
            Shapefile · ZIP<small>WGS 84 polygons, attributes and metadata</small>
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
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              (await import('../../services/report')).report(run);
            } catch (e) {
              setError(msg(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Download />
          <span>
            Scenario report · PDF<small>Peak metrics, area over time and site exposure</small>
          </span>
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </Modal>
  );
}
