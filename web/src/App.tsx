import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ListOrdered, MapPin, Search, X } from 'lucide-react';
import type {
  MapLayerId,
  MunicipalityMonthly,
  MunicipalitySummary,
  ObservedStation,
  ValidationSummary,
} from './types';
import type { AnnualCubes, ComputedStationMetrics } from './lib/windowStats';
import { recomputeMunicipalitiesForWindow, recomputeStationsForWindow } from './lib/windowStats';
import { MAP_LAYERS, loadInitialData, loadMunMonthly, sliceMunAnnual } from './lib/data';
import { format1, formatInt, formatSigned1, formatSigned2, normalizeText } from './lib/stats';
import { BrazilMap } from './components/BrazilMap';
import { CityDrawer } from './components/CityDrawer';
import { YearSlider } from './components/YearSlider';

export function App() {
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [municipalities, setMunicipalities] = useState<MunicipalitySummary[]>([]);
  const [validation, setValidation] = useState<ValidationSummary | null>(null);
  const [stations, setStations] = useState<ObservedStation[]>([]);
  const [cubes, setCubes] = useState<AnnualCubes | null>(null);
  const [ufsGeoJson, setUfsGeoJson] = useState<GeoJSON.FeatureCollection | null>(null);
  const [topoJson, setTopoJson] = useState<Record<string, unknown> | null>(null);

  const [startYear, setStartYear] = useState(1981);
  const [endYear, setEndYear] = useState(2025);
  const [activeLayer, setActiveLayer] = useState<MapLayerId>('combinado');
  const [showStationsOverlay, setShowStationsOverlay] = useState(true);
  const [showShortlist, setShowShortlist] = useState(false);

  const [selectedMunId, setSelectedMunId] = useState<string | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [hoverTarget, setHoverTarget] = useState<{ mun?: MunicipalitySummary; stn?: ObservedStation } | null>(null);
  const [flyTarget, setFlyTarget] = useState<{ lon: number; lat: number; zoom?: number; seq: number } | null>(null);

  const [monthly, setMonthly] = useState<MunicipalityMonthly | null>(null);
  const [compareMunId, setCompareMunId] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    loadInitialData()
      .then((res) => {
        if (!alive) return;
        setMunicipalities(res.municipalities);
        setValidation(res.validation);
        setStations(res.stations);
        setCubes(res.cubes);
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

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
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

  // Dynamically recompute ALL 5,570 municipalities + ALL qualifying observed stations for [startYear, endYear]
  const munMetrics = useMemo(() => {
    if (!cubes || municipalities.length === 0) return new Map();
    if (startYear === 1981 && endYear === 2025) {
      const m = new Map();
      for (const r of municipalities) {
        m.set(r.id, {
          pa: r.pa,
          cv: r.cv,
          tr: r.tr,
          st: r.st,
          tm: r.tm,
          h32: r.h32,
          h32First: r.h32e,
          h32Last: r.h32r,
          ttr: r.ttr,
          rx1: r.rx1,
          ts: r.ts,
          sub: r.sub,
        });
      }
      return m;
    }
    return recomputeMunicipalitiesForWindow(municipalities, cubes, startYear, endYear);
  }, [municipalities, cubes, startYear, endYear]);

  const stationMetrics = useMemo(
    () => recomputeStationsForWindow(stations, startYear, endYear),
    [stations, startYear, endYear]
  );

  const trendStationCount = useMemo(() => {
    let c = 0;
    for (const sm of stationMetrics.values()) if (sm.hasTrend) c++;
    return c;
  }, [stationMetrics]);

  // If user shrinks slider below 10 years while on a trend-only layer, switch cleanly to >=32 C
  const span = endYear - startYear + 1;
  useEffect(() => {
    const spec = MAP_LAYERS.find((l) => l.id === activeLayer);
    if (span < 10 && spec?.needsTrend) {
      setActiveLayer('calor32');
    }
  }, [span, activeLayer]);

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

  const currentLayerSpec = MAP_LAYERS.find((l) => l.id === activeLayer)!;
  const rankingUsesStations = showStationsOverlay && Boolean(currentLayerSpec.stationColorMetric);

  // Top 15 ranking (reacts live to both [startYear, endYear] AND activeLayer AND Estações toggle)
  const rankedList = useMemo(() => {
    if (rankingUsesStations) {
      const items = stations
        .map((s) => {
          const sm = stationMetrics.get(s.id);
          if (!sm) return null;
          const mDyn = munMetrics.get(s.mid);
          const sub = sm.ts !== null && mDyn ? Number((0.55 * sm.ts + 0.45 * mDyn.st).toFixed(1)) : null;
          return { s, sm, sub };
        })
        .filter((x): x is { s: ObservedStation; sm: ComputedStationMetrics; sub: number | null } => x !== null);

      if (activeLayer === 'calor32') {
        items.sort((a, b) => a.sm.h32 - b.sm.h32);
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
        return items
          .filter((x) => x.sub !== null)
          .sort((a, b) => (b.sub ?? -1) - (a.sub ?? -1))
          .slice(0, 15)
          .map((x) => ({
            id: x.s.id,
            munId: x.s.mid,
            stnId: x.s.id,
            name: x.s.nm,
            uf: x.s.uf,
            stat: `${formatInt(x.sub!)} · ${format1(x.sm.tm)}°`,
          }));
      }
      return items
        .filter((x) => x.sm.ts !== null)
        .sort((a, b) => (b.sm.ts ?? -1) - (a.sm.ts ?? -1))
        .slice(0, 15)
        .map((x) => ({
          id: x.s.id,
          munId: x.s.mid,
          stnId: x.s.id,
          name: x.s.nm,
          uf: x.s.uf,
          stat: `${formatInt(x.sm.ts!)} · ${format1(x.sm.tm)}°`,
        }));
    }

    const rows = municipalities
      .map((m) => ({ m, d: munMetrics.get(m.id) }))
      .filter((x) => !!x.d);

    if (activeLayer === 'reg_termica') rows.sort((a, b) => b.d.ts - a.d.ts);
    else if (activeLayer === 'reg_chuva') rows.sort((a, b) => b.d.st - a.d.st);
    else if (activeLayer === 'calor32') rows.sort((a, b) => a.d.h32 - b.d.h32);
    else if (activeLayer === 'aquecimento') rows.sort((a, b) => (a.d.ttr ?? 99) - (b.d.ttr ?? 99));
    else if (activeLayer === 'tend_chuva') rows.sort((a, b) => Math.abs(a.d.tr ?? 99) - Math.abs(b.d.tr ?? 99));
    else if (activeLayer === 'secos') rows.sort((a, b) => a.m.dry - b.m.dry || b.d.st - a.d.st);
    else rows.sort((a, b) => b.d.sub - a.d.sub);

    return rows.slice(0, 15).map(({ m, d }) => ({
      id: m.id,
      munId: m.id,
      stnId: null as string | null,
      name: m.n,
      uf: m.uf,
      stat:
        activeLayer === 'calor32'
          ? `${format1(d.h32)} d · ${format1(d.tm)}°`
          : activeLayer === 'aquecimento' && d.ttr !== null
            ? `${formatSigned2(d.ttr)}°/déc.`
            : activeLayer === 'reg_chuva'
              ? `${formatInt(d.st)} · ${formatInt(d.pa)} mm`
              : activeLayer === 'tend_chuva' && d.tr !== null
                ? `${formatSigned1(d.tr)}%/déc.`
                : activeLayer === 'secos'
                  ? `${m.dry} ${m.dry === 1 ? 'mês' : 'meses'} · ${formatInt(d.pa)} mm`
                  : `${formatInt(d.sub)} · ${format1(d.tm)}°`,
    }));
  }, [rankingUsesStations, stations, stationMetrics, municipalities, munMetrics, activeLayer]);

  const selectedMun = selectedMunId ? munById.get(selectedMunId) ?? null : null;
  const selectedDynMun = selectedMun ? munMetrics.get(selectedMun.id) ?? null : null;
  const selectedAnnual = useMemo(() => {
    if (!selectedMun || !cubes) return null;
    const idx = munIdxById.get(selectedMun.id);
    return idx !== undefined ? sliceMunAnnual(cubes, idx) : null;
  }, [selectedMun, cubes, munIdxById]);

  const nearbyStations = useMemo(() => {
    if (!selectedMun) return [];
    const items: { station: ObservedStation; dk: number; dyn: ComputedStationMetrics | null }[] = [];
    for (const ref of selectedMun.stns) {
      const station = stnById.get(ref.id);
      if (station) {
        items.push({ station, dk: ref.dk, dyn: stationMetrics.get(station.id) ?? null });
      }
    }

    if (selectedStationId && !items.some((x) => x.station.id === selectedStationId)) {
      const s = stnById.get(selectedStationId);
      if (s) {
        const dk =
          Math.round(
            Math.hypot(
              (s.lat - selectedMun.lat) * 111,
              (s.lon - selectedMun.lon) * 111 * Math.cos((selectedMun.lat * Math.PI) / 180)
            ) * 10
          ) / 10;
        items.unshift({ station: s, dk, dyn: stationMetrics.get(s.id) ?? null });
      }
    }
    return items;
  }, [selectedMun, selectedStationId, stnById, stationMetrics]);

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
        // Prioritize nearest qualifying real thermometer within 15 km for the active [startYear, endYear] window.
        // Guard against steep escarpment mismatches beyond 6 km (e.g., lowland Xerém 22 m vs. Petrópolis 838 m).
        const dynMun = munMetrics.get(munId);
        const bestRef = m.stns.find((ref) => {
          if (ref.dk > 15) return false;
          const sm = stationMetrics.get(ref.id);
          if (!sm) return false;
          if (ref.dk <= 6) return true;
          return !dynMun || Math.abs(sm.tm - dynMun.tm) <= 1.8;
        });
        resolvedStationId = bestRef ? bestRef.id : null;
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
    [munById, stnById, munMetrics, stationMetrics]
  );

  const regLayers = MAP_LAYERS.filter((l) => l.group === 'regularidade');
  const physLayers = MAP_LAYERS.filter((l) => l.group === 'fisica');
  const compareMun = compareMunId ? munById.get(compareMunId) ?? null : null;
  const compareDyn = compareMun ? munMetrics.get(compareMun.id) ?? null : null;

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
              ? `${format1(sm.tm)} °C · ${format1(sm.h32)} d ≥ 32 °C${sm.ttr !== null ? ` · ${formatSigned2(sm.ttr)}°/déc.` : ''} (${sm.ny}a)`
              : 'Fora da janela selecionada'}
          </span>
        </>
      );
    }
    if (hoverTarget?.mun) {
      const m = hoverTarget.mun;
      const d = munMetrics.get(m.id);
      if (!d) return null;
      const metric =
        activeLayer === 'combinado'
          ? `Sutil ${formatInt(d.sub)}/100 · Térm. ${formatInt(d.ts)} · Chuva ${formatInt(d.st)}`
          : activeLayer === 'reg_termica'
            ? `Reg. térmica ${formatInt(d.ts)}/100 · ${format1(d.tm)} °C · ${format1(d.h32)} d ≥ 32 °C`
            : activeLayer === 'reg_chuva'
              ? `Reg. chuva ${formatInt(d.st)}/100 · CV ${format1(d.cv)}% · ${formatInt(d.pa)} mm`
              : activeLayer === 'calor32'
                ? `${format1(d.h32)} d/ano ≥ 32 °C · média ${format1(d.tm)} °C`
                : activeLayer === 'aquecimento'
                  ? `${d.ttr !== null ? formatSigned2(d.ttr) : '—'} °C/déc. · média ${format1(d.tm)} °C`
                  : activeLayer === 'tend_chuva'
                    ? `${d.tr !== null ? formatSigned1(d.tr) : '—'}%/déc. · ${formatInt(d.pa)} mm/ano`
                    : `${m.dry} ${m.dry === 1 ? 'mês seco' : 'meses secos'} · ${formatInt(d.pa)} mm/ano`;
      return (
        <>
          <strong>
            {m.n} ({m.uf})
          </strong>
          <span>{metric}</span>
        </>
      );
    }
    return <span className="muted">{currentLayerSpec.sourceNote}</span>;
  };

  if (loading) {
    return (
      <div className="boot-screen">
        <h1>ClimasBR</h1>
        <p>Carregando BR-DWGD v3.2.4 (0,1°), CHIRPS v3.0 (0,05°) e estações observadas…</p>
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

  return (
    <div className="app-shell">
      <BrazilMap
        municipalities={municipalities}
        munMetrics={munMetrics}
        stations={stations}
        stationMetrics={stationMetrics}
        showStationsOverlay={showStationsOverlay}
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
                className={`mini-toggle ${showStationsOverlay ? 'active' : ''}`}
                onClick={() => setShowStationsOverlay((v) => !v)}
                title="Sobrepor termômetros reais (INMET / redes estaduais) qualificados na janela"
              >
                <MapPin size={12} />
                <span>Estações</span>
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
                    const d = munMetrics.get(m.id);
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
                          {d ? `${format1(d.tm)} °C · ${formatInt(d.h32)}d` : `${formatInt(m.pa)} mm`}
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

          {/* Dynamic Dual-Range Year Slider (recomputes all 5,570 cities + qualifying real stations live) */}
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
              {regLayers.map((layer) => (
                <button
                  key={layer.id}
                  type="button"
                  className={`layer-btn ${activeLayer === layer.id ? 'active' : ''}`}
                  onClick={() => setActiveLayer(layer.id)}
                >
                  {layer.shortLabel}
                </button>
              ))}
            </div>
            <div className="layer-row">
              {physLayers.map((layer) => {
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

        <p className="legend-desc">{currentLayerSpec.description}</p>

        <div className="hover-strip">{renderHover()}</div>
      </footer>

      {selectedMun && selectedDynMun && selectedAnnual && (
        <CityDrawer
          mun={selectedMun}
          dynMun={selectedDynMun}
          monthly={monthly}
          annual={selectedAnnual}
          nearbyStations={nearbyStations}
          activeStationId={selectedStationId}
          onSelectSource={(sid) => setSelectedStationId(sid)}
          startYear={startYear}
          endYear={endYear}
          validation={validation}
          compareMun={compareMun}
          compareDyn={compareDyn}
          onPinCompare={() => setCompareMunId(selectedMun.id)}
          onClearCompare={() => setCompareMunId(null)}
          onClose={() => {
            setSelectedMunId(null);
            setSelectedStationId(null);
          }}
        />
      )}
    </div>
  );
}
