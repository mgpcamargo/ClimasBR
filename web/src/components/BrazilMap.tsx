import { useEffect, useMemo, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { MapLayerId, MunicipalitySummary, ObservedStation } from '../types';
import type { ComputedMunRain, ComputedStationMetrics } from '../lib/windowStats';
import { MAP_LAYERS } from '../lib/data';

interface Props {
  municipalities: MunicipalitySummary[];
  munRain: Map<string, ComputedMunRain>;
  stations: ObservedStation[];
  stationMetrics: Map<string, ComputedStationMetrics>;
  ufsGeoJson: GeoJSON.FeatureCollection;
  topoJson: Record<string, unknown>;
  activeLayer: MapLayerId;
  selectedMunId: string | null;
  selectedStationId: string | null;
  compareMunId: string | null;
  flyTarget: { lon: number; lat: number; zoom?: number; seq: number } | null;
  onSelectCity: (munId: string, stationId?: string | null) => void;
  onHoverTarget: (target: { mun?: MunicipalitySummary; stn?: ObservedStation } | null) => void;
}

const BRAZIL_BOUNDS: [[number, number], [number, number]] = [
  [-74.0, -33.8],
  [-34.7, 5.3],
];

function getBrazilPadding(): maplibregl.PaddingOptions {
  if (typeof window !== 'undefined' && window.innerWidth <= 780) {
    return { top: 245, right: 12, bottom: 118, left: 12 };
  }
  return { top: 24, right: 24, bottom: 24, left: 380 };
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

function buildMunFillColor(layerId: MapLayerId): maplibregl.ExpressionSpecification | string {
  const spec = MAP_LAYERS.find((l) => l.id === layerId)!;
  if (spec.mapKind === 'stations') {
    // Pure parchment paper base for zero-interpolation observed thermometer views
    return '#e5e0d5';
  }
  const stopsExpr: unknown[] = ['interpolate', ['linear'], ['feature-state', 'v']];
  for (const stop of spec.stops) {
    stopsExpr.push(stop.value, stop.color);
  }
  return ['case', ['==', ['typeof', ['feature-state', 'v']], 'number'], stopsExpr, '#dfd9ce'] as unknown as maplibregl.ExpressionSpecification;
}

function buildStationColorExpr(layerId: MapLayerId): maplibregl.ExpressionSpecification | string {
  const spec = MAP_LAYERS.find((l) => l.id === layerId)!;
  if (spec.mapKind !== 'stations') {
    return '#596066';
  }
  const stopsExpr: unknown[] = ['interpolate', ['linear'], ['get', 'sv']];
  for (const stop of spec.stops) {
    stopsExpr.push(stop.value, stop.color);
  }
  return ['case', ['==', ['typeof', ['get', 'sv']], 'number'], stopsExpr, '#8b8f94'] as unknown as maplibregl.ExpressionSpecification;
}

function getMunRainLayerValue(
  mun: MunicipalitySummary,
  dyn: ComputedMunRain | undefined,
  layerId: MapLayerId
): number | null {
  if (layerId === 'secos') return mun.dry;
  if (!dyn) return null;
  if (layerId === 'reg_chuva') return dyn.st;
  if (layerId === 'tend_chuva') return dyn.tr;
  return null;
}

export function BrazilMap({
  municipalities,
  munRain,
  stations,
  stationMetrics,
  ufsGeoJson,
  topoJson,
  activeLayer,
  selectedMunId,
  selectedStationId,
  compareMunId,
  flyTarget,
  onSelectCity,
  onHoverTarget,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const loadedRef = useRef(false);
  const hoveredKeyRef = useRef<string | null>(null);

  const munById = useMemo(() => {
    const m = new Map<string, MunicipalitySummary>();
    for (const item of municipalities) m.set(item.id, item);
    return m;
  }, [municipalities]);

  const stnById = useMemo(() => {
    const m = new Map<string, ObservedStation>();
    for (const s of stations) m.set(s.id, s);
    return m;
  }, [stations]);

  const isStationLayer = MAP_LAYERS.find((l) => l.id === activeLayer)!.mapKind === 'stations';

  // Decode TopoJSON once; CHIRPS rainfall choropleth updates via fast feature-state
  const munsGeoJson = useMemo(() => {
    const topo = topoJson as unknown as Topology;
    const objKey = Object.keys(topo.objects)[0];
    const fc = feature(topo, topo.objects[objKey] as GeometryCollection) as GeoJSON.FeatureCollection;
    for (const f of fc.features) {
      const id = String((f.properties as { codarea?: string } | null)?.codarea ?? '');
      f.properties = { id };
    }
    return fc;
  }, [topoJson]);

  // Build filtered qualifying stations GeoJSON for current [startYear, endYear] window.
  // Draw hotter / more intense stations on top at national zoom so urban heat centers (e.g. Rio Saúde/Vila Militar)
  // are never concealed underneath adjacent mountain-forest or ocean-jetty microclimate stations.
  const stationsGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    const spec = MAP_LAYERS.find((l) => l.id === activeLayer)!;
    const features: GeoJSON.Feature[] = [];
    for (const s of stations) {
      const sm = stationMetrics.get(s.id);
      if (!sm) continue;
      if (spec.needsTrend && !sm.hasTrend) continue;

      let sv: number | null = null;
      let sortKey = 0;
      if (spec.stationColorMetric === 'h32') {
        sv = sm.h32;
        sortKey = sv;
      } else if (spec.stationColorMetric === 'sub') {
        const mRain = munRain.get(s.mid);
        sv = mRain ? Number((0.55 * sm.ts + 0.45 * mRain.st).toFixed(1)) : sm.ts;
        sortKey = -sv;
      } else if (spec.stationColorMetric === 'ts') {
        sv = sm.ts;
        sortKey = -sv;
      } else if (spec.stationColorMetric === 'ttr') {
        sv = sm.ttr;
        sortKey = sv ?? -999;
      }

      if (sv === null) continue;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        properties: { id: s.id, mid: s.mid, sv, sortKey },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [stations, stationMetrics, munRain, activeLayer]);

  const onSelectRef = useRef(onSelectCity);
  const onHoverRef = useRef(onHoverTarget);
  onSelectRef.current = onSelectCity;
  onHoverRef.current = onHoverTarget;

  const syncFeatureStates = useRef<() => void>(() => {});
  syncFeatureStates.current = () => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const spec = MAP_LAYERS.find((l) => l.id === activeLayer)!;
    if (spec.mapKind === 'choropleth') {
      for (const m of municipalities) {
        const val = getMunRainLayerValue(m, munRain.get(m.id), activeLayer);
        map.setFeatureState({ source: 'muns', id: m.id }, { v: val });
      }
    }
    map.setPaintProperty('muns-fill', 'fill-color', buildMunFillColor(activeLayer));
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {},
        layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#ece8df' } }],
      },
      center: [-54.3, -14.2],
      zoom: 3.3,
      minZoom: 2.5,
      maxZoom: 11,
      maxBounds: [
        [-130, -55],
        [0, 28],
      ],
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

    map.on('load', () => {
      loadedRef.current = true;
      map.fitBounds(BRAZIL_BOUNDS, { padding: getBrazilPadding(), duration: 0 });

      map.addSource('muns', { type: 'geojson', data: munsGeoJson, promoteId: 'id' });
      map.addSource('ufs', { type: 'geojson', data: ufsGeoJson });
      map.addSource('stations', { type: 'geojson', data: stationsGeoJson });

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
          'fill-color': buildMunFillColor(activeLayer),
          'fill-opacity': 0.96,
        },
      });

      map.addLayer({
        id: 'muns-line',
        type: 'line',
        source: 'muns',
        minzoom: 5.2,
        paint: {
          'line-color': 'rgba(24, 26, 27, 0.14)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 5.2, 0.25, 9, 0.75],
        },
      });

      map.addLayer({
        id: 'ufs-line',
        type: 'line',
        source: 'ufs',
        paint: {
          'line-color': 'rgba(28, 30, 32, 0.38)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 3.5, 0.85, 7, 1.45],
        },
      });

      map.addLayer({
        id: 'muns-hover',
        type: 'line',
        source: 'muns',
        filter: ['==', ['get', 'id'], ''],
        paint: { 'line-color': '#181a1b', 'line-width': 1.5 },
      });

      map.addLayer({
        id: 'muns-compare',
        type: 'line',
        source: 'muns',
        filter: ['==', ['get', 'id'], ''],
        paint: { 'line-color': '#256078', 'line-width': 2.2 },
      });

      map.addLayer({
        id: 'muns-selected',
        type: 'line',
        source: 'muns',
        filter: ['==', ['get', 'id'], ''],
        paint: { 'line-color': '#111315', 'line-width': 2.3 },
      });

      // Strictly observed Brazilian thermometers (zero spatial interpolation)
      map.addLayer({
        id: 'stations-circle',
        type: 'circle',
        source: 'stations',
        layout: {
          visibility: isStationLayer ? 'visible' : 'none',
          'circle-sort-key': ['get', 'sortKey'],
        },
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3.2, 4.3, 6, 6.2, 9, 8.6],
          'circle-color': buildStationColorExpr(activeLayer),
          'circle-stroke-color': '#f7f5f0',
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3.2, 1.15, 7, 1.65],
          'circle-opacity': 0.96,
        },
      });

      map.addLayer({
        id: 'station-selected',
        type: 'circle',
        source: 'stations',
        layout: {
          visibility: isStationLayer ? 'visible' : 'none',
        },
        filter: ['==', ['get', 'id'], ''],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3.2, 7.6, 7, 10.6],
          'circle-color': 'rgba(255, 255, 255, 0.18)',
          'circle-stroke-color': '#111315',
          'circle-stroke-width': 2.3,
        },
      });

      syncFeatureStates.current();

      map.on('click', (e) => {
        const stnVisible = map.getLayoutProperty('stations-circle', 'visibility') === 'visible';
        if (stnVisible) {
          const stnFeats = map.queryRenderedFeatures(e.point, { layers: ['stations-circle'] });
          if (stnFeats.length > 0 && stnFeats[0].properties?.id) {
            onSelectRef.current(String(stnFeats[0].properties.mid), String(stnFeats[0].properties.id));
            return;
          }
        }
        const munFeats = map.queryRenderedFeatures(e.point, { layers: ['muns-fill'] });
        const mid = munFeats[0]?.properties?.id ? String(munFeats[0].properties.id) : null;
        if (mid) onSelectRef.current(mid);
      });

      map.on('mousemove', (e) => {
        const stnVisible = map.getLayoutProperty('stations-circle', 'visibility') === 'visible';
        if (stnVisible) {
          const stnFeats = map.queryRenderedFeatures(e.point, { layers: ['stations-circle'] });
          if (stnFeats.length > 0 && stnFeats[0].properties?.id) {
            const sid = String(stnFeats[0].properties.id);
            const key = `s:${sid}`;
            map.getCanvas().style.cursor = 'pointer';
            if (key !== hoveredKeyRef.current) {
              hoveredKeyRef.current = key;
              map.setFilter('muns-hover', ['==', ['get', 'id'], '']);
              const stn = stnById.get(sid);
              onHoverRef.current(stn ? { stn } : null);
            }
            return;
          }
        }
        const munFeats = map.queryRenderedFeatures(e.point, { layers: ['muns-fill'] });
        const mid = munFeats[0]?.properties?.id ? String(munFeats[0].properties.id) : null;
        const key = mid ? `m:${mid}` : null;
        map.getCanvas().style.cursor = mid ? 'pointer' : '';
        if (key !== hoveredKeyRef.current) {
          hoveredKeyRef.current = key;
          map.setFilter('muns-hover', ['==', ['get', 'id'], mid ?? '']);
          const mun = mid ? munById.get(mid) : undefined;
          onHoverRef.current(mun ? { mun } : null);
        }
      });

      map.on('mouseleave', 'muns-fill', () => {
        hoveredKeyRef.current = null;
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
  }, [munsGeoJson, ufsGeoJson, munById, stnById]);

  useEffect(() => {
    syncFeatureStates.current();
  }, [activeLayer, munRain, municipalities]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const src = map.getSource('stations') as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(stationsGeoJson);
    const vis = isStationLayer ? 'visible' : 'none';
    map.setLayoutProperty('stations-circle', 'visibility', vis);
    map.setLayoutProperty('station-selected', 'visibility', vis);
    map.setPaintProperty('stations-circle', 'circle-color', buildStationColorExpr(activeLayer));
  }, [stationsGeoJson, isStationLayer, activeLayer]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.setFilter('muns-selected', ['==', ['get', 'id'], selectedMunId ?? '']);
    map.setFilter('muns-compare', ['==', ['get', 'id'], compareMunId ?? '']);
    map.setFilter('station-selected', ['==', ['get', 'id'], selectedStationId ?? '']);
  }, [selectedMunId, selectedStationId, compareMunId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current || !flyTarget) return;
    const isDesktop = window.innerWidth > 780;
    const openBetween = window.innerWidth > 1100;
    map.flyTo({
      center: [flyTarget.lon, flyTarget.lat],
      zoom: Math.max(map.getZoom(), flyTarget.zoom ?? 6.2),
      padding: openBetween
        ? { top: 24, bottom: 24, left: 370, right: 470 }
        : isDesktop
          ? { top: 24, bottom: 24, left: 20, right: 470 }
          : { top: 140, bottom: Math.round(window.innerHeight * 0.55), left: 12, right: 12 },
      duration: 700,
      essential: true,
    });
  }, [flyTarget]);

  const handleResetView = () => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    map.stop();
    map.fitBounds(BRAZIL_BOUNDS, { padding: getBrazilPadding(), duration: 550 });
  };

  return (
    <>
      <div ref={containerRef} className="map-canvas" />
      <button type="button" className="reset-view-btn" onClick={handleResetView} title="Enquadrar todo o Brasil">
        Brasil
      </button>
    </>
  );
}
