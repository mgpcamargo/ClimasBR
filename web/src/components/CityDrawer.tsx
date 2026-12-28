import { useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronDown, ChevronUp, Download, X } from 'lucide-react';
import type { MunicipalityMonthly, MunicipalitySummary, ObservedStation } from '../types';
import type { ComputedMunRain, ComputedStationMetrics } from '../lib/windowStats';
import { mannKendallP } from '../lib/windowStats';
import {
  buildCityCsv,
  buildRainOnlyVerdictText,
  buildStationVerdictText,
  format1,
  formatInt,
  formatPValue,
  formatSigned1,
  formatSigned2,
} from '../lib/stats';
import { Climograph } from './Climograph';
import { TrendChart } from './TrendChart';

export interface NearbyStationItem {
  station: ObservedStation;
  dk: number;
  dyn: ComputedStationMetrics | null;
}

interface Props {
  mun: MunicipalitySummary;
  dynRain: ComputedMunRain;
  monthly: MunicipalityMonthly | null;
  rainAnnual: number[];
  nearbyStations: NearbyStationItem[];
  nearestFallbackStation: NearbyStationItem | null;
  activeStationId: string | null;
  onSelectSource: (stationId: string | null) => void;
  startYear: number;
  endYear: number;
  compareMun: MunicipalitySummary | null;
  compareRain: ComputedMunRain | null;
  compareStation: ComputedStationMetrics | null;
  onPinCompare: () => void;
  onClearCompare: () => void;
  onClose: () => void;
}

export function CityDrawer({
  mun,
  dynRain,
  monthly,
  rainAnnual,
  nearbyStations,
  nearestFallbackStation,
  activeStationId,
  onSelectSource,
  startYear,
  endYear,
  compareMun,
  compareRain,
  compareStation,
  onPinCompare,
  onClearCompare,
  onClose,
}: Props) {
  const [showMethod, setShowMethod] = useState(false);

  const activeEntry = activeStationId
    ? nearbyStations.find((x) => x.station.id === activeStationId) ??
      (nearestFallbackStation?.station.id === activeStationId ? nearestFallbackStation : null)
    : null;
  const activeStation = activeEntry?.station ?? null;
  const activeDynStn = activeEntry?.dyn ?? null;
  const activeDistKm = activeEntry?.dk ?? null;

  const pValRain = useMemo(() => {
    const span = endYear - startYear + 1;
    if (span < 10) return null;
    if (startYear === 1981 && endYear === 2025) return mun.pv;
    const i0 = startYear - 1981;
    const i1 = endYear - 1981;
    return mannKendallP(rainAnnual.slice(i0, i1 + 1));
  }, [mun, rainAnnual, startYear, endYear]);

  const handleDownloadCsv = () => {
    const csv = buildCityCsv(mun, monthly, rainAnnual, activeStation, startYear, endYear);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `climasbr_${mun.id}_${mun.n.toLowerCase().replace(/\s+/g, '_')}_${startYear}_${endYear}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isPinnedSelf = compareMun?.id === mun.id;
  const showCompareTable = compareMun && compareRain && compareMun.id !== mun.id;

  const qualifyingNearby = useMemo(() => nearbyStations.filter((x) => x.dyn !== null), [nearbyStations]);
  const nonQualifyingNearby = useMemo(() => nearbyStations.filter((x) => x.dyn === null), [nearbyStations]);

  const renderStationPill = ({ station, dk, dyn }: NearbyStationItem) => {
    const isAct = activeStationId === station.id;
    const prefix = `${mun.n} – `;
    const shortName = station.nm.startsWith(prefix) ? station.nm.slice(prefix.length) : station.nm;
    return (
      <button
        type="button"
        key={station.id}
        role="tab"
        aria-selected={isAct}
        className={`stn-pill ${isAct ? 'active' : ''} ${!dyn ? 'stn-pill-muted' : ''}`}
        onClick={() => onSelectSource(station.id)}
      >
        <strong>
          Est. {shortName} ({station.id})
        </strong>
        <span>
          {format1(dk)} km{station.alt != null ? ` · ${formatInt(station.alt)} m` : ''} ·{' '}
          {dyn ? `${formatInt(dyn.h32)} d` : 'poucos anos'}
        </span>
      </button>
    );
  };

  const curSub = activeDynStn ? 0.55 * activeDynStn.ts + 0.45 * dynRain.st : null;
  const cmpSub = compareStation && compareRain ? 0.55 * compareStation.ts + 0.45 * compareRain.st : null;

  return (
    <aside className="city-drawer" aria-label={`Climatologia de ${mun.n}`}>
      <header className="drawer-header">
        <div>
          <p className="drawer-eyebrow">
            {mun.uf} · IBGE {mun.id}
            {activeStation?.alt != null ? ` · est.\u00A0${formatInt(activeStation.alt)}\u00A0m` : ''}
          </p>
          <h2 className="drawer-title">{mun.n}</h2>
          <p className="drawer-coords">
            {format1(Math.abs(mun.lat))}°{mun.lat < 0 ? 'S' : 'N'}, {format1(Math.abs(mun.lon))}°O · {startYear}–
            {endYear}
          </p>
        </div>
        <div className="drawer-actions">
          <button
            type="button"
            className={`icon-btn ${isPinnedSelf ? 'icon-btn-active' : ''}`}
            onClick={isPinnedSelf ? onClearCompare : onPinCompare}
            title={isPinnedSelf ? 'Cancelar comparação' : 'Fixar para comparar com outra cidade'}
          >
            <ArrowLeftRight size={15} />
            <span>{isPinnedSelf ? 'Fixada' : 'Comparar'}</span>
          </button>
          <button type="button" className="icon-btn" onClick={handleDownloadCsv} title="Baixar série em CSV">
            <Download size={15} />
            <span>CSV</span>
          </button>
          <button type="button" className="icon-btn icon-only" onClick={onClose} aria-label="Fechar painel">
            <X size={17} />
          </button>
        </div>
      </header>

      <div className="drawer-scroll">
        {isPinnedSelf && (
          <div className="pin-notice">
            <span>
              <strong>{mun.n}</strong> fixada. Clique em outra cidade no mapa para comparar lado a lado.
            </span>
            <button type="button" onClick={onClearCompare}>
              Limpar
            </button>
          </div>
        )}

        {/* Observed Thermometers Selector — strictly real stations, zero spatial interpolation */}
        <section className="station-box">
          <div className="station-box-head">
            <span className="station-eyebrow">Termômetro observado ({startYear}–{endYear})</span>
            <span className="station-years">
              {activeStation
                ? activeDynStn
                  ? `${activeDynStn.ny} anos obs.`
                  : 'fora da janela'
                : 'sem estação ≤ 10,5 km'}
            </span>
          </div>

          {nearbyStations.length > 0 ? (
            <div className="station-pills" role="tablist" aria-label="Estações meteorológicas observadas próximas">
              {qualifyingNearby.map(renderStationPill)}
              {nonQualifyingNearby.map(renderStationPill)}
            </div>
          ) : (
            <div className="station-pills">
              <p className="station-empty-note">
                Nenhuma estação termométrica observada a ≤ 30 km da sede de {mun.n} (temperatura não é interpolada).
              </p>
              {nearestFallbackStation && renderStationPill(nearestFallbackStation)}
            </div>
          )}

          {!activeStation && nearbyStations.length > 0 && (
            <p className="station-warn">
              Nenhum termômetro qualificado a ≤ 10,5 km da sede em {startYear}–{endYear}. Clique em uma estação acima
              para inspecionar sua medição pontual (atenção à altitude e distância).
            </p>
          )}
        </section>

        {/* Verdict prose */}
        <p className="verdict-prose">
          {activeStation
            ? buildStationVerdictText(mun, dynRain, pValRain, activeStation, activeDynStn, activeDistKm, startYear, endYear)
            : buildRainOnlyVerdictText(mun, dynRain, pValRain, startYear, endYear)}
        </p>

        {/* 4 Core Typographic Metrics */}
        <div className="metrics-grid">
          <div className="metric-cell">
            <span className="metric-label">Temperatura média (obs.)</span>
            <strong className="metric-value">{activeDynStn ? `${format1(activeDynStn.tm)} °C` : '—'}</strong>
            <span className="metric-sub">
              {activeDynStn ? (
                activeDynStn.ttr !== null && activeDynStn.tpv !== null ? (
                  <>
                    <span>{formatSigned2(activeDynStn.ttr)} °C/déc.</span>
                    <span>{formatPValue(activeDynStn.tpv)}</span>
                  </>
                ) : (
                  <>
                    <span>
                      Tmáx {format1(activeDynStn.tx)}° · Tmín {format1(activeDynStn.tn)}°
                    </span>
                    <span>sem tendência nesta janela</span>
                  </>
                )
              ) : (
                <span>{activeStation ? 'dados insuficientes na janela' : 'sem termômetro local'}</span>
              )}
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Calor (≥ 32 °C) obs.</span>
            <strong className="metric-value">{activeDynStn ? `${format1(activeDynStn.h32)} d/ano` : '—'}</strong>
            <span className="metric-sub">
              {activeDynStn ? (
                <>
                  <span>≥ 35 °C: {format1(activeDynStn.h35)} d/ano</span>
                  <span>Reg. térmica {formatInt(activeDynStn.ts)}/100</span>
                </>
              ) : (
                <span>{activeStation ? 'ajuste o slider de anos' : 'zero interpolação'}</span>
              )}
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Chuva anual (CHIRPS)</span>
            <strong className="metric-value">{formatInt(dynRain.pa)} mm</strong>
            <span className="metric-sub">
              <span>{dynRain.tr !== null ? `${formatSigned1(dynRain.tr)}%/déc.` : 'média na janela'}</span>
              <span>
                CV {format1(dynRain.cv)}%{pValRain !== null ? ` · ${formatPValue(pValRain)}` : ''}
              </span>
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Sazonalidade da chuva</span>
            <strong className="metric-value">
              {mun.dry} {mun.dry === 1 ? 'mês seco' : 'meses secos'}
            </strong>
            <span className="metric-sub">
              <span>Reg. chuva {formatInt(dynRain.st)}/100</span>
              <span>IS {format1(mun.si)} · CHIRPS v3.0</span>
            </span>
          </div>
        </div>

        <Climograph monthly={monthly} activeStation={activeStation} />
        <TrendChart
          mun={mun}
          dynRain={dynRain}
          rainAnnual={rainAnnual}
          activeStation={activeStation}
          dynStation={activeDynStn}
          pValRain={pValRain}
          startYear={startYear}
          endYear={endYear}
        />

        {showCompareTable && (
          <section className="compare-block">
            <div className="compare-head">
              <h3>
                Comparação direta ({startYear}–{endYear})
              </h3>
              <button type="button" className="text-btn" onClick={onClearCompare}>
                Limpar
              </button>
            </div>
            <table className="compare-table">
              <thead>
                <tr>
                  <th>Indicador observado</th>
                  <th>
                    {compareMun.n} ({compareMun.uf})
                  </th>
                  <th>
                    {mun.n} ({mun.uf})
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Clima mais sutil</td>
                  <td>{cmpSub !== null ? `${formatInt(cmpSub)}/100` : '—'}</td>
                  <td>{curSub !== null ? `${formatInt(curSub)}/100` : '—'}</td>
                </tr>
                <tr>
                  <td>Temp. média (obs.)</td>
                  <td>{compareStation ? `${format1(compareStation.tm)} °C` : '—'}</td>
                  <td>{activeDynStn ? `${format1(activeDynStn.tm)} °C` : '—'}</td>
                </tr>
                <tr>
                  <td>Dias ≥ 32 °C (obs.)</td>
                  <td>{compareStation ? `${format1(compareStation.h32)} d/ano` : '—'}</td>
                  <td>{activeDynStn ? `${format1(activeDynStn.h32)} d/ano` : '—'}</td>
                </tr>
                <tr>
                  <td>Aquecimento (obs.)</td>
                  <td>{compareStation?.ttr != null ? `${formatSigned2(compareStation.ttr)} °C/déc.` : '—'}</td>
                  <td>{activeDynStn?.ttr != null ? `${formatSigned2(activeDynStn.ttr)} °C/déc.` : '—'}</td>
                </tr>
                <tr>
                  <td>Chuva anual</td>
                  <td>{formatInt(compareRain.pa)} mm</td>
                  <td>{formatInt(dynRain.pa)} mm</td>
                </tr>
                <tr>
                  <td>Tend. chuva</td>
                  <td>{compareRain.tr !== null ? `${formatSigned1(compareRain.tr)}%/déc.` : '—'}</td>
                  <td>{dynRain.tr !== null ? `${formatSigned1(dynRain.tr)}%/déc.` : '—'}</td>
                </tr>
                <tr>
                  <td>Reg. chuva</td>
                  <td>{formatInt(compareRain.st)}/100</td>
                  <td>{formatInt(dynRain.st)}/100</td>
                </tr>
                <tr>
                  <td>Meses secos</td>
                  <td>{compareMun.dry}</td>
                  <td>{mun.dry}</td>
                </tr>
              </tbody>
            </table>
          </section>
        )}

        <footer className="method-footer">
          <button
            type="button"
            className="method-toggle"
            onClick={() => setShowMethod((v) => !v)}
            aria-expanded={showMethod}
          >
            <span>Fontes e limites</span>
            {showMethod ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          {showMethod && (
            <div className="method-body">
              <p>
                <strong>Temperatura (zero interpolação):</strong> exclusivamente medições diárias diretas de 835
                estações termométricas brasileiras (INMET e redes estaduais, acervo observado <em>BR-DWGD v3.2.4</em>,
                Xavier et al., <em>Int. J. Climatol.</em>, 2022/2025). Apenas anos estritamente completos (≥ 320 dias
                válidos e ≥ 20 dias por mês) entram nas médias; lacunas históricas são preservadas sem preenchimento.
              </p>
              <p>
                <strong>Precipitação (5.570 municípios):</strong> CHIRPS v3.0 (0,05° ≈ 5,5 km, UC Santa Barbara,
                1981–2025), média 3×3 centrada na coordenada oficial da sede municipal (IBGE).
              </p>
              <p>
                <strong>Limites:</strong> sem interpolação espacial, municípios distantes de estações não recebem
                estimativa sintética de temperatura. Em cidades com relevo ou frente costeira marcante (ex.: Saúde /
                Vila Militar vs. Forte de Copacabana e Alto da Boa Vista no Rio), compare as estações individuais no
                seletor acima. Estabilidade histórica não substitui projeções CMIP6 nem mapas locais de risco.
              </p>
            </div>
          )}
        </footer>
      </div>
    </aside>
  );
}
