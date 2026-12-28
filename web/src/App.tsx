import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Globe, ListOrdered, Search, X } from 'lucide-react';
import type {
  MapLayerId,
  MunicipalityMonthly,
  MunicipalitySummary,
  ObservedStation,
  Topo3dMeta,
  ViewMode,
} from './types';
import type { ComputedStationMetrics, RainCube, Topo3dCubes } from './lib/windowStats';
import {
  haversineKm,
  recomputeMunicipalRainForWindow,
  recomputeStationsForWindow,
  recomputeTopo3dForWindow,
} from './lib/windowStats';
import {
  MAP_LAYERS,
  loadInitialData,
  loadMunMonthly,
  loadTopo3dData,
  sliceMunRain,
  sliceTopo3dAnnual,
} from './lib/data';
import { format1, formatInt, formatSigned1, formatSigned2, normalizeText } from './lib/stats';
import { BrazilMap } from './components/BrazilMap';
import { CityDrawer, type NearbyStationItem } from './components/CityDrawer';
import { YearSlider } from './components/YearSlider';

const AUTO_SELECT_RADIUS_KM = 10.5;
const NEARBY_LIST_RADIUS_KM = 30.0;

function readModeFromUrl(): ViewMode {
  if (typeof window === 'undefined') return 'obs';
  return new URLSearchParams(window.location.search).get('modo') === 'grade' ? 'grade' : 'obs';
}

function buildModeHref(target: ViewMode): string {
  if (typeof window === 'undefined') return target === 'grade' ? '?modo=grade' : './';
  const url = new URL(window.location.href);
  if (target === 'grade') url.searchParams.set('modo', 'grade');
  else url.searchParams.delete('modo');
  return `${url.pathname}${url.search}${url.hash}`;
}

export function App() {
  const [viewMode, setViewMode] = useState<ViewMode>(readModeFromUrl);
  const [satelliteView, setSatelliteView] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [municipalities, setMunicipalities] = useState<MunicipalitySummary[]>([]);
  const [stations, setStations] = useState<ObservedStation[]>([]);
  const [rainCube, setRainCube] = useState<RainCube | null>(null);
  const [topo3dCubes, setTopo3dCubes] = useState<Topo3dCubes | null>(null);
  const [topo3dMeta, setTopo3dMeta] = useState<Topo3dMeta | null>(null);
  const [loadingGrade, setLoadingGrade] = useState(false);
  const [ufsGeoJson, setUfsGeoJson] = useState<GeoJSON.FeatureCollection | null>(null);
  const [topoJson, setTopoJson] = useState<Record<string, unknown> | null>(null);

  const [startYear, setStartYear] = useState(2008);
  const [endYear, setEndYear] = useState(2025);
  const [activeLayer, setActiveLayer] = useState<MapLayerId>('calor32');
  const [showShortlist, setShowShortlist] = useState(false);

  const [selectedMunId, setSelectedMunId] = useState<string | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [hoverTarget, setHoverTarget] = useState<{ mun?: MunicipalitySummary; stn?: ObservedStation } | null>(null);
  const [flyTarget, setFlyTarget] = useState<{ lon: number; lat: number; zoom?: number; seq: number } | null>(null);

  const [monthly, setMonthly] = useState<MunicipalityMonthly | null>(null);
  const [compareMunId, setCompareMunId] = useState<string | null>(null);
  const [compareStationId, setCompareStationId] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPop = () => setViewMode(readModeFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    let alive = true;
    loadInitialData()
      .then((res) => {
        if (!alive) return;
        setMunicipalities(res.municipalities);
        setStations(res.stations);
        setRainCube(res.rainCube);
        setUfsGeoJson(res.ufsGeoJson);
        setTopoJson(res.topoJson);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setLoadErr(err instanceof Error ? err.message : 'Erro ao carregar dados do Brasil');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Lazy-load 3D elevation-aware interpolated cubes ONLY when ?modo=grade is active
  useEffect(() => {
    if (viewMode !== 'grade' || topo3dCubes || municipalities.length === 0) return;
    let alive = true;
    setLoadingGrade(true);
    loadTopo3dData(municipalities.length)
      .then(({ cubes, meta }) => {
        if (!alive) return;
        setTopo3dCubes(cubes);
        setTopo3dMeta(meta);
        setLoadingGrade(false);
      })
      .catch(() => {
        if (alive) setLoadingGrade(false);
      });
    return () => {
      alive = false;
    };
  }, [viewMode, topo3dCubes, municipalities.length]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const switchMode = useCallback((next: ViewMode) => {
    const href = buildModeHref(next);
    window.history.pushState({}, '', href);
    setViewMode(next);
    if (next === 'grade') {
      // In grade mode, keep city drawer showing grade unless user explicitly clicks a station pill
      setSelectedStationId(null);
    }
  }, []);

  const { munById, munIdxById } = useMemo(() => {
    const m = new Map<string, MunicipalitySummary>();
    const idx = new Map<string, number>();
    municipalities.forEach((item, i) => {
      m.set(item.id, item);
      idx.set(item.id, i);
    });
    return { munById: m, munIdxById: idx };
  }, [municipalities]);

  const stnById = useMemo(() => {
    const m = new Map<string, ObservedStation>();
    for (const s of stations) m.set(s.id, s);
    return m;
  }, [stations]);

  const munRain = useMemo(() => {
    if (!rainCube || municipalities.length === 0) return new Map();
    if (startYear === 1981 && endYear === 2025) {
      const m = new Map();
      for (const r of municipalities) {
        m.set(r.id, { pa: r.pa, cv: r.cv, tr: r.tr, st: r.st });
      }
      return m;
    }
    return recomputeMunicipalRainForWindow(municipalities, rainCube, startYear, endYear);
  }, [municipalities, rainCube, startYear, endYear]);

  const topo3dMetrics = useMemo(() => {
    if (viewMode !== 'grade' || !topo3dCubes || municipalities.length === 0) return null;
    return recomputeTopo3dForWindow(municipalities, munRain, topo3dCubes, startYear, endYear);
  }, [viewMode, topo3dCubes, municipalities, munRain, startYear, endYear]);

  const stationMetrics = useMemo(
    () => recomputeStationsForWindow(stations, startYear, endYear),
    [stations, startYear, endYear]
  );

  const trendStationCount = useMemo(() => {
    let c = 0;
    for (const sm of stationMetrics.values()) if (sm.hasTrend) c++;
    return c;
  }, [stationMetrics]);

  const span = endYear - startYear + 1;
  useEffect(() => {
    const spec = MAP_LAYERS.find((l) => l.id === activeLayer);
    if (span < 10 && spec?.needsTrend) {
      setActiveLayer('calor32');
    }
  }, [span, activeLayer]);

  const currentLayerSpec = MAP_LAYERS.find((l) => l.id === activeLayer)!;
  const stationLayers = MAP_LAYERS.filter((l) => l.group === 'estacoes');
  const rainLayers = MAP_LAYERS.filter((l) => l.group === 'chuva');

  const findBestLocalStation = useCallback(
    (m: MunicipalitySummary): { station: ObservedStation; dk: number; dyn: ComputedStationMetrics } | null => {
      let best: { station: ObservedStation; dk: number; dyn: ComputedStationMetrics; score: number } | null = null;
      for (const s of stations) {
        const dyn = stationMetrics.get(s.id);
        if (!dyn) continue;
        const dk = haversineKm(m.lat, m.lon, s.lat, s.lon);
        if (dk > AUTO_SELECT_RADIUS_KM) continue;
        const sameUf = s.uf === m.uf ? 0 : 100;
        const score = sameUf + Math.round(dk / 3) * 10 + dk * 0.2 - dyn.ny * 0.05;
        if (!best || score < best.score) {
          best = { station: s, dk, dyn, score };
        }
      }
      return best ? { station: best.station, dk: best.dk, dyn: best.dyn } : null;
    },
    [stations, stationMetrics]
  );

  const searchable = useMemo(
    () =>
      municipalities.map((m) => ({
        item: m,
        key: normalizeText(`${m.n} ${m.uf}`),
        nameKey: normalizeText(m.n),
      })),
    [municipalities]
  );

  const searchResults = useMemo(() => {
    const q = normalizeText(query);
    if (q.length < 2) return [];
    const starts: MunicipalitySummary[] = [];
    const contains: MunicipalitySummary[] = [];
    for (const row of searchable) {
      if (row.nameKey.startsWith(q)) starts.push(row.item);
      else if (row.key.includes(q)) contains.push(row.item);
      if (starts.length >= 8 && starts.length + contains.length >= 12) break;
    }
    return [...starts, ...contains].slice(0, 8);
  }, [query, searchable]);

  const rankingUsesStations = viewMode === 'obs' && currentLayerSpec.mapKind === 'stations';

  const rankedList = useMemo(() => {
    if (rankingUsesStations) {
      const items = stations
        .map((s) => {
          const sm = stationMetrics.get(s.id);
          if (!sm) return null;
          const r = munRain.get(s.mid);
          const sub = r ? Number((0.55 * sm.ts + 0.45 * r.st).toFixed(1)) : sm.ts;
          return { s, sm, sub };
        })
        .filter((x): x is { s: ObservedStation; sm: ComputedStationMetrics; sub: number } => x !== null);

      if (activeLayer === 'calor32') {
        items.sort((a, b) => a.sm.h32 - b.sm.h32 || b.sm.ts - a.sm.ts);
        return items.slice(0, 15).map((x) => ({
          id: x.s.id,
          munId: x.s.mid,
          stnId: x.s.id,
          name: x.s.nm,
          uf: x.s.uf,
          stat: `${format1(x.sm.h32)} d · ${format1(x.sm.tm)}°`,
        }));
      }
      if (activeLayer === 'aquecimento') {
        return items
          .filter((x) => x.sm.hasTrend && x.sm.ttr !== null)
          .sort((a, b) => (a.sm.ttr ?? 99) - (b.sm.ttr ?? 99))
          .slice(0, 15)
          .map((x) => ({
            id: x.s.id,
            munId: x.s.mid,
            stnId: x.s.id,
            name: x.s.nm,
            uf: x.s.uf,
            stat: `${formatSigned2(x.sm.ttr!)}°/déc. · ${format1(x.sm.tm)}°`,
          }));
      }
      if (activeLayer === 'combinado') {
        items.sort((a, b) => b.sub - a.sub);
        return items.slice(0, 15).map((x) => ({
          id: x.s.id,
          munId: x.s.mid,
          stnId: x.s.id,
          name: x.s.nm,
          uf: x.s.uf,
          stat: `${formatInt(x.sub)} · ${format1(x.sm.tm)}°`,
        }));
      }
      items.sort((a, b) => b.sm.ts - a.sm.ts);
      return items.slice(0, 15).map((x) => ({
        id: x.s.id,
        munId: x.s.mid,
        stnId: x.s.id,
        name: x.s.nm,
        uf: x.s.uf,
        stat: `${formatInt(x.sm.ts)} · ${format1(x.sm.tm)}°`,
      }));
    }

    const rows = municipalities
      .map((m) => ({ m, r: munRain.get(m.id), t: topo3dMetrics?.get(m.id) }))
      .filter((x) => !!x.r);

    if (activeLayer === 'reg_chuva') rows.sort((a, b) => b.r.st - a.r.st);
    else if (activeLayer === 'tend_chuva') rows.sort((a, b) => Math.abs(a.r.tr ?? 99) - Math.abs(b.r.tr ?? 99));
    else if (activeLayer === 'secos') rows.sort((a, b) => a.m.dry - b.m.dry || b.r.st - a.r.st);
    else if (activeLayer === 'calor32') rows.sort((a, b) => (a.t?.h32 ?? 999) - (b.t?.h32 ?? 999) || (b.t?.ts ?? 0) - (a.t?.ts ?? 0));
    else if (activeLayer === 'aquecimento') rows.sort((a, b) => (a.t?.ttr ?? 99) - (b.t?.ttr ?? 99));
    else if (activeLayer === 'reg_termica') rows.sort((a, b) => (b.t?.ts ?? -1) - (a.t?.ts ?? -1));
    else rows.sort((a, b) => (b.t?.sub ?? -1) - (a.t?.sub ?? -1));

    return rows.slice(0, 15).map(({ m, r, t }) => ({
      id: m.id,
      munId: m.id,
      stnId: null as string | null,
      name: m.n,
      uf: m.uf,
      stat:
        activeLayer === 'reg_chuva'
          ? `${formatInt(r.st)} · ${formatInt(r.pa)} mm`
          : activeLayer === 'tend_chuva' && r.tr !== null
            ? `${formatSigned1(r.tr)}%/déc.`
            : activeLayer === 'secos'
              ? `${m.dry} ${m.dry === 1 ? 'mês' : 'meses'} · ${formatInt(r.pa)} mm`
              : activeLayer === 'calor32' && t
                ? `${format1(t.h32)} d · ${format1(t.tm)}°`
                : activeLayer === 'aquecimento' && t?.ttr != null
                  ? `${formatSigned2(t.ttr)}°/déc.`
                  : activeLayer === 'reg_termica' && t
                    ? `${formatInt(t.ts)} · ${format1(t.tm)}°`
                    : t
                      ? `${formatInt(t.sub)} · ${format1(t.tm)}°`
                      : `${formatInt(r.pa)} mm`,
    }));
  }, [rankingUsesStations, stations, stationMetrics, municipalities, munRain, topo3dMetrics, activeLayer]);

  const selectedMun = selectedMunId ? munById.get(selectedMunId) ?? null : null;
  const selectedDynRain = selectedMun ? munRain.get(selectedMun.id) ?? null : null;
  const selectedTopo3d = selectedMun && topo3dMetrics ? topo3dMetrics.get(selectedMun.id) ?? null : null;
  const selectedRainAnnual = useMemo(() => {
    if (!selectedMun || !rainCube) return null;
    const idx = munIdxById.get(selectedMun.id);
    return idx !== undefined ? sliceMunRain(rainCube, idx) : null;
  }, [selectedMun, rainCube, munIdxById]);

  const selectedTopo3dAnnual = useMemo(() => {
    if (!selectedMun || !topo3dCubes) return null;
    const idx = munIdxById.get(selectedMun.id);
    return idx !== undefined ? sliceTopo3dAnnual(topo3dCubes, idx) : null;
  }, [selectedMun, topo3dCubes, munIdxById]);

  const { nearbyStations, nearestFallbackStation } = useMemo(() => {
    if (!selectedMun) {
      return { nearbyStations: [] as NearbyStationItem[], nearestFallbackStation: null as NearbyStationItem | null };
    }
    const items: NearbyStationItem[] = [];
    let bestFallback: NearbyStationItem | null = null;

    for (const s of stations) {
      const dk = Math.round(haversineKm(selectedMun.lat, selectedMun.lon, s.lat, s.lon) * 10) / 10;
      const dyn = stationMetrics.get(s.id) ?? null;
      if (dk <= NEARBY_LIST_RADIUS_KM || s.id === selectedStationId) {
        items.push({ station: s, dk, dyn });
      }
      if (dyn && dk <= 120 && (!bestFallback || dk < bestFallback.dk)) {
        bestFallback = { station: s, dk, dyn };
      }
    }

    items.sort((a, b) => {
      const qa = a.dyn ? 0 : 1;
      const qb = b.dyn ? 0 : 1;
      if (qa !== qb) return qa - qb;
      const ua = a.station.uf === selectedMun.uf ? 0 : 1;
      const ub = b.station.uf === selectedMun.uf ? 0 : 1;
      if (ua !== ub) return ua - ub;
      return a.dk - b.dk;
    });

    return { nearbyStations: items.slice(0, 7), nearestFallbackStation: bestFallback };
  }, [selectedMun, selectedStationId, stations, stationMetrics]);

  useEffect(() => {
    if (!selectedMun) {
      setMonthly(null);
      return;
    }
    let cancelled = false;
    loadMunMonthly(selectedMun.uf, selectedMun.id).then((res) => {
      if (!cancelled) setMonthly(res);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedMun]);

  const selectCity = useCallback(
    (munId: string, stationId?: string | null, shouldFly = false) => {
      const m = munById.get(munId);
      if (!m) return;
      let resolvedStationId: string | null;
      if (stationId === undefined) {
        if (viewMode === 'grade') {
          resolvedStationId = null; // Show the 3D interpolated grade directly (nearby stations stay 1 click away)
        } else {
          const best = findBestLocalStation(m);
          resolvedStationId = best ? best.station.id : null;
        }
      } else {
        resolvedStationId = stationId;
      }
      setSelectedMunId(munId);
      setSelectedStationId(resolvedStationId);
      setQuery('');
      setSearchFocused(false);
      if (shouldFly) {
        const stn = resolvedStationId ? stnById.get(resolvedStationId) : undefined;
        setFlyTarget((prev) => ({
          lon: stn ? stn.lon : m.lon,
          lat: stn ? stn.lat : m.lat,
          zoom: 6.4,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    },
    [munById, stnById, viewMode, findBestLocalStation]
  );

  const compareMun = compareMunId ? munById.get(compareMunId) ?? null : null;
  const compareRain = compareMun ? munRain.get(compareMun.id) ?? null : null;
  const compareStation = compareStationId ? stationMetrics.get(compareStationId) ?? null : null;
  const compareTopo3d = compareMun && topo3dMetrics ? topo3dMetrics.get(compareMun.id) ?? null : null;

  const renderHover = () => {
    if (hoverTarget?.stn) {
      const s = hoverTarget.stn;
      const sm = stationMetrics.get(s.id);
      const altTxt = s.alt != null ? ` · ${formatInt(s.alt)} m` : '';
      return (
        <>
          <strong>
            Est. {s.nm} ({s.id}
            {altTxt})
          </strong>
          <span>
            {sm
              ? `${format1(sm.h32)} d ≥ 32 °C · ${format1(sm.tm)} °C · Reg. térm. ${formatInt(sm.ts)}${sm.ttr !== null ? ` · ${formatSigned2(sm.ttr)}°/déc.` : ''} (${sm.ny}a)`
              : 'Fora da janela selecionada'}
          </span>
        </>
      );
    }
    if (hoverTarget?.mun) {
      const m = hoverTarget.mun;
      const r = munRain.get(m.id);
      const t = topo3dMetrics?.get(m.id);
      if (!r) return null;
      if (viewMode === 'obs' && currentLayerSpec.mapKind === 'stations') {
        const local = findBestLocalStation(m);
        return (
          <>
            <strong>
              {m.n} ({m.uf})
            </strong>
            <span>
              {local
                ? `Est. ${local.station.id}: ${format1(local.dyn.h32)} d ≥ 32 °C · ${format1(local.dyn.tm)} °C (${format1(local.dk)} km)`
                : `Chuva CHIRPS ${formatInt(r.pa)} mm/ano · sem termômetro a ≤ 10,5 km`}
            </span>
          </>
        );
      }
      const metric =
        activeLayer === 'reg_chuva'
          ? `Reg. chuva ${formatInt(r.st)}/100 · CV ${format1(r.cv)}% · ${formatInt(r.pa)} mm`
          : activeLayer === 'tend_chuva'
            ? `${r.tr !== null ? formatSigned1(r.tr) : '—'}%/déc. · ${formatInt(r.pa)} mm/ano`
            : activeLayer === 'secos'
              ? `${m.dry} ${m.dry === 1 ? 'mês seco' : 'meses secos'} · ${formatInt(r.pa)} mm/ano`
              : t
                ? activeLayer === 'calor32'
                  ? `${format1(t.h32)} d/ano ≥ 32 °C · ${format1(t.tm)} °C (${formatInt(t.elevM)} m)`
                  : activeLayer === 'aquecimento'
                    ? `${t.ttr !== null ? formatSigned2(t.ttr) : '—'} °C/déc. · ${format1(t.tm)} °C`
                    : activeLayer === 'reg_termica'
                      ? `Reg. térmica ${formatInt(t.ts)}/100 · ${format1(t.h32)} d ≥ 32 °C · ${format1(t.tm)} °C`
                      : `Sutil ${formatInt(t.sub)}/100 · Térm. ${formatInt(t.ts)} · Chuva ${formatInt(r.st)}`
                : 'Carregando Grade 3D…';
      return (
        <>
          <strong>
            {m.n} ({m.uf})
          </strong>
          <span>{metric}</span>
        </>
      );
    }
    return (
      <span className="muted">
        {viewMode === 'grade' && currentLayerSpec.gradeSourceNote
          ? currentLayerSpec.gradeSourceNote
          : currentLayerSpec.sourceNote}
      </span>
    );
  };

  if (loading) {
    return (
      <div className="boot-screen">
        <h1>ClimasBR</h1>
        <p>Carregando 835 estações termométricas reais e precipitação CHIRPS v3.0…</p>
      </div>
    );
  }

  if (loadErr || !ufsGeoJson || !topoJson) {
    return (
      <div className="boot-screen">
        <h1>ClimasBR</h1>
        <p>Erro ao inicializar os dados: {loadErr ?? 'arquivos ausentes'}</p>
      </div>
    );
  }

  const alternateMode: ViewMode = viewMode === 'obs' ? 'grade' : 'obs';
  const alternateHref = buildModeHref(alternateMode);

  return (
    <div className="app-shell">
      <BrazilMap
        viewMode={viewMode}
        satelliteView={satelliteView}
        municipalities={municipalities}
        munRain={munRain}
        topo3dMetrics={topo3dMetrics}
        stations={stations}
        stationMetrics={stationMetrics}
        ufsGeoJson={ufsGeoJson}
        topoJson={topoJson}
        activeLayer={activeLayer}
        selectedMunId={selectedMunId}
        selectedStationId={selectedStationId}
        compareMunId={compareMunId}
        flyTarget={flyTarget}
        onSelectCity={(mid, sid) => selectCity(mid, sid, false)}
        onHoverTarget={setHoverTarget}
      />

      <header className="top-bar">
        <div className="brand-card">
          <div className="brand-row">
            <h1>ClimasBR</h1>
            <div className="brand-right">
              <button
                type="button"
                className={`mini-toggle ${satelliteView ? 'active' : ''}`}
                onClick={() => setSatelliteView((v) => !v)}
                title="Alternar vista de satélite (botão direito ou Ctrl+arrastar gira e inclina em 3D)"
              >
                <Globe size={12} />
                <span>Satélite</span>
              </button>
              <button
                type="button"
                className={`mini-toggle ${showShortlist ? 'active' : ''}`}
                onClick={() => setShowShortlist((v) => !v)}
                title="Abrir ranking do período selecionado"
              >
                <ListOrdered size={12} />
                <span>Top 15</span>
              </button>
            </div>
          </div>

          <div className="mode-strip">
            <span className="mode-label">
              {viewMode === 'obs'
                ? 'Termômetros reais (sem interpolação)'
                : loadingGrade
                  ? 'Carregando grade 3D…'
                  : 'Grade 3D interpolada (5.570 sedes)'}
            </span>
            <a
              href={alternateHref}
              className="mode-link"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                switchMode(alternateMode);
              }}
            >
              {viewMode === 'obs' ? 'Versão grade 3D →' : '← Estações reais'}
            </a>
          </div>

          <div className="search-wrap" ref={searchWrapRef}>
            <Search size={15} className="search-icon" aria-hidden="true" />
            <input
              type="text"
              className="search-input"
              placeholder="Buscar município (ex: Rio, Curitiba)…"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchFocused(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchResults.length > 0) {
                  selectCity(searchResults[0].id, undefined, true);
                } else if (e.key === 'Escape') {
                  setSearchFocused(false);
                }
              }}
              aria-label="Buscar município brasileiro"
            />
            {query && (
              <button type="button" className="search-clear" aria-label="Limpar busca" onClick={() => setQuery('')}>
                <X size={14} />
              </button>
            )}

            {searchFocused && query.trim().length >= 2 && (
              <div className="search-dropdown" role="listbox">
                {searchResults.length > 0 ? (
                  searchResults.map((m) => {
                    const t = topo3dMetrics?.get(m.id);
                    const local = viewMode === 'obs' ? findBestLocalStation(m) : null;
                    const r = munRain.get(m.id);
                    return (
                      <button
                        type="button"
                        key={m.id}
                        className="search-item"
                        onClick={() => selectCity(m.id, undefined, true)}
                      >
                        <span className="search-name">
                          {m.n} <span className="search-uf">{m.uf}</span>
                        </span>
                        <span className="search-meta">
                          {t
                            ? `${formatInt(t.h32)}d · ${format1(t.tm)} °C`
                            : local
                              ? `${formatInt(local.dyn.h32)}d · ${format1(local.dyn.tm)} °C`
                              : r
                                ? `${formatInt(r.pa)} mm`
                                : `${formatInt(m.pa)} mm`}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className="search-empty">Nenhum município encontrado para “{query.trim()}”.</div>
                )}
              </div>
            )}
          </div>

          <YearSlider
            startYear={startYear}
            endYear={endYear}
            qualifyingStations={stationMetrics.size}
            trendStations={trendStationCount}
            onChange={(y0, y1) => {
              setStartYear(y0);
              setEndYear(y1);
            }}
          />

          <nav className="layer-groups" aria-label="Camada de visualização no mapa">
            <div className="layer-row">
              {stationLayers.map((layer) => {
                const disabled = Boolean(layer.needsTrend && span < 10);
                return (
                  <button
                    key={layer.id}
                    type="button"
                    disabled={disabled}
                    title={disabled ? 'Selecione ao menos 10 anos no slider para calcular tendências' : undefined}
                    className={`layer-btn layer-btn-compact ${activeLayer === layer.id ? 'active' : ''}`}
                    onClick={() => setActiveLayer(layer.id)}
                  >
                    {layer.shortLabel}
                  </button>
                );
              })}
            </div>
            <div className="layer-row">
              {rainLayers.map((layer) => {
                const disabled = Boolean(layer.needsTrend && span < 10);
                return (
                  <button
                    key={layer.id}
                    type="button"
                    disabled={disabled}
                    title={disabled ? 'Selecione ao menos 10 anos no slider para calcular tendências' : undefined}
                    className={`layer-btn layer-btn-secondary ${activeLayer === layer.id ? 'active' : ''}`}
                    onClick={() => setActiveLayer(layer.id)}
                  >
                    {layer.shortLabel}
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      </header>

      {showShortlist && rankedList.length > 0 && (
        <aside className="shortlist-panel" aria-label="Ranking do período selecionado">
          <div className="shortlist-head">
            <div>
              <h2>
                {rankingUsesStations ? 'Top 15 estações reais' : 'Top 15 municípios'} ({startYear}–{endYear})
              </h2>
              <p>Ordenado por: {currentLayerSpec.shortLabel}</p>
            </div>
            <button
              type="button"
              className="search-clear static-clear"
              aria-label="Fechar ranking"
              onClick={() => setShowShortlist(false)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="shortlist-list">
            {rankedList.map((row, idx) => (
              <button
                type="button"
                key={row.id}
                className={`shortlist-row ${selectedMunId === row.munId ? 'active' : ''}`}
                onClick={() => selectCity(row.munId, row.stnId ?? undefined, true)}
              >
                <span className="sl-rank">{idx + 1}</span>
                <span className="sl-city">
                  <strong>{row.name}</strong> <em>{row.uf}</em>
                </span>
                <span className="sl-stats">{row.stat}</span>
              </button>
            ))}
          </div>
        </aside>
      )}

      <footer className="legend-card" aria-live="polite">
        <div className="legend-top">
          <span className="legend-title">{currentLayerSpec.label}</span>
          <span className="legend-unit">{currentLayerSpec.unit}</span>
        </div>

        <div
          className="legend-bar"
          style={{
            background: `linear-gradient(to right, ${currentLayerSpec.stops.map((s) => s.color).join(', ')})`,
          }}
        />
        <div className="legend-ticks">
          {currentLayerSpec.stops.map((s) => (
            <span key={s.label}>{s.label}</span>
          ))}
        </div>

        <p className="legend-desc">
          {viewMode === 'grade' && currentLayerSpec.gradeDescription
            ? currentLayerSpec.gradeDescription
            : currentLayerSpec.description}
        </p>

        <div className="hover-strip">{renderHover()}</div>
      </footer>

      {selectedMun && selectedDynRain && selectedRainAnnual && (
        <CityDrawer
          viewMode={viewMode}
          mun={selectedMun}
          dynRain={selectedDynRain}
          topo3d={selectedTopo3d}
          topo3dAnnual={selectedTopo3dAnnual}
          topo3dMeta={topo3dMeta}
          monthly={monthly}
          rainAnnual={selectedRainAnnual}
          nearbyStations={nearbyStations}
          nearestFallbackStation={nearestFallbackStation}
          activeStationId={selectedStationId}
          onSelectSource={(sid) => setSelectedStationId(sid)}
          startYear={startYear}
          endYear={endYear}
          compareMun={compareMun}
          compareRain={compareRain}
          compareStation={compareStation}
          compareTopo3d={compareTopo3d}
          onPinCompare={() => {
            setCompareMunId(selectedMun.id);
            setCompareStationId(selectedStationId);
          }}
          onClearCompare={() => {
            setCompareMunId(null);
            setCompareStationId(null);
          }}
          onClose={() => {
            setSelectedMunId(null);
            setSelectedStationId(null);
          }}
        />
      )}
    </div>
  );
}
