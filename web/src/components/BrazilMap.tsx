import { useEffect, useMemo, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { BenchmarkCity, MapLayerId, MunicipalitySummary } from '../types';
import { MAP_LAYERS } from '../lib/data';

interface Props {
  municipalities: MunicipalitySummary[];
  benchmarks: BenchmarkCity[];
  ufsGeoJson: GeoJSON.FeatureCollection;
  topoJson: Record<string, unknown>;
  activeLayer: MapLayerId;
  selectedId: string | null;
  compareId: string | null;
  flyTarget: { lon: number; lat: number; zoom?: number; seq: number } | null;
  onSelectCity: (id: string) => void;
  onHoverCity: (mun: MunicipalitySummary | null) => void;
}

const UF_LABELS: { uf: string; lon: number; lat: number }[] = [
  { uf: 'AC', lon: -70.4, lat: -9.0 },
  { uf: 'AL', lon: -36.6, lat: -9.6 },
  { uf: 'AM', lon: -64.6, lat: -3.8 },
  { uf: 'AP', lon: -51.8, lat: 1.4 },
  { uf: 'BA', lon: -41.7, lat: -12.6 },
  { uf: 'CE', lon: -39.4, lat: -5.2 },
  { uf: 'DF', lon: -47.9, lat: -15.8 },
  { uf: 'ES', lon: -40.6, lat: -19.6 },
  { uf: 'GO', lon: -49.6, lat: -15.9 },
  { uf: 'MA', lon: -45.2, lat: -5.1 },
  { uf: 'MG', lon: -44.6, lat: -18.6 },
  { uf: 'MS', lon: -54.8, lat: -20.5 },
  { uf: 'MT', lon: -55.9, lat: -12.9 },
  { uf: 'PA', lon: -52.8, lat: -4.2 },
  { uf: 'PB', lon: -36.7, lat: -7.1 },
  { uf: 'PE', lon: -37.8, lat: -8.3 },
  { uf: 'PI', lon: -42.8, lat: -7.6 },
  { uf: 'PR', lon: -51.6, lat: -24.6 },
  { uf: 'RJ', lon: -42.7, lat: -22.3 },
  { uf: 'RN', lon: -36.6, lat: -5.8 },
  { uf: 'RO', lon: -62.9, lat: -10.9 },
  { uf: 'RR', lon: -61.3, lat: 2.1 },
  { uf: 'RS', lon: -53.4, lat: -29.8 },
  { uf: 'SC', lon: -50.4, lat: -27.3 },
  { uf: 'SE', lon: -37.4, lat: -10.6 },
  { uf: 'SP', lon: -48.7, lat: -22.2 },
  { uf: 'TO', lon: -48.3, lat: -10.2 },
];

function buildColorExpression(layerId: MapLayerId): maplibregl.ExpressionSpecification | string {
  if (layerId === 'referencia') {
    return '#e5e1d8';
  }
  const spec = MAP_LAYERS.find((l) => l.id === layerId)!;
  const propMap: Record<Exclude<MapLayerId, 'referencia'>, string> = {
    regularidade: 'st',
    tendencia: 'tr',
    chuva: 'pa',
    secos: 'dry',
  };
  const expr: unknown[] = ['interpolate', ['linear'], ['get', propMap[layerId]]];
  for (const stop of spec.stops) {
    expr.push(stop.value, stop.color);
  }
  return expr as maplibregl.ExpressionSpecification;
}

export function BrazilMap({
  municipalities,
  benchmarks,
  ufsGeoJson,
  topoJson,
  activeLayer,
  selectedId,
  compareId,
  flyTarget,
  onSelectCity,
  onHoverCity,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const loadedRef = useRef(false);
  const hoveredIdRef = useRef<string | null>(null);

  const byId = useMemo(() => {
    const m = new Map<string, MunicipalitySummary>();
    for (const item of municipalities) m.set(item.id, item);
    return m;
  }, [municipalities]);

  const munsGeoJson = useMemo(() => {
    const topo = topoJson as unknown as Topology;
    const objKey = Object.keys(topo.objects)[0];
    const fc = feature(topo, topo.objects[objKey] as GeometryCollection) as GeoJSON.FeatureCollection;
    for (const f of fc.features) {
      const id = String((f.properties as { codarea?: string } | null)?.codarea ?? '');
      const rec = byId.get(id);
      f.properties = rec
        ? {
            id: rec.id,
            n: rec.n,
            uf: rec.uf,
            st: rec.st,
            tr: rec.tr,
            pa: rec.pa,
            dry: rec.dry,
            cv: rec.cv,
          }
        : { id, st: 50, tr: 0, pa: 1200, dry: 3, cv: 20 };
    }
    return fc;
  }, [topoJson, byId]);

  const benchmarksGeoJson = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: benchmarks.map((b) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [b.lon, b.lat] },
        properties: {
          id: b.id,
          n: b.n,
          uf: b.uf,
          sub: b.sub,
          tm: b.tm,
          ttr: b.ttr,
        },
      })),
    }),
    [benchmarks]
  );

  // Keep latest callbacks in refs so MapLibre listeners never go stale
  const onSelectRef = useRef(onSelectCity);
  const onHoverRef = useRef(onHoverCity);
  onSelectRef.current = onSelectCity;
  onHoverRef.current = onHoverCity;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {},
        layers: [
          {
            id: 'background',
            type: 'background',
            paint: { 'background-color': '#ece8df' },
          },
        ],
      },
      center: [-52.8, -14.8],
      zoom: 3.7,
      minZoom: 3.0,
      maxZoom: 11,
      maxBounds: [
        [-84, -39],
        [-24, 11],
      ],
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

    map.on('load', () => {
      loadedRef.current = true;

      map.addSource('muns', { type: 'geojson', data: munsGeoJson });
      map.addSource('ufs', { type: 'geojson', data: ufsGeoJson });
      map.addSource('benchmarks', { type: 'geojson', data: benchmarksGeoJson });

      // Crisp offline DOM state labels (pointer-events: none, zero external glyph server dependency)
      for (const u of UF_LABELS) {
        const el = document.createElement('span');
        el.className = 'uf-map-label';
        el.textContent = u.uf;
        new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([u.lon, u.lat]).addTo(map);
      }

      map.addLayer({
        id: 'muns-fill',
        type: 'fill',
        source: 'muns',
        paint: {
          'fill-color': buildColorExpression(activeLayer),
          'fill-opacity': 0.94,
        },
      });

      map.addLayer({
        id: 'muns-line',
        type: 'line',
        source: 'muns',
        minzoom: 5.5,
        paint: {
          'line-color': 'rgba(24, 26, 27, 0.14)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 5.5, 0.25, 9, 0.75],
        },
      });

      map.addLayer({
        id: 'ufs-line',
        type: 'line',
        source: 'ufs',
        paint: {
          'line-color': 'rgba(28, 30, 32, 0.42)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 3.5, 0.85, 7, 1.5],
        },
      });

      map.addLayer({
        id: 'muns-hover',
        type: 'line',
        source: 'muns',
        filter: ['==', ['get', 'id'], ''],
        paint: {
          'line-color': '#181a1b',
          'line-width': 1.8,
        },
      });

      map.addLayer({
        id: 'muns-compare',
        type: 'line',
        source: 'muns',
        filter: ['==', ['get', 'id'], ''],
        paint: {
          'line-color': '#256078',
          'line-width': 2.5,
        },
      });

      map.addLayer({
        id: 'muns-selected',
        type: 'line',
        source: 'muns',
        filter: ['==', ['get', 'id'], ''],
        paint: {
          'line-color': '#111315',
          'line-width': 2.8,
        },
      });

      // Benchmark 63-city markers (visible in 'referencia' mode)
      const refSpec = MAP_LAYERS.find((l) => l.id === 'referencia')!;
      const refColorExpr: unknown[] = ['interpolate', ['linear'], ['get', 'sub']];
      for (const s of refSpec.stops) refColorExpr.push(s.value, s.color);

      map.addLayer({
        id: 'benchmarks-circle',
        type: 'circle',
        source: 'benchmarks',
        layout: {
          visibility: activeLayer === 'referencia' ? 'visible' : 'none',
        },
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3.5, 6.5, 7, 9.5],
          'circle-color': refColorExpr as maplibregl.ExpressionSpecification,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.6,
          'circle-opacity': 0.96,
        },
      });

      // Click handler: prefer benchmark marker when visible, else municipality polygon
      map.on('click', (e) => {
        const layersToQuery =
          map.getLayoutProperty('benchmarks-circle', 'visibility') === 'visible'
            ? ['benchmarks-circle', 'muns-fill']
            : ['muns-fill'];
        const feats = map.queryRenderedFeatures(e.point, { layers: layersToQuery });
        const id = feats[0]?.properties?.id ? String(feats[0].properties.id) : null;
        if (id) onSelectRef.current(id);
      });

      map.on('mousemove', (e) => {
        const layersToQuery =
          map.getLayoutProperty('benchmarks-circle', 'visibility') === 'visible'
            ? ['benchmarks-circle', 'muns-fill']
            : ['muns-fill'];
        const feats = map.queryRenderedFeatures(e.point, { layers: layersToQuery });
        const id = feats[0]?.properties?.id ? String(feats[0].properties.id) : null;
        map.getCanvas().style.cursor = id ? 'pointer' : '';
        if (id !== hoveredIdRef.current) {
          hoveredIdRef.current = id;
          map.setFilter('muns-hover', ['==', ['get', 'id'], id ?? '']);
          onHoverRef.current(id ? byId.get(id) ?? null : null);
        }
      });

      map.on('mouseleave', 'muns-fill', () => {
        hoveredIdRef.current = null;
        map.setFilter('muns-hover', ['==', ['get', 'id'], '']);
        onHoverRef.current(null);
      });
    });

    mapRef.current = map;
    return () => {
      loadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, [munsGeoJson, ufsGeoJson, benchmarksGeoJson, byId]);

  // Update active layer color ramp & benchmark marker visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.setPaintProperty('muns-fill', 'fill-color', buildColorExpression(activeLayer));
    map.setLayoutProperty(
      'benchmarks-circle',
      'visibility',
      activeLayer === 'referencia' ? 'visible' : 'none'
    );
  }, [activeLayer]);

  // Highlight selected and compared municipalities
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.setFilter('muns-selected', ['==', ['get', 'id'], selectedId ?? '']);
    map.setFilter('muns-compare', ['==', ['get', 'id'], compareId ?? '']);
  }, [selectedId, compareId]);

  // Smooth flyTo on search / shortlist selection
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current || !flyTarget) return;
    map.flyTo({
      center: [flyTarget.lon, flyTarget.lat],
      zoom: Math.max(map.getZoom(), flyTarget.zoom ?? 6.2),
      duration: 700,
      essential: true,
    });
  }, [flyTarget]);

  return <div ref={containerRef} className="map-canvas" />;
}
