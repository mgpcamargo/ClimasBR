import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type {
  BenchmarkCity,
  ChirpsSeries,
  Era5Climatology,
  MapLayerId,
  MunicipalitySummary,
} from './types';
import { MAP_LAYERS, loadChirpsSeries, loadEra5Climatology, loadInitialData } from './lib/data';
import { format1, formatInt, formatSigned1, formatSigned2, normalizeText } from './lib/stats';
import { BrazilMap } from './components/BrazilMap';
import { CityDrawer } from './components/CityDrawer';

export function App() {
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [municipalities, setMunicipalities] = useState<MunicipalitySummary[]>([]);
  const [benchmarks, setBenchmarks] = useState<BenchmarkCity[]>([]);
  const [ufsGeoJson, setUfsGeoJson] = useState<GeoJSON.FeatureCollection | null>(null);
  const [topoJson, setTopoJson] = useState<Record<string, unknown> | null>(null);

  const [activeLayer, setActiveLayer] = useState<MapLayerId>('regularidade');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredMun, setHoveredMun] = useState<MunicipalitySummary | null>(null);
  const [flyTarget, setFlyTarget] = useState<{ lon: number; lat: number; zoom?: number; seq: number } | null>(null);

  const [chirpsSeries, setChirpsSeries] = useState<ChirpsSeries | null>(null);
  const [era5, setEra5] = useState<Era5Climatology | null>(null);
  const [loadingEra5, setLoadingEra5] = useState(false);
  const [era5Error, setEra5Error] = useState<string | null>(null);

  const [compareId, setCompareId] = useState<string | null>(null);
  const [compareEra5, setCompareEra5] = useState<Era5Climatology | null>(null);

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    loadInitialData()
      .then((res) => {
        if (!alive) return;
        setMunicipalities(res.municipalities);
        setBenchmarks(res.benchmarks);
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

  // Close search dropdown on outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const byId = useMemo(() => {
    const m = new Map<string, MunicipalitySummary>();
    for (const item of municipalities) m.set(item.id, item);
    return m;
  }, [municipalities]);

  const benchmarkById = useMemo(() => {
    const m = new Map<string, BenchmarkCity>();
    for (const b of benchmarks) m.set(b.id, b);
    return m;
  }, [benchmarks]);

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
      if (row.nameKey.startsWith(q)) {
        starts.push(row.item);
      } else if (row.key.includes(q)) {
        contains.push(row.item);
      }
      if (starts.length >= 8 && starts.length + contains.length >= 12) break;
    }
    return [...starts, ...contains].slice(0, 8);
  }, [query, searchable]);

  const selectedMun = selectedId ? byId.get(selectedId) ?? null : null;
  const compareMun = compareId ? byId.get(compareId) ?? null : null;
  const currentLayerSpec = MAP_LAYERS.find((l) => l.id === activeLayer)!;

  // Load city CHIRPS series + ERA5-Land 1981-present when selectedId changes
  useEffect(() => {
    if (!selectedMun) {
      setChirpsSeries(null);
      setEra5(null);
      setEra5Error(null);
      setLoadingEra5(false);
      return;
    }
    let cancelled = false;
    setChirpsSeries(null);
    setEra5Error(null);

    loadChirpsSeries(selectedMun.uf, selectedMun.id).then((series) => {
      if (!cancelled) setChirpsSeries(series);
    });

    const pre = benchmarkById.get(selectedMun.id);
    if (pre) {
      setEra5(pre);
      setLoadingEra5(false);
    } else {
      setEra5(null);
      setLoadingEra5(true);
      loadEra5Climatology(selectedMun)
        .then((res) => {
          if (!cancelled) {
            setEra5(res);
            setLoadingEra5(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setEra5Error(err instanceof Error ? err.message : 'erro de rede');
            setLoadingEra5(false);
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [selectedMun, benchmarkById]);

  const selectCity = useCallback(
    (id: string, shouldFly = false) => {
      const m = byId.get(id);
      if (!m) return;
      setSelectedId(id);
      setQuery('');
      setSearchFocused(false);
      if (shouldFly) {
        setFlyTarget((prev) => ({ lon: m.lon, lat: m.lat, zoom: 6.4, seq: (prev?.seq ?? 0) + 1 }));
      }
    },
    [byId]
  );

  const handlePinCompare = useCallback(() => {
    if (!selectedMun) return;
    setCompareId(selectedMun.id);
    setCompareEra5(era5);
  }, [selectedMun, era5]);

  // Keep compareEra5 synced if pinned city finishes loading ERA5
  useEffect(() => {
    if (compareId && selectedId === compareId && era5) {
      setCompareEra5(era5);
    }
  }, [compareId, selectedId, era5]);

  const formatHoverMetric = (mun: MunicipalitySummary): string => {
    if (activeLayer === 'regularidade') return `Regularidade ${formatInt(mun.st)}/100 · CV ${format1(mun.cv)}%`;
    if (activeLayer === 'tendencia') return `${formatSigned1(mun.tr)}%/déc. (${formatInt(mun.pa)} mm/ano)`;
    if (activeLayer === 'chuva') return `${formatInt(mun.pa)} mm/ano · ${mun.dry} meses secos`;
    if (activeLayer === 'secos') return `${mun.dry} ${mun.dry === 1 ? 'mês seco' : 'meses secos'} · ${formatInt(mun.pa)} mm/ano`;
    const b = benchmarkById.get(mun.id);
    if (b) {
      return `Estabilidade ${formatInt(b.sub)}/100 · ${format1(b.tm)} °C (${formatSigned2(b.ttr)} °C/déc.)`;
    }
    return `${formatInt(mun.pa)} mm/ano · clique para carregar temperatura (NASA POWER)`;
  };

  if (loading) {
    return (
      <div className="boot-screen">
        <h1>ClimasBR</h1>
        <p>Carregando 5.570 municípios e séries CHIRPS v3.0 (1981–2025)…</p>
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
        benchmarks={benchmarks}
        ufsGeoJson={ufsGeoJson}
        topoJson={topoJson}
        activeLayer={activeLayer}
        selectedId={selectedId}
        compareId={compareId}
        flyTarget={flyTarget}
        onSelectCity={(id) => selectCity(id, false)}
        onHoverCity={setHoveredMun}
      />

      {/* Top-Left Minimal Controls */}
      <header className="top-bar">
        <div className="brand-card">
          <div className="brand-row">
            <h1>ClimasBR</h1>
            <span className="brand-tag">1981–presente</span>
          </div>
          <p className="brand-sub">
            Clique em qualquer um dos 5.570 municípios para ver sua climatologia histórica.
          </p>

          <div className="search-wrap" ref={searchWrapRef}>
            <Search size={15} className="search-icon" aria-hidden="true" />
            <input
              type="text"
              className="search-input"
              placeholder="Buscar cidade (ex: Curitiba, Petrópolis)…"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchFocused(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchResults.length > 0) {
                  selectCity(searchResults[0].id, true);
                } else if (e.key === 'Escape') {
                  setSearchFocused(false);
                }
              }}
              aria-label="Buscar município brasileiro"
            />
            {query && (
              <button
                type="button"
                className="search-clear"
                aria-label="Limpar busca"
                onClick={() => setQuery('')}
              >
                <X size={14} />
              </button>
            )}

            {searchFocused && query.trim().length >= 2 && (
              <div className="search-dropdown" role="listbox">
                {searchResults.length > 0 ? (
                  searchResults.map((m) => (
                    <button
                      type="button"
                      key={m.id}
                      className="search-item"
                      onClick={() => selectCity(m.id, true)}
                    >
                      <span className="search-name">
                        {m.n} <span className="search-uf">{m.uf}</span>
                      </span>
                      <span className="search-meta">
                        {formatInt(m.pa)} mm · {formatSigned1(m.tr)}%/déc.
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="search-empty">Nenhum município encontrado para “{query.trim()}”.</div>
                )}
              </div>
            )}
          </div>

          {/* Layer Selector */}
          <nav className="layer-strip" aria-label="Camada de visualização no mapa">
            {MAP_LAYERS.map((layer) => (
              <button
                key={layer.id}
                type="button"
                className={`layer-btn ${activeLayer === layer.id ? 'active' : ''}`}
                onClick={() => setActiveLayer(layer.id)}
              >
                {layer.shortLabel}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* Optional Benchmark Shortlist when viewing 'referencia' layer */}
      {activeLayer === 'referencia' && benchmarks.length > 0 && (
        <aside className="shortlist-panel" aria-label="Cidades de referência mais amenas e estáveis">
          <div className="shortlist-head">
            <h2>Onde o clima foi mais sutil (1981–2025)</h2>
            <p>Ranking entre 63 cidades de referência · clique para inspecionar</p>
          </div>
          <div className="shortlist-list">
            {benchmarks.slice(0, 12).map((b, idx) => (
              <button
                type="button"
                key={b.id}
                className={`shortlist-row ${selectedId === b.id ? 'active' : ''}`}
                onClick={() => selectCity(b.id, true)}
              >
                <span className="sl-rank">{idx + 1}</span>
                <span className="sl-city">
                  <strong>{b.n}</strong> <em>{b.uf}</em>
                </span>
                <span className="sl-stats">
                  {format1(b.tm)} °C · {formatSigned2(b.ttr)}°/déc.
                </span>
              </button>
            ))}
          </div>
        </aside>
      )}

      {/* Bottom-Left Cartographic Legend & Hover Readout */}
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

        <div className="hover-strip">
          {hoveredMun ? (
            <>
              <strong>
                {hoveredMun.n} ({hoveredMun.uf})
              </strong>
              <span>{formatHoverMetric(hoveredMun)}</span>
            </>
          ) : (
            <span className="muted">{currentLayerSpec.sourceNote}</span>
          )}
        </div>
      </footer>

      {/* Right-Side City Climatology Drawer */}
      {selectedMun && (
        <CityDrawer
          mun={selectedMun}
          chirps={chirpsSeries}
          era5={era5}
          loadingEra5={loadingEra5}
          era5Error={era5Error}
          compareMun={compareMun}
          compareEra5={compareEra5}
          onPinCompare={handlePinCompare}
          onClearCompare={() => {
            setCompareId(null);
            setCompareEra5(null);
          }}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
