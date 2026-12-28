import { useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronDown, ChevronUp, Download, X } from 'lucide-react';
import type { MunicipalityMonthly, MunicipalitySummary, ObservedStation, Topo3dMeta, ViewMode } from '../types';
import type { ComputedMunRain, ComputedStationMetrics, ComputedTopo3dMetrics } from '../lib/windowStats';
import { mannKendallP } from '../lib/windowStats';
import {
  buildCityCsv,
  buildRainOnlyVerdictText,
  buildStationVerdictText,
  buildTopo3dVerdictText,
  format1,
  format2,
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
  viewMode: ViewMode;
  mun: MunicipalitySummary;
  dynRain: ComputedMunRain;
  topo3d: ComputedTopo3dMetrics | null;
  topo3dAnnual: { tmean: number[]; h32: number[] } | null;
  topo3dMeta: Topo3dMeta | null;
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
  compareTopo3d: ComputedTopo3dMetrics | null;
  onPinCompare: () => void;
  onClearCompare: () => void;
  onClose: () => void;
}

export function CityDrawer({
  viewMode,
  mun,
  dynRain,
  topo3d,
  topo3dAnnual,
  topo3dMeta,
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
  compareTopo3d,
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

  const usingGrade = viewMode === 'grade' && !activeStation && Boolean(topo3d);

  const { pValTemp, pValRain } = useMemo(() => {
    const span = endYear - startYear + 1;
    if (span < 10) return { pValTemp: null, pValRain: null };
    const i0 = startYear - 1981;
    const i1 = endYear - 1981;
    const pRain = startYear === 1981 && endYear === 2025 ? mun.pv : mannKendallP(rainAnnual.slice(i0, i1 + 1));
    const pTemp = topo3dAnnual ? mannKendallP(topo3dAnnual.tmean.slice(i0, i1 + 1)) : null;
    return { pValTemp: pTemp, pValRain: pRain };
  }, [mun, rainAnnual, topo3dAnnual, startYear, endYear]);

  const handleDownloadCsv = () => {
    const csv = buildCityCsv(
      mun,
      monthly,
      rainAnnual,
      activeStation,
      viewMode === 'grade' ? topo3dAnnual : null,
      startYear,
      endYear
    );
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

  const curTm = activeDynStn ? activeDynStn.tm : usingGrade ? topo3d!.tm : null;
  const curH32 = activeDynStn ? activeDynStn.h32 : usingGrade ? topo3d!.h32 : null;
  const curTtr = activeDynStn ? activeDynStn.ttr : usingGrade ? topo3d!.ttr : null;
  const curSub = activeDynStn
    ? 0.55 * activeDynStn.ts + 0.45 * dynRain.st
    : usingGrade
      ? topo3d!.sub
      : null;

  const cmpTm = compareStation ? compareStation.tm : viewMode === 'grade' && compareTopo3d ? compareTopo3d.tm : null;
  const cmpH32 = compareStation ? compareStation.h32 : viewMode === 'grade' && compareTopo3d ? compareTopo3d.h32 : null;
  const cmpTtr = compareStation ? compareStation.ttr : viewMode === 'grade' && compareTopo3d ? compareTopo3d.ttr : null;
  const cmpSub =
    compareStation && compareRain
      ? 0.55 * compareStation.ts + 0.45 * compareRain.st
      : viewMode === 'grade' && compareTopo3d
        ? compareTopo3d.sub
        : null;

  return (
    <aside className="city-drawer" aria-label={`Climatologia de ${mun.n}`}>
      <header className="drawer-header">
        <div>
          <p className="drawer-eyebrow">
            {mun.uf} · IBGE {mun.id}
            {activeStation?.alt != null
              ? ` · est.\u00A0${formatInt(activeStation.alt)}\u00A0m`
              : usingGrade && topo3d
                ? ` · sede\u00A0${formatInt(topo3d.elevM)}\u00A0m`
                : ''}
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

        {/* Thermal source switcher */}
        <section className="station-box">
          <div className="station-box-head">
            <span className="station-eyebrow">
              {viewMode === 'grade' ? `Fonte térmica (${startYear}–${endYear})` : `Termômetro observado (${startYear}–${endYear})`}
            </span>
            <span className="station-years">
              {activeStation
                ? activeDynStn
                  ? `${activeDynStn.ny} anos obs.`
                  : 'fora da janela'
                : usingGrade
                  ? 'Grade 3D (DEM)'
                  : 'sem estação ≤ 10,5 km'}
            </span>
          </div>

          <div className="station-pills" role="tablist" aria-label="Fonte de dados de temperatura">
            {viewMode === 'grade' && topo3d && (
              <button
                type="button"
                role="tab"
                aria-selected={activeStationId === null}
                className={`stn-pill ${activeStationId === null ? 'active' : ''}`}
                onClick={() => onSelectSource(null)}
              >
                <strong>Grade topográfica 3D ({formatInt(topo3d.elevM)} m)</strong>
                <span>
                  {format1(topo3d.tm)} °C · {formatInt(topo3d.h32)} d ≥ 32 °C
                </span>
              </button>
            )}

            {qualifyingNearby.map(renderStationPill)}
            {nonQualifyingNearby.map(renderStationPill)}

            {viewMode === 'obs' && nearbyStations.length === 0 && (
              <>
                <p className="station-empty-note">
                  Nenhuma estação termométrica observada a ≤ 30 km da sede de {mun.n} (temperatura não é interpolada).
                </p>
                {nearestFallbackStation && renderStationPill(nearestFallbackStation)}
              </>
            )}
          </div>

          {viewMode === 'obs' && !activeStation && nearbyStations.length > 0 && (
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
            : usingGrade && topo3d
              ? buildTopo3dVerdictText(mun, dynRain, topo3d, pValTemp, pValRain, startYear, endYear)
              : buildRainOnlyVerdictText(mun, dynRain, pValRain, startYear, endYear)}
        </p>

        {/* 4 Core Typographic Metrics */}
        <div className="metrics-grid">
          <div className="metric-cell">
            <span className="metric-label">
              {usingGrade ? 'Temperatura média (Grade 3D)' : 'Temperatura média (obs.)'}
            </span>
            <strong className="metric-value">{curTm !== null ? `${format1(curTm)} °C` : '—'}</strong>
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
              ) : usingGrade && topo3d ? (
                topo3d.ttr !== null && pValTemp !== null ? (
                  <>
                    <span>{formatSigned2(topo3d.ttr)} °C/déc.</span>
                    <span>{formatPValue(pValTemp)}</span>
                  </>
                ) : (
                  <span>tendência requer ≥ 10 anos</span>
                )
              ) : (
                <span>{activeStation ? 'dados insuficientes na janela' : 'sem termômetro local'}</span>
              )}
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">
              {usingGrade ? 'Calor (≥ 32 °C) Grade 3D' : 'Calor (≥ 32 °C) obs.'}
            </span>
            <strong className="metric-value">{curH32 !== null ? `${format1(curH32)} d/ano` : '—'}</strong>
            <span className="metric-sub">
              {activeDynStn ? (
                <>
                  <span>≥ 35 °C: {format1(activeDynStn.h35)} d/ano</span>
                  <span>Reg. térmica {formatInt(activeDynStn.ts)}/100</span>
                </>
              ) : usingGrade && topo3d ? (
                <>
                  <span>
                    {format1(topo3d.h32First)} → {format1(topo3d.h32Last)} d/ano
                  </span>
                  <span>Reg. térmica {formatInt(topo3d.ts)}/100</span>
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
          topo3d={usingGrade ? topo3d : null}
          topo3dAnnual={usingGrade ? topo3dAnnual : null}
          activeStation={activeStation}
          dynStation={activeDynStn}
          pValTemp={pValTemp}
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
                  <th>{viewMode === 'grade' ? 'Indicador (Grade 3D / obs.)' : 'Indicador observado'}</th>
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
                  <td>Temp. média</td>
                  <td>{cmpTm !== null ? `${format1(cmpTm)} °C` : '—'}</td>
                  <td>{curTm !== null ? `${format1(curTm)} °C` : '—'}</td>
                </tr>
                <tr>
                  <td>Dias ≥ 32 °C</td>
                  <td>{cmpH32 !== null ? `${format1(cmpH32)} d/ano` : '—'}</td>
                  <td>{curH32 !== null ? `${format1(curH32)} d/ano` : '—'}</td>
                </tr>
                <tr>
                  <td>Aquecimento</td>
                  <td>{cmpTtr !== null ? `${formatSigned2(cmpTtr)} °C/déc.` : '—'}</td>
                  <td>{curTtr !== null ? `${formatSigned2(curTtr)} °C/déc.` : '—'}</td>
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
            <span>Fontes, validação e limites</span>
            {showMethod ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          {showMethod && (
            <div className="method-body">
              <p>
                <strong>Estações observadas (padrão sem interpolação):</strong> medições diárias diretas de 835
                estações brasileiras (INMET e redes estaduais, acervo observado <em>BR-DWGD v3.2.4</em>, Xavier et al.,{' '}
                <em>Int. J. Climatol.</em>, 2022/2025). Apenas anos estritamente completos (≥ 320 dias válidos e ≥ 20
                dias por mês) entram nas médias; lacunas são preservadas.
              </p>
              {viewMode === 'grade' && topo3dMeta && (
                <p>
                  <strong>Grade topográfica 3D homogeneizada (?modo=grade):</strong> interpolação com altitude real de
                  cada sede (Terrarium DEM 270 m), distância topográfica 3D (α = {topo3dMeta.loocv.alpha_z_km_per_km} km/km),
                  gradientes térmicos empíricos do Brasil (Γ Tméd = {format1(topo3dMeta.loocv.gamma_tmean_c_per_km)} °C/km,
                  Γ Tmáx = {format1(topo3dMeta.loocv.gamma_tmax_c_per_km)} °C/km), {topo3dMeta.loocv.n_stations_spatial}{' '}
                  estações alinhadas e campo de anomalia de {topo3dMeta.loocv.n_stations_anomaly} séries longas (sem
                  saltos artificiais de rede). Validação cruzada leave-one-out ({topo3dMeta.loocv.n_stations_loocv}{' '}
                  estações, 2011–2025): Tméd MAE = {format2(topo3dMeta.loocv.tmean_mae_c)} °C (R² ={' '}
                  {format2(topo3dMeta.loocv.tmean_r2)}); dias ≥ 32 °C MAE = {format1(topo3dMeta.loocv.h32_mae_days)}{' '}
                  d/ano (viés {formatSigned1(topo3dMeta.loocv.h32_bias_days)} d, R² ={' '}
                  {format2(topo3dMeta.loocv.h32_r2)}).
                </p>
              )}
              <p>
                <strong>Precipitação (5.570 municípios):</strong> CHIRPS v3.0 (0,05° ≈ 5,5 km, UC Santa Barbara,
                1981–2025), média 3×3 centrada na sede municipal oficial (IBGE).
              </p>
              <p>
                <strong>Limites:</strong> microclimas urbanos ou de frente costeira (ex.: Saúde / Vila Militar vs.
                Forte de Copacabana no Rio) variam dentro do município — use o seletor de estações acima para
                comparar cada termômetro. Estabilidade histórica não substitui projeções CMIP6 nem mapas locais de risco.
              </p>
            </div>
          )}
        </footer>
      </div>
    </aside>
  );
}
