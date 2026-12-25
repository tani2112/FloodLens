import { siteAt } from '../../data/model';
import './terrain';
import { loadElevation } from '../../services/terrain';
import { contours } from './contours';
import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import maplibregl, { type GeoJSONSource, type LngLatLike, type Map as GLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { blank, distance } from './geometry';
import { marker, colored, lines, shape, tiles, type MapProps } from './layers';

const FlatMap = lazy(() => import('./FlatMap'));
export default function MapCanvas(props: MapProps) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const [failed, setFailed] = useState(false);
  const [map, setMap] = useState<GLMap>();
  const fitted = useRef(false);
  const { run, base, layers, points, variable, data, selected, tool } = props;
  const b = run.basin;
  useEffect(() => {
    if (map && props.selected >= -1) {
      props.view.current?.focus(siteAt(run, props.selected)?.coords ?? b.route[0]);
    }
  }, [map, props.selected]);
  useEffect(() => {
    if (b.custom) return;
    const [w, s, e, n] = b.relief;
    const bearing = b.key === 'NP' ? -26 : 0;
    let m: GLMap;
    try {
      m = new maplibregl.Map({
        container: box.current!,
        attributionControl: false,
        style: {
          version: 8,
          sources: {
            relief: {
              type: 'image',
              url: '/terrain/' + b.key + '.webp',
              coordinates: [
                [w, n],
                [e, n],
                [e, s],
                [w, s],
              ],
            },
            drainage: { type: 'geojson', data: '/terrain/' + b.key + '-drainage.geojson' },
            river: { type: 'geojson', data: lines(b.route) },
            topo: { type: 'geojson', data: blank() },
            context: { type: 'vector', tiles: ['context://{z}/{x}/{y}'], minzoom: 14, maxzoom: 14 },
            wet: { type: 'geojson', data: blank(), tolerance: 0 },
            draw: { type: 'geojson', data: blank() },
          },
          layers: [
            { id: 'land', type: 'background', paint: { 'background-color': '#d7e0cf' } },
            { id: 'terrain', type: 'raster', source: 'relief', paint: { 'raster-fade-duration': 0 } },
            {
              id: 'drainage',
              type: 'line',
              source: 'drainage',
              paint: { 'line-width': 1.2, 'line-color': '#54aaee', 'line-opacity': 0.66 },
            },
            {
              id: 'river',
              type: 'line',
              source: 'river',
              paint: { 'line-width': 3, 'line-color': '#61c6f8' },
            },
            {
              id: 'contours',
              type: 'line',
              source: 'topo',
              minzoom: 13,
              paint: { 'line-color': '#4a4928', 'line-width': 0.85, 'line-opacity': 0.38 },
            },
            {
              id: 'roads',
              type: 'line',
              source: 'context',
              'source-layer': 'transportation',
              minzoom: 14,
              filter: ['==', ['geometry-type'], 'LineString'],
              paint: {
                'line-color': '#fff2c0',
                'line-opacity': 0.85,
                'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1, 18, 5],
              },
            },
            {
              id: 'bank',
              type: 'fill',
              source: 'context',
              'source-layer': 'water',
              minzoom: 14,
              paint: { 'fill-color': '#397fa8', 'fill-opacity': 0.55 },
            },
            {
              id: 'houses',
              type: 'fill-extrusion',
              source: 'context',
              'source-layer': 'building',
              minzoom: 14,
              paint: {
                'fill-extrusion-color': '#f9e3bf',
                'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5],
                'fill-extrusion-opacity': 0.86,
              },
            },
            {
              id: 'wet',
              type: 'fill',
              source: 'wet',
              paint: {
                'fill-color': ['get', 'color'],
                'fill-opacity': 0.88,
                'fill-outline-color': ['get', 'color'],
              },
            },
            {
              id: 'footprints',
              type: 'line',
              source: 'context',
              'source-layer': 'building',
              minzoom: 14,
              paint: {
                'line-color': '#332614',
                'line-opacity': 0.85,
                'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.55, 17, 1.25],
              },
            },
            {
              id: 'outline',
              type: 'line',
              source: 'draw',
              paint: { 'line-color': '#243650', 'line-dasharray': [2, 1], 'line-width': 3 },
            },
            {
              id: 'polygon',
              type: 'fill',
              source: 'draw',
              filter: ['==', '$type', 'Polygon'],
              paint: { 'fill-color': '#173456', 'fill-opacity': 0.2 },
            },
          ],
        },
        center: b.route[Math.floor(b.route.length / 2)] as LngLatLike,
        zoom: 11,
        maxZoom: 19,
        preserveDrawingBuffer: true,
        fadeDuration: 0,
      });
    } catch {
      setFailed(true);
      return;
    }
    const reset = () => {
      if (!box.current?.isConnected) return;
      if (m.getTerrain()) m.setTerrain(null);

      const start = b.route[0],
        last = b.route.at(-1)!;
      const mobile = box.current!.clientWidth < 600;
      const mid =
        b.key === 'NP' ? [85.329, 28.185] : [(start[0] + last[0]) / 2, (start[1] + last[1]) / 2];
      const km = distance(start, last),
        factor = b.key === 'NP' ? 1.12 : 1.25;
      const pixels = Math.min(
        box.current!.clientHeight * (mobile ? 0.82 : 1),
        box.current!.clientWidth * (mobile ? 0.96 : 0.8)
      );
      const zoom =
        (b.key === 'NP' && !mobile ? 0.37 : 0) +
        Math.log2((40075 * Math.cos((mid[1] * Math.PI) / 180) * pixels) / (512 * km * factor));
      if (run.source !== 'Example') {
        m.jumpTo({ center: start as LngLatLike, bearing: 0, pitch: 0, zoom: 12 });
        return;
      }
      const minZoom = Math.log2(
        (360 *
          (Math.cos((bearing * Math.PI) / 180) * box.current!.clientWidth +
            Math.abs(Math.sin((bearing * Math.PI) / 180)) * box.current!.clientHeight)) /
          (512 * (e - w))
      );
      m.jumpTo({
        center: mid as LngLatLike,
        bearing: mobile ? 0 : bearing,
        pitch: 0,
        zoom: Math.max(zoom, minZoom + 0.05),
      });
    };
    reset();
    const obs = new ResizeObserver(() => {
      if (!box.current?.isConnected) return;
      m.resize();
      if (run.source === 'Example' && m.getZoom() < 13) reset();
    });
    obs.observe(box.current!);
    let revision = 0;
    let heights: Promise<Int16Array> | undefined;
    const updateContours = async () => {
      const key = ++revision;
      if (m.getZoom() < 13 || !m.getSource('topo')) return;
      const bounds = m.getBounds();
      try {
        const z = await (heights ??= loadElevation(b));
        if (key !== revision || !box.current?.isConnected) return;
        const paths = contours(b, z, [
          bounds.getWest(),
          bounds.getSouth(),
          bounds.getEast(),
          bounds.getNorth(),
        ]);
        (m.getSource('topo') as GeoJSONSource).setData({ type: 'MultiLineString', coordinates: paths });
      } catch {
        heights = undefined;
      }
    };
    m.on('moveend', updateContours);
    m.on('load', () => {
      setMap(m);
      latest.current.onBearing(m.getBearing());
    });
    m.on('rotate', () => latest.current.onBearing(m.getBearing()));
    m.on('error', (ev) => {
      if ('sourceId' in ev && ev.sourceId === 'online') {
        latest.current.onError('Online tiles unavailable. Showing local terrain.');
        return;
      }
      if ('sourceId' in ev && ev.sourceId === 'terrain3d') {
        latest.current.onError('3D data unavailable. Showing the 2D map.');
        m.setTerrain(null);
        m.easeTo({ pitch: 0 });
      }
    });
    m.on('click', (evt) => {
      const f = m.queryRenderedFeatures(evt.point, { layers: ['wet'] })[0];
      latest.current.onClick(
        evt.lngLat.toArray(),
        latest.current.variable === 'extent' && f ? 1 : f?.properties[latest.current.variable]
      );
    });
    props.view.current = {
      reset,
      zoom: (delta) => m.zoomTo(m.getZoom() + delta, { duration: 250 }),
      focus: (p) =>
        m.easeTo({
          center: p as LngLatLike,
          zoom: Math.max(m.getZoom(), 15.4),
          pitch: 46,
          duration: 750,
        }),
      tilt: () => {
        if (!m.getLayer('wet')) return;
        if (!m.getSource('terrain3d'))
          m.addSource('terrain3d', {
            type: 'raster-dem',
            encoding: 'terrarium',
            tiles: ['basin://' + b.key + '/{z}/{x}/{y}'],
            tileSize: 256,
            maxzoom: 11,
          });
        const active = !!m.getTerrain();
        m.setTerrain(active ? null : { source: 'terrain3d', exaggeration: 1.15 });
        m.easeTo({ pitch: active ? 0 : 40, zoom: m.getZoom() + (active ? -0.4 : 0.4), duration: 450 });
      },
    };
    return () => {
      revision++;
      obs.disconnect();
      props.view.current = null;
      m.remove();
    };
  }, [run]);
  useEffect(() => {
    if (!map) return;
    if (map.getLayer('online')) {
      map.removeLayer('online');
      map.removeSource('online');
    }
    const muted = base === 'dark' || base === 'light';
    map.setPaintProperty('terrain', 'raster-saturation', muted ? -0.92 : 0);
    map.setPaintProperty('terrain', 'raster-brightness-min', base === 'light' ? 0.46 : 0);
    map.setPaintProperty('terrain', 'raster-brightness-max', base === 'dark' ? 0.36 : 1);
    if (base === 'satellite' || base === 'streets') {
      map.addSource('online', { type: 'raster', tiles: [tiles[base]], tileSize: 256, maxzoom: 18 });
      map.addLayer(
        {
          id: 'online',
          source: 'online',
          type: 'raster',
          paint: { 'raster-opacity': base === 'satellite' ? 0.82 : 0.94, 'raster-saturation': -0.14 },
        },
        'drainage'
      );
    }
  }, [map, base]);
  useEffect(() => {
    if (!map) return;
    if (!fitted.current && selected < -1 && run.source !== 'Example' && data.features.length) {
      const bounds = new maplibregl.LngLatBounds();
      for (const feature of data.features)
        for (const p of feature.geometry.coordinates[0]) bounds.extend(p as LngLatLike);
      map.fitBounds(bounds, { padding: 85, maxZoom: 14, animate: false });
      fitted.current = true;
    }
    (map.getSource('wet') as GeoJSONSource).setData(colored(props));
    map.setPaintProperty('wet', 'fill-opacity', props.opacity);
    for (const layer of ['houses', 'footprints'])
      map.setLayoutProperty(layer, 'visibility', layers.buildings ? 'visible' : 'none');
    map.setLayoutProperty('roads', 'visibility', layers.roads ? 'visible' : 'none');
    map.setLayoutProperty('bank', 'visibility', layers.river ? 'visible' : 'none');
    map.setLayoutProperty('wet', 'visibility', layers.flood ? 'visible' : 'none');
    map.setLayoutProperty('drainage', 'visibility', layers.river ? 'visible' : 'none');
    map.setLayoutProperty('river', 'visibility', layers.river ? 'visible' : 'none');
  }, [map, data, layers, variable, props.opacity]);
  useEffect(() => {
    if (!map) return;
    const markers: maplibregl.Marker[] = [];
    for (let i = -1; i < run.places.length + (run.facilities?.length ?? 0); i++) {
      if (
        i === -1 ? !layers.source : i >= run.places.length ? !layers.infrastructure : !layers.settlements
      )
        continue;
      const el = marker(run, i, () => latest.current.onSelect(i));
      if (i === selected) el.classList.add('selected');
      markers.push(
        new maplibregl.Marker({ element: el })
          .setLngLat((siteAt(run, i)?.coords ?? b.route[0]) as LngLatLike)
          .addTo(map)
      );
    }
    return () => {
      markers.forEach((m) => m.remove());
    };
  }, [map, run, selected, layers]);
  useEffect(() => {
    if (!map) return;
    (map.getSource('draw') as GeoJSONSource).setData(shape(props));
    map.getCanvas().style.cursor = tool ? 'crosshair' : 'grab';
    const marks = points.map((p) => {
      const el = document.createElement('div');
      el.className = 'draw-dot';
      return new maplibregl.Marker({ element: el }).setLngLat(p as LngLatLike).addTo(map);
    });
    return () => {
      marks.forEach((m) => m.remove());
    };
  }, [map, points, tool]);
  if (failed || b.custom)
    return (
      <Suspense>
        <FlatMap {...props} />
      </Suspense>
    );
  return <div ref={box} className="map-canvas" />;
}
