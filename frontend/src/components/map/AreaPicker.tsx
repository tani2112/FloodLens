import { useRef, useEffect, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { domain, readDem, type Raster } from '../../services/domain';
import { type Basin, type Point } from '../../data/model';
import { msg } from '../common/ui';
import { tiles } from './layers';

export default function AreaPicker({ basin, apply }: { basin: Basin; apply: (b: Basin) => void }) {
  const box = useRef<HTMLDivElement>(null),
    map = useRef<L.Map>();
  const [dem, setDem] = useState<Raster>(),
    [bounds, setBounds] = useState<number[]>(),
    [source, set] = useState<Point>(),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const [mode, choose] = useState<'extent' | 'source'>('extent');
  useEffect(() => {
    const m = (map.current = L.map(box.current!, { doubleClickZoom: false }).setView(
      [basin.route[0][1], basin.route[0][0]],
      10
    ));
    L.tileLayer(tiles.streets, {
      attribution: 'Esri · HERE · Garmin · © OpenStreetMap contributors',
      maxZoom: 17,
    }).addTo(m);
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(box.current!);
    return () => {
      resize.disconnect();
      m.remove();
    };
  }, []);
  useEffect(() => {
    const m = map.current!,
      layer = L.layerGroup().addTo(m);
    let start: L.LatLng | undefined;
    if (bounds)
      L.rectangle(
        [
          [bounds[1], bounds[0]],
          [bounds[3], bounds[2]],
        ],
        { color: '#2060eb', weight: 2 }
      ).addTo(layer);
    if (source)
      L.circleMarker([source[1], source[0]], { color: '#d53341', fillOpacity: 0.85 }).addTo(layer);
    function click(e: L.LeafletMouseEvent) {
      if (busy) return;
      fail('');
      if (mode === 'source') {
        set([e.latlng.lng, e.latlng.lat]);
        return;
      }
      if (!start) {
        start = e.latlng;
        L.circleMarker(start, { radius: 4 }).addTo(layer);
        return;
      }
      const b = L.latLngBounds(start, e.latlng);
      setBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
      set(undefined);
      choose('source');
    }
    m.on('click', click);
    return () => {
      m.off('click', click);
      layer.remove();
    };
  }, [bounds, source, mode, busy]);
  return (
    <div className="stack">
      <p>
        Zoom to a dam or river. Click opposite corners, then select the breach. Use online Mapzen
        elevations or a local north-up EPSG:4326 GeoTIFF in metres. Browser only. Closed edges and
        unconditioned terrain can trap water.
      </p>
      <input
        type="file"
        aria-label="Elevation GeoTIFF"
        accept=".tif,.tiff"
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          wait(true);
          fail('');
          setDem(undefined);
          setBounds(undefined);
          set(undefined);
          try {
            const raster = await readDem(file);
            setDem(raster);
            const [w, s, e, n] = raster.bounds;
            setBounds(raster.bounds);
            choose('source');
            map.current?.fitBounds([
              [s, w],
              [n, e],
            ]);
          } catch (e) {
            fail(msg(e));
          } finally {
            wait(false);
          }
        }}
      />
      <div
        ref={box}
        style={{ height: 310, borderRadius: 10, zIndex: 0 }}
        aria-label="Draw the study region"
      />
      <div className="between">
        <button
          type="button"
          className="btn"
          onClick={() => {
            choose('extent');
            setBounds(undefined);
            set(undefined);
          }}
        >
          Draw rectangle
        </button>
        <strong>
          {mode === 'extent'
            ? 'Click two corners'
            : source
              ? source.map((v) => v.toFixed(4)).join(', ')
              : 'Click the breach location'}
        </strong>
      </div>
      <small>{dem?.source ?? 'Mapzen Terrain Tiles'} · 0.5–80 km per side · up to 240 × 240 cells</small>
      <button
        className="btn primary"
        type="button"
        disabled={busy || !bounds || !source}
        onClick={async () => {
          wait(true);
          fail('');
          try {
            apply(await domain(bounds!, source!, dem));
          } catch (e) {
            fail(msg(e));
          } finally {
            wait(false);
          }
        }}
      >
        {busy ? 'Preparing terrain…' : 'Use custom terrain'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
