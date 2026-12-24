import { siteAt } from '../../data/model';
import { useEffect, useState, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { colored, marker, shape, tiles, type MapProps } from './layers';
import type { Point } from '../../data/model';
const ll = ([x, y]: Point) => L.latLng(y, x);
// Non-WebGL devices still get the same geographic layers, playback and measurements.
export default function FlatMap(props: MapProps) {
  const ref = useRef<HTMLDivElement>(null),
    latest = useRef(props);
  latest.current = props;
  const [map, setMap] = useState<L.Map>();
  const { run, layers, tool, base } = props,
    b = run.basin;
  useEffect(() => {
    const [w, s, e, n] = b.relief;
    const m = L.map(ref.current!, {
      zoomControl: false,
      attributionControl: false,
      zoomSnap: 0.1,
      maxZoom: 18,
    });
    L.imageOverlay(
      '/terrain/' + b.key + '.webp',
      [
        [s, w],
        [n, e],
      ],
      { className: 'leaflet-relief' }
    ).addTo(m);
    const reset = () => m.fitBounds(L.latLngBounds(b.route.map(ll)), { padding: [28, 28] });
    reset();
    m.on('click', (e) => latest.current.onClick([e.latlng.lng, e.latlng.lat]));
    props.view.current = {
      reset,
      focus: (p) => m.panTo(ll(p)),
      zoom: (d) => m.setZoom(m.getZoom() + d),
      tilt: () => latest.current.onError('3D terrain requires WebGL. You can keep using this 2D map.'),
    };
    const obs = new ResizeObserver(() => m.invalidateSize());
    obs.observe(ref.current!);
    setMap(m);
    return () => {
      obs.disconnect();
      m.remove();
    };
  }, [run]);
  useEffect(() => {
    if (!map || base === 'terrain' || base === 'light' || base === 'dark') return;
    const t = L.tileLayer(tiles[base], { pane: 'overlayPane' })
      .on('tileerror', () => latest.current.onError('Online tiles unavailable. Showing local terrain.'))
      .addTo(map);
    return () => {
      t.remove();
    };
  }, [map, base]);
  useEffect(() => {
    if (!map) return;
    const g = L.layerGroup().addTo(map);
    if (layers.river) L.polyline(b.route.map(ll), { color: '#61c6f8', weight: 3 }).addTo(g);
    if (layers.flood)
      L.geoJSON(colored(props), {
        style: (f) => ({ fillColor: f?.properties.color, fillOpacity: props.opacity, stroke: false }),
        onEachFeature: (f, l) => {
          l.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            props.onClick(
              [e.latlng.lng, e.latlng.lat],
              props.variable === 'extent' ? 1 : f.properties[props.variable]
            );
          });
        },
      }).addTo(g);
    for (let i = -1; i < run.places.length + (run.facilities?.length ?? 0); i++) {
      if (i < 0 ? !layers.source : i >= run.places.length ? !layers.infrastructure : !layers.settlements)
        continue;
      const el = marker(run, i, () => latest.current.onSelect(i));
      if (i === props.selected) el.classList.add('selected');
      L.marker(ll(siteAt(run, i)?.coords ?? b.route[0]), {
        icon: L.divIcon({ html: el, className: '', iconSize: [16, 16] }),
      }).addTo(g);
    }
    L.geoJSON(shape(props), { style: { color: '#21334e', weight: 2, dashArray: '4 3' } }).addTo(g);
    props.points.forEach((p) =>
      L.circleMarker(ll(p), { radius: 4, color: 'white', fillColor: '#21334e', fillOpacity: 1 }).addTo(g)
    );
    map.getContainer().style.cursor = tool ? 'crosshair' : 'grab';
    return () => {
      g.remove();
    };
  }, [map, props.data, props.opacity, layers, props.points, props.selected, props.variable, tool]);
  return <div className={'map-canvas ' + base} ref={ref} />;
}
