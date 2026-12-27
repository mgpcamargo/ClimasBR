import { useMemo, useState } from 'react';
import type { ChirpsSeries, Era5Climatology, MunicipalitySummary } from '../types';
import {
  YEARS,
  format1,
  formatInt,
  formatPValue,
  formatSigned1,
  formatSigned2,
  theilSen,
} from '../lib/stats';

type SeriesMode = 'temp' | 'hot32' | 'rain';

interface Props {
  mun: MunicipalitySummary;
  chirps: ChirpsSeries | null;
  era5: Era5Climatology | null;
  loadingEra5: boolean;
}

export function TrendChart({ mun, chirps, era5, loadingEra5 }: Props) {
  const [mode, setMode] = useState<SeriesMode>('temp');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const effectiveMode: SeriesMode = !era5 && mode !== 'rain' ? 'rain' : mode;

  const W = 400;
  const H = 178;
  const padL = 42;
  const padR = 14;
  const padT = 16;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const seriesData = useMemo(() => {
    if (effectiveMode === 'temp' && era5) {
      const vals = era5.ytm;
      const normal = era5.t81;
      const fit = theilSen(YEARS, vals);
      const minV = Math.floor((Math.min(...vals) - 0.5) * 2) / 2;
      const maxV = Math.ceil((Math.max(...vals) + 0.5) * 2) / 2;
      return {
        vals,
        normal,
        fit,
        minV,
        maxV,
        unit: '°C',
        trendText: `${formatSigned2(era5.ttr)} °C/déc. (${formatPValue(era5.tpv)})`,
      };
    }
    if (effectiveMode === 'hot32' && era5) {
      const vals = era5.yh32;
      const normal = era5.h32e;
      const fit = theilSen(YEARS, vals);
      const maxV = Math.max(10, Math.ceil((Math.max(...vals, 5) * 1.15) / 10) * 10);
      return {
        vals,
        normal,
        fit,
        minV: 0,
        maxV,
        unit: 'dias',
        trendText: `1981–1995: ${format1(era5.h32e)} → 2011–2025: ${format1(era5.h32r)} d/ano`,
      };
    }
    const vals = chirps?.y ?? Array(45).fill(mun.pa);
    const normal = mun.p81;
    const fit = theilSen(YEARS, vals);
    const maxV = Math.max(400, Math.ceil((Math.max(...vals, 300) * 1.1) / 200) * 200);
    return {
      vals,
      normal,
      fit,
      minV: 0,
      maxV,
      unit: 'mm',
      trendText: `${formatSigned1(mun.tr)}%/déc. (${formatPValue(mun.pv)})`,
    };
  }, [effectiveMode, era5, chirps, mun]);

  const { vals, normal, fit, minV, maxV, trendText } = seriesData;
  const span = Math.max(1e-6, maxV - minV);
  const stepX = plotW / YEARS.length;
  const xAt = (i: number) => padL + (i + 0.5) * stepX;
  const yAt = (v: number) => padT + plotH - ((v - minV) / span) * plotH;

  const yTicks = [minV, minV + span / 2, maxV];
  const xTickYears = [1981, 1990, 2000, 2010, 2020, 2025];
  const active = hoverIdx;

  const linePath = vals
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`)
    .join(' ');

  const trendY0 = yAt(fit.intercept + fit.slope * 1981);
  const trendY1 = yAt(fit.intercept + fit.slope * 2025);

  return (
    <div className="chart-block">
      <div className="chart-header">
        <div>
          <h3>Série histórica (1981–2025)</h3>
          <p className="chart-sub">{trendText}</p>
        </div>
        <div className="seg-tabs" role="tablist" aria-label="Variável da série histórica">
          <button
            type="button"
            role="tab"
            aria-selected={effectiveMode === 'temp'}
            disabled={!era5}
            className={effectiveMode === 'temp' ? 'active' : ''}
            onClick={() => setMode('temp')}
          >
            Temp.
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveMode === 'hot32'}
            disabled={!era5}
            className={effectiveMode === 'hot32' ? 'active' : ''}
            onClick={() => setMode('hot32')}
          >
            ≥ 32 °C
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveMode === 'rain'}
            className={effectiveMode === 'rain' ? 'active' : ''}
            onClick={() => setMode('rain')}
          >
            Chuva
          </button>
        </div>
      </div>

      <div className="chart-readout" aria-live="polite">
        {active !== null ? (
          effectiveMode === 'temp' ? (
            <>
              <strong>{YEARS[active]}</strong>
              <span>{format1(vals[active])} °C</span>
              <span className="muted">
                ({formatSigned1(vals[active] - normal)} °C vs. normal 1981–2010)
              </span>
            </>
          ) : effectiveMode === 'hot32' ? (
            <>
              <strong>{YEARS[active]}</strong>
              <span>{formatInt(vals[active])} dias ≥ 32 °C</span>
              <span className="muted">(média 1981–1995: {format1(normal)} d/ano)</span>
            </>
          ) : (
            <>
              <strong>{YEARS[active]}</strong>
              <span>{formatInt(vals[active])} mm</span>
              <span className="muted">
                ({formatSigned1(((vals[active] - normal) / Math.max(normal, 1)) * 100)}% vs. 1981–2010)
              </span>
            </>
          )
        ) : loadingEra5 && !era5 ? (
          <span className="muted">Exibindo chuva CHIRPS v3.0 enquanto a série térmica NASA POWER carrega…</span>
        ) : (
          <span className="muted">
            Linha pontilhada: referência 1981–2010 · Reta: tendência Theil-Sen (45 anos completos)
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart-svg"
        role="img"
        aria-label="Série anual 1981 a 2025"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {yTicks.map((tv, idx) => (
          <g key={`yt-${idx}`}>
            <line x1={padL} x2={W - padR} y1={yAt(tv)} y2={yAt(tv)} className="grid-line" />
            <text x={padL - 5} y={yAt(tv) + 3} textAnchor="end" className="axis-label">
              {effectiveMode === 'temp' ? `${format1(tv)}°` : formatInt(tv)}
            </text>
          </g>
        ))}

        {/* Reference baseline line */}
        <line
          x1={padL}
          x2={W - padR}
          y1={yAt(normal)}
          y2={yAt(normal)}
          stroke="#6b7075"
          strokeWidth={1}
          strokeDasharray="3,3"
        />

        {/* Bars or Line */}
        {effectiveMode === 'temp' ? (
          <>
            <path d={linePath} fill="none" stroke="#a6361b" strokeWidth={1.65} />
            <line
              x1={xAt(0)}
              x2={xAt(44)}
              y1={trendY0}
              y2={trendY1}
              stroke="#1f2428"
              strokeWidth={1.25}
              strokeDasharray="5,3"
            />
            {active !== null && (
              <circle cx={xAt(active)} cy={yAt(vals[active])} r={3.5} fill="#a6361b" stroke="#fff" strokeWidth={1.3} />
            )}
          </>
        ) : effectiveMode === 'hot32' ? (
          <>
            {vals.map((v, i) => {
              const bw = Math.max(2, stepX * 0.72);
              const by = yAt(v);
              const bh = Math.max(0, padT + plotH - by);
              const isHover = active === i;
              return (
                <rect
                  key={YEARS[i]}
                  x={xAt(i) - bw / 2}
                  y={by}
                  width={bw}
                  height={bh}
                  rx={1}
                  fill={isHover ? '#8a2310' : '#cc6844'}
                  fillOpacity={isHover ? 1 : 0.8}
                />
              );
            })}
          </>
        ) : (
          <>
            {vals.map((v, i) => {
              const bw = Math.max(2, stepX * 0.72);
              const by = yAt(v);
              const bh = Math.max(0, padT + plotH - by);
              const above = v >= normal;
              const isHover = active === i;
              return (
                <rect
                  key={YEARS[i]}
                  x={xAt(i) - bw / 2}
                  y={by}
                  width={bw}
                  height={bh}
                  rx={1}
                  fill={above ? (isHover ? '#1c635c' : '#58a39b') : isHover ? '#945318' : '#cfa062'}
                  fillOpacity={isHover ? 1 : 0.82}
                />
              );
            })}
            <line
              x1={xAt(0)}
              x2={xAt(44)}
              y1={trendY0}
              y2={trendY1}
              stroke="#1f2428"
              strokeWidth={1.25}
              strokeDasharray="5,3"
            />
          </>
        )}

        {/* X axis years */}
        {xTickYears.map((yr) => {
          const i = yr - 1981;
          return (
            <text key={yr} x={xAt(i)} y={H - 6} textAnchor="middle" className="axis-label">
              {yr}
            </text>
          );
        })}

        {/* Hover capture strips */}
        {YEARS.map((yr, i) => (
          <rect
            key={`hit-${yr}`}
            x={padL + i * stepX}
            y={padT}
            width={stepX}
            height={plotH + padB}
            fill="transparent"
            onMouseEnter={() => setHoverIdx(i)}
          />
        ))}
      </svg>

      {era5?.ytd2026 && effectiveMode !== 'rain' && (
        <p className="ytd-note">
          2026 parcial (até {era5.ytd2026.endDate.split('-').reverse().join('/')}, fora das tendências anuais): média{' '}
          <strong>{format1(era5.ytd2026.tmean)} °C</strong> ·{' '}
          <strong>{formatInt(era5.ytd2026.hot32)} dias ≥ 32 °C</strong>.
        </p>
      )}
    </div>
  );
}
