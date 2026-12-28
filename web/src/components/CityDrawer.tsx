import { useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronDown, ChevronUp, Download, X } from 'lucide-react';
import type {
  MunicipalityMonthly,
  MunicipalitySummary,
  ObservedStation,
  ValidationSummary,
} from '../types';
import type { ComputedMunMetrics, ComputedStationMetrics } from '../lib/windowStats';
import { mannKendallP } from '../lib/windowStats';
import {
  buildCityCsv,
  buildGridVerdictText,
  buildStationVerdictText,
  format1,
  format2,
  formatInt,
  formatPValue,
  formatSigned1,
  formatSigned2,
} from '../lib/stats';
import { Climograph } from './Climograph';
import { TrendChart } from './TrendChart';

interface NearbyStationItem {
  station: ObservedStation;
  dk: number;
  dyn: ComputedStationMetrics | null;
}

interface Props {
  mun: MunicipalitySummary;
  dynMun: ComputedMunMetrics;
  monthly: MunicipalityMonthly | null;
  annual: { rain: number[]; tmean: number[]; h32: number[]; rx1: number[] };
  nearbyStations: NearbyStationItem[];
  activeStationId: string | null; // null = BR-DWGD 0.1 deg municipal seat view
  onSelectSource: (stationId: string | null) => void;
  startYear: number;
  endYear: number;
  validation: ValidationSummary | null;
  compareMun: MunicipalitySummary | null;
  compareDyn: ComputedMunMetrics | null;
  onPinCompare: () => void;
  onClearCompare: () => void;
  onClose: () => void;
}

export function CityDrawer({
  mun,
  dynMun,
  monthly,
  annual,
  nearbyStations,
  activeStationId,
  onSelectSource,
  startYear,
  endYear,
  validation,
  compareMun,
  compareDyn,
  onPinCompare,
  onClearCompare,
  onClose,
}: Props) {
  const [showMethod, setShowMethod] = useState(false);

  const activeEntry = activeStationId
    ? nearbyStations.find((x) => x.station.id === activeStationId) ?? null
    : null;
  const activeStation = activeEntry?.station ?? null;
  const activeDynStn = activeEntry?.dyn ?? null;
  const activeDistKm = activeEntry?.dk ?? null;

  // Exact Mann-Kendall p-values for the currently selected municipality over [startYear, endYear]
  const { pValTemp, pValRain } = useMemo(() => {
    const span = endYear - startYear + 1;
    if (span < 10) return { pValTemp: null, pValRain: null };
    if (startYear === 1981 && endYear === 2025) {
      return { pValTemp: mun.tpv, pValRain: mun.pv };
    }
    const i0 = startYear - 1981;
    const i1 = endYear - 1981;
    return {
      pValTemp: mannKendallP(annual.tmean.slice(i0, i1 + 1)),
      pValRain: mannKendallP(annual.rain.slice(i0, i1 + 1)),
    };
  }, [mun, annual, startYear, endYear]);

  const handleDownloadCsv = () => {
    const csv = buildCityCsv(mun, monthly, annual, activeStation, startYear, endYear);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `climasbr_${mun.id}_${mun.n.toLowerCase().replace(/\s+/g, '_')}_${startYear}_${endYear}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isPinnedSelf = compareMun?.id === mun.id;
  const showCompareTable = compareMun && compareDyn && compareMun.id !== mun.id;

  const tmDisplay = activeStation ? activeDynStn?.tm ?? null : dynMun.tm;
  const ttrDisplay = activeStation ? activeDynStn?.ttr ?? null : dynMun.ttr;
  const tpvDisplay = activeStation ? activeDynStn?.tpv ?? null : pValTemp;
  const h32Display = activeStation ? activeDynStn?.h32 ?? null : dynMun.h32;
  const tsDisplay = activeStation ? activeDynStn?.ts ?? null : dynMun.ts;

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

        {/* Source Switcher: BR-DWGD 0.1° Municipal Seat vs. Nearby Real Thermometers */}
        <section className="station-box">
          <div className="station-box-head">
            <span className="station-eyebrow">Fonte térmica ({startYear}–{endYear})</span>
            <span className="station-years">
              {activeStation
                ? activeDynStn
                  ? `${activeDynStn.ny} anos obs.`
                  : 'fora da janela'
                : 'BR-DWGD 0,1°'}
            </span>
          </div>

          <div className="station-pills" role="tablist" aria-label="Fonte de dados de temperatura">
            {qualifyingNearby.map(renderStationPill)}

            <button
              type="button"
              role="tab"
              aria-selected={activeStationId === null}
              className={`stn-pill ${activeStationId === null ? 'active' : ''}`}
              onClick={() => onSelectSource(null)}
            >
              <strong>Sede municipal (BR-DWGD 0,1°)</strong>
              <span>
                {format1(dynMun.tm)} °C · {formatInt(dynMun.h32)} d ≥ 32 °C
              </span>
            </button>

            {nonQualifyingNearby.map(renderStationPill)}
          </div>
        </section>

        {/* Verdict prose */}
        <p className="verdict-prose">
          {activeStation
            ? buildStationVerdictText(mun, activeStation, activeDynStn, activeDistKm, startYear, endYear)
            : buildGridVerdictText(mun, dynMun, pValTemp, pValRain, startYear, endYear)}
        </p>

        {/* 4 Core Typographic Metrics */}
        <div className="metrics-grid">
          <div className="metric-cell">
            <span className="metric-label">Temperatura média</span>
            <strong className="metric-value">{tmDisplay !== null ? `${format1(tmDisplay)} °C` : '—'}</strong>
            <span className="metric-sub">
              {ttrDisplay !== null && tpvDisplay !== null ? (
                <>
                  <span>{formatSigned2(ttrDisplay)} °C/déc.</span>
                  <span>{formatPValue(tpvDisplay)}</span>
                </>
              ) : (
                <span>
                  {activeStation
                    ? activeDynStn
                      ? 'sem tendência nesta janela'
                      : 'dados insuficientes na janela'
                    : 'tendência requer ≥ 10 anos'}
                </span>
              )}
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Calor (≥ 32 °C)</span>
            <strong className="metric-value">{h32Display !== null ? `${format1(h32Display)} d/ano` : '—'}</strong>
            <span className="metric-sub">
              {activeStation ? (
                activeDynStn ? (
                  <>
                    <span>≥ 35 °C: {format1(activeDynStn.h35)} d/ano</span>
                    <span>
                      {tsDisplay !== null ? `Reg. térmica ${formatInt(tsDisplay)}/100` : `${activeDynStn.ny} anos obs.`}
                    </span>
                  </>
                ) : (
                  <span>ajuste o slider de anos</span>
                )
              ) : (
                <>
                  <span>
                    {format1(dynMun.h32First)} → {format1(dynMun.h32Last)} d/ano
                  </span>
                  <span>Reg. térmica {formatInt(dynMun.ts)}/100</span>
                </>
              )}
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Chuva anual (CHIRPS)</span>
            <strong className="metric-value">{formatInt(dynMun.pa)} mm</strong>
            <span className="metric-sub">
              <span>
                {dynMun.tr !== null ? `${formatSigned1(dynMun.tr)}%/déc.` : 'média na janela'}
              </span>
              <span>
                CV {format1(dynMun.cv)}%{pValRain !== null ? ` · ${formatPValue(pValRain)}` : ''}
              </span>
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Sazonalidade & extremos</span>
            <strong className="metric-value">
              {mun.dry} {mun.dry === 1 ? 'mês seco' : 'meses secos'}
            </strong>
            <span className="metric-sub">
              <span>Reg. chuva {formatInt(dynMun.st)}/100</span>
              <span>
                IS {format1(mun.si)} · Rx1d {formatInt(dynMun.rx1)} mm
              </span>
            </span>
          </div>
        </div>

        <Climograph monthly={monthly} activeStation={activeStation} />
        <TrendChart
          mun={mun}
          dynMun={dynMun}
          annual={annual}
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
                  <th>Indicador (BR-DWGD + CHIRPS)</th>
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
                  <td>{formatInt(compareDyn.sub)}/100</td>
                  <td>{formatInt(dynMun.sub)}/100</td>
                </tr>
                <tr>
                  <td>Temp. média</td>
                  <td>{format1(compareDyn.tm)} °C</td>
                  <td>{format1(dynMun.tm)} °C</td>
                </tr>
                <tr>
                  <td>Aquecimento</td>
                  <td>{compareDyn.ttr !== null ? `${formatSigned2(compareDyn.ttr)} °C/déc.` : '—'}</td>
                  <td>{dynMun.ttr !== null ? `${formatSigned2(dynMun.ttr)} °C/déc.` : '—'}</td>
                </tr>
                <tr>
                  <td>Dias ≥ 32 °C</td>
                  <td>{format1(compareDyn.h32)} d/ano</td>
                  <td>{format1(dynMun.h32)} d/ano</td>
                </tr>
                <tr>
                  <td>Chuva anual</td>
                  <td>{formatInt(compareDyn.pa)} mm</td>
                  <td>{formatInt(dynMun.pa)} mm</td>
                </tr>
                <tr>
                  <td>Tend. chuva</td>
                  <td>{compareDyn.tr !== null ? `${formatSigned1(compareDyn.tr)}%/déc.` : '—'}</td>
                  <td>{dynMun.tr !== null ? `${formatSigned1(dynMun.tr)}%/déc.` : '—'}</td>
                </tr>
                <tr>
                  <td>Máx. diário (Rx1d)</td>
                  <td>{formatInt(compareDyn.rx1)} mm</td>
                  <td>{formatInt(dynMun.rx1)} mm</td>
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
                <strong>Temperatura e chuva diária extrema (Rx1d):</strong> <em>BR-DWGD v3.2.4</em> (Xavier et al.,{' '}
                <em>Int. J. Climatol.</em>, 2022; atualizado 1981–2025, 0,1° ≈ 11 km, exclusivamente terrestre),
                interpolado diretamente de 1.194 estações termométricas e ~11 mil pluviômetros brasileiros (INMET,
                ANA e redes estaduais) e amostrado na sede municipal oficial do IBGE.
              </p>
              <p>
                <strong>Precipitação mensal/anual:</strong> CHIRPS v3.0 (0,05° ≈ 5,5 km, UC Santa Barbara, 1981–2025),
                média 3×3 centrada na sede municipal.
              </p>
              {validation && (
                <p>
                  <strong>Validação contra termômetros reais ({validation.n_stations_validated} estações ≤ 10 km, 2011–2025):</strong>{' '}
                  Tmédia MAE = {format2(validation.tmean_mae_c)} °C (viés {formatSigned2(validation.tmean_bias_c)} °C,
                  R² = {format2(validation.tmean_r2)}); dias ≥ 32 °C MAE = {format1(validation.h32_mae_days)} d/ano
                  (R² = {format2(validation.h32_r2)}).
                </p>
              )}
              <p>
                <strong>Limites e priorização de estações:</strong> sempre que há termômetro real qualificado na janela
                ativa a até 15 km (com guarda térmica acima de 6 km para evitar misturar serra e baixada), o painel abre
                prioritariamente na medição direta, mantendo a sede BR-DWGD 0,1° a um clique. A regularidade térmica
                penaliza simetricamente tanto aquecimento quanto deslocamentos bruscos de rede na grade interpolada.
                Mesmo a 0,1°, microclimas urbanos ou de relevo íngreme (ex.: Forte de Copacabana vs. Saúde no Rio)
                variam dentro do município. Estabilidade histórica não substitui projeções CMIP6 nem mapas locais de
                inundação/deslizamento.
              </p>
            </div>
          )}
        </footer>
      </div>
    </aside>
  );
}
