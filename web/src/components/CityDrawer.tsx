import { useState } from 'react';
import { ArrowLeftRight, ChevronDown, ChevronUp, Download, X } from 'lucide-react';
import type { ChirpsSeries, Era5Climatology, MunicipalitySummary } from '../types';
import {
  buildCityCsv,
  buildVerdictText,
  format1,
  formatInt,
  formatPValue,
  formatSigned1,
  formatSigned2,
} from '../lib/stats';
import { Climograph } from './Climograph';
import { TrendChart } from './TrendChart';

interface Props {
  mun: MunicipalitySummary;
  chirps: ChirpsSeries | null;
  era5: Era5Climatology | null;
  loadingEra5: boolean;
  era5Error: string | null;
  compareMun: MunicipalitySummary | null;
  compareEra5: Era5Climatology | null;
  onPinCompare: () => void;
  onClearCompare: () => void;
  onClose: () => void;
}

export function CityDrawer({
  mun,
  chirps,
  era5,
  loadingEra5,
  era5Error,
  compareMun,
  compareEra5,
  onPinCompare,
  onClearCompare,
  onClose,
}: Props) {
  const [showMethod, setShowMethod] = useState(false);

  const handleDownloadCsv = () => {
    const csv = buildCityCsv(mun, chirps, era5);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `climasbr_${mun.id}_${mun.n.toLowerCase().replace(/\s+/g, '_')}_1981_2025.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isPinnedSelf = compareMun?.id === mun.id;
  const showCompareTable = compareMun && compareMun.id !== mun.id;

  return (
    <aside className="city-drawer" aria-label={`Climatologia de ${mun.n}`}>
      <header className="drawer-header">
        <div>
          <p className="drawer-eyebrow">
            {mun.uf} · IBGE {mun.id}
            {era5?.elev != null ? ` · ${formatInt(era5.elev)} m` : ''}
          </p>
          <h2 className="drawer-title">{mun.n}</h2>
          <p className="drawer-coords">
            {format1(Math.abs(mun.lat))}°{mun.lat < 0 ? 'S' : 'N'}, {format1(Math.abs(mun.lon))}°O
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
          <button type="button" className="icon-btn" onClick={handleDownloadCsv} title="Baixar série 1981–2025 em CSV">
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

        {/* Plain-language historical summary */}
        <p className="verdict-prose">{buildVerdictText(mun, era5)}</p>

        {era5Error && (
          <p className="error-note">
            Não foi possível carregar a série térmica NASA POWER agora ({era5Error}). Os dados de chuva CHIRPS v3.0
            (1981–2025) abaixo permanecem disponíveis.
          </p>
        )}

        {/* 4 Core Typographic Metrics */}
        <div className="metrics-grid">
          <div className="metric-cell">
            <span className="metric-label">Temperatura média</span>
            <strong className="metric-value">{format1(mun.tm)} °C</strong>
            <span className="metric-sub">
              <span>{formatSigned2(mun.ttr)} °C/déc.</span>
              <span>{formatPValue(mun.tpv)}</span>
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Calor (≥ 32 °C)</span>
            <strong className="metric-value">{format1(mun.h32r)} d/ano</strong>
            <span className="metric-sub">
              <span>era {format1(mun.h32e)} (1981–95)</span>
              <span>Reg. térmica {formatInt(mun.ts)}/100</span>
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Chuva anual</span>
            <strong className="metric-value">{formatInt(mun.pa)} mm</strong>
            <span className="metric-sub">
              <span>{formatSigned1(mun.tr)}%/déc.</span>
              <span>CV {format1(mun.cv)}%</span>
            </span>
          </div>

          <div className="metric-cell">
            <span className="metric-label">Sazonalidade & extremos</span>
            <strong className="metric-value">
              {mun.dry} {mun.dry === 1 ? 'mês seco' : 'meses secos'}
            </strong>
            <span className="metric-sub">
              <span>Reg. chuva {formatInt(mun.st)}/100</span>
              <span>IS {format1(mun.si)} · Rx1d {formatInt(mun.rx1)} mm</span>
            </span>
          </div>
        </div>

        {/* Climograph (1981-2025) */}
        <Climograph chirps={chirps} era5={era5} loadingEra5={loadingEra5} />

        {/* 45-year Annual Evolution */}
        <TrendChart mun={mun} chirps={chirps} era5={era5} loadingEra5={loadingEra5} />

        {/* Side-by-side comparison table if another city is pinned */}
        {showCompareTable && (
          <section className="compare-block">
            <div className="compare-head">
              <h3>Comparação direta (1981–2025)</h3>
              <button type="button" className="text-btn" onClick={onClearCompare}>
                Limpar
              </button>
            </div>
            <table className="compare-table">
              <thead>
                <tr>
                  <th>Indicador</th>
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
                  <td>Temp. média</td>
                  <td>{compareEra5 ? `${format1(compareEra5.tm)} °C` : '—'}</td>
                  <td>{era5 ? `${format1(era5.tm)} °C` : '…'}</td>
                </tr>
                <tr>
                  <td>Aquecimento</td>
                  <td>{compareEra5 ? `${formatSigned2(compareEra5.ttr)} °C/déc.` : '—'}</td>
                  <td>{era5 ? `${formatSigned2(era5.ttr)} °C/déc.` : '…'}</td>
                </tr>
                <tr>
                  <td>Dias ≥ 32 °C (11–25)</td>
                  <td>{compareEra5 ? `${format1(compareEra5.h32r)} d/ano` : '—'}</td>
                  <td>{era5 ? `${format1(era5.h32r)} d/ano` : '…'}</td>
                </tr>
                <tr>
                  <td>Amplitude sazonal</td>
                  <td>{compareEra5 ? `${format1(compareEra5.amp)} °C` : '—'}</td>
                  <td>{era5 ? `${format1(era5.amp)} °C` : '…'}</td>
                </tr>
                <tr>
                  <td>Chuva anual</td>
                  <td>{formatInt(compareMun.pa)} mm</td>
                  <td>{formatInt(mun.pa)} mm</td>
                </tr>
                <tr>
                  <td>Tend. chuva</td>
                  <td>{formatSigned1(compareMun.tr)}%/déc.</td>
                  <td>{formatSigned1(mun.tr)}%/déc.</td>
                </tr>
                <tr>
                  <td>Variabilidade (CV)</td>
                  <td>{format1(compareMun.cv)}%</td>
                  <td>{format1(mun.cv)}%</td>
                </tr>
                <tr>
                  <td>Meses secos (&lt;60 mm)</td>
                  <td>{compareMun.dry}</td>
                  <td>{mun.dry}</td>
                </tr>
                <tr>
                  <td>Máx. diário mediano</td>
                  <td>{compareEra5 ? `${formatInt(compareEra5.rx1)} mm` : '—'}</td>
                  <td>{era5 ? `${formatInt(era5.rx1)} mm` : '…'}</td>
                </tr>
                <tr>
                  <td>Reg. térmica / chuva</td>
                  <td>
                    {formatInt(compareMun.ts)} / {formatInt(compareMun.st)}
                  </td>
                  <td>
                    {formatInt(mun.ts)} / {formatInt(mun.st)}
                  </td>
                </tr>
                <tr>
                  <td>Altitude</td>
                  <td>{compareEra5?.elev != null ? `${formatInt(compareEra5.elev)} m` : '—'}</td>
                  <td>{era5?.elev != null ? `${formatInt(era5.elev)} m` : '—'}</td>
                </tr>
              </tbody>
            </table>
          </section>
        )}

        {/* Transparent methodology & caveats */}
        <footer className="method-footer">
          <button
            type="button"
            className="method-toggle"
            onClick={() => setShowMethod((v) => !v)}
            aria-expanded={showMethod}
          >
            <span>Fontes, metodologia e limites</span>
            {showMethod ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          {showMethod && (
            <div className="method-body">
              <p>
                <strong>Precipitação (1981–2025):</strong> CHIRPS v3.0 mensal (UC Santa Barbara, 0,05° ≈ 5,5 km),
                agregado pela média espacial 3×3 (~15 km) centrada no centroide municipal do IBGE (45 anos completos).
              </p>
              <p>
                <strong>Temperatura e extremos diários (1981–presente):</strong> reanálise NASA POWER (MERRA-2 /
                GEOS-IT, grade 0,5° ≈ 50 km). Tendências calculadas por inclinação não-paramétrica de Theil-Sen e teste
                bilateral de Mann-Kendall sobre os 45 anos completos (1981–2025); dados parciais de 2026 são exibidos
                separadamente. Em cidades serranas, microclimas locais podem ser mais amenos que a média da célula de
                0,5°.
              </p>
              <p>
                <strong>Limite importante:</strong> estabilidade histórica (1981–2025) mostra onde o clima foi mais
                sutil até hoje, mas não substitui projeções futuras (CMIP6) nem mapeamentos locais de inundação,
                deslizamento ou ilha de calor urbana.
              </p>
            </div>
          )}
        </footer>
      </div>
    </aside>
  );
}
