import { footprints, tileXY } from './context';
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
    if (map && props.selected >= -1) {
      props.view.current?.focus(siteAt(run, props.selected)?.coords ?? b.route[0]);
    }
  }, [map, props.selected]);
  useEffect(() => {
    const [w, s, e, n] = b.relief;
    const m = L.map(ref.current!, {
      zoomControl: false,
      attributionControl: false,
      zoomSnap: 0.1,
      maxZoom: 18,
    });
    L.imageOverlay(
      b.custom?.image ?? '/terrain/' + b.key + '.webp',
      [
        [s, w],
        [n, e],
      ],
      { className: 'leaflet-relief' }
    ).addTo(m);
    const reset = () =>
      m.fitBounds(b.custom ? L.latLngBounds([s, w], [n, e]) : L.latLngBounds(b.route.map(ll)), {
        padding: [28, 28],
      });
    reset();
    m.on('click', (e) => latest.current.onClick([e.latlng.lng, e.latlng.lat]));
    props.view.current = {
      reset,
      focus: (p) => m.setView(ll(p), Math.max(m.getZoom(), 16)),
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
    const t = L.tileLayer(tiles[base], { opacity: 0.88, pane: 'overlayPane' })
      .on('tileerror', () => latest.current.onError('Online tiles unavailable. Showing local terrain.'))
      .addTo(map);
    return () => {
      t.remove();
    };
  }, [map, base]);
  useEffect(() => {
    if (!map) return;
    if (!layers.buildings && !layers.roads) return;
    const buildings = L.layerGroup().addTo(map);
    const ctl = new AbortController();
    let version = 0;
    function refresh() {
      const active = ++version;
      buildings.clearLayers();
      if (!map || map.getZoom() < 15) return;
      const p = map.getBounds(),
        [w, n] = tileXY([p.getWest(), p.getNorth()]),
        [e, s] = tileXY([p.getEast(), p.getSouth()]);
      for (let x = w; x <= e; x++)
        for (let y = n; y <= s; y++)
          footprints(x, y, ctl.signal)
            .then((data) => {
              if (version !== active || ctl.signal.aborted) return;
              if (layers.roads)
                L.geoJSON(data.roads, {
                  interactive: false,
                  style: { color: '#fff2c0', weight: 2 },
                }).addTo(buildings);
              if (layers.buildings)
                L.geoJSON(data.features, {
                  interactive: false,
                  style: { color: '#362c18', weight: 1, fillColor: '#fce7c7', fillOpacity: 0.7 },
                }).addTo(buildings);
            })
            .catch(() => {});
    }
    map.on('moveend', refresh);
    refresh();
    return () => {
      ctl.abort();
      map.off('moveend', refresh);
      buildings.remove();
    };
  }, [map, layers.buildings, layers.roads]);
  useEffect(() => {
    if (!map) return;
    const g = L.layerGroup().addTo(map);
    if (layers.river && !b.custom) L.polyline(b.route.map(ll), { color: '#61c6f8', weight: 3 }).addTo(g);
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
