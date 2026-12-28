import { useMemo, useState } from 'react';
import type { MunicipalitySummary, ObservedStation } from '../types';
import type { ComputedMunRain, ComputedStationMetrics, ComputedTopo3dMetrics } from '../lib/windowStats';
import { exactTheilSenXY } from '../lib/windowStats';
import {
  YEARS,
  format1,
  formatInt,
  formatPValue,
  formatSigned1,
  formatSigned2,
} from '../lib/stats';

type SeriesMode = 'hot32' | 'temp' | 'rain';

interface Props {
  mun: MunicipalitySummary;
  dynRain: ComputedMunRain;
  rainAnnual: number[];
  topo3d: ComputedTopo3dMetrics | null;
  topo3dAnnual: { tmean: number[]; h32: number[] } | null;
  activeStation: ObservedStation | null;
  dynStation: ComputedStationMetrics | null;
  pValTemp: number | null;
  pValRain: number | null;
  startYear: number;
  endYear: number;
}

export function TrendChart({
  mun,
  dynRain,
  rainAnnual,
  topo3d,
  topo3dAnnual,
  activeStation,
  dynStation,
  pValTemp,
  pValRain,
  startYear,
  endYear,
}: Props) {
  const [mode, setMode] = useState<SeriesMode>('hot32');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const hasThermalSeries = Boolean(activeStation || (topo3d && topo3dAnnual));
  const effectiveMode: SeriesMode = !hasThermalSeries && mode !== 'rain' ? 'rain' : mode;

  const W = 400;
  const H = 180;
  const padL = 42;
  const padR = 14;
  const padT = 16;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const seriesData = useMemo(() => {
    const span = endYear - startYear + 1;

    if (activeStation && effectiveMode !== 'rain') {
      const mapYr = new Map<number, number>();
      for (let i = 0; i < activeStation.yrs.length; i++) {
        mapYr.set(activeStation.yrs[i], effectiveMode === 'temp' ? activeStation.ytm[i] : activeStation.yh32[i]);
      }
      const vals: (number | null)[] = YEARS.map((y) => (mapYr.has(y) ? mapYr.get(y)! : null));
      const finite = vals.filter((v): v is number => v !== null);
      const inWinX: number[] = [];
      const inWinY: number[] = [];
      for (let i = 0; i < YEARS.length; i++) {
        const y = YEARS[i];
        const v = vals[i];
        if (y >= startYear && y <= endYear && v !== null) {
          inWinX.push(y);
          inWinY.push(v);
        }
      }

      if (effectiveMode === 'temp') {
        const minV = finite.length ? Math.floor((Math.min(...finite) - 0.5) * 2) / 2 : 10;
        const maxV = finite.length ? Math.ceil((Math.max(...finite) + 0.5) * 2) / 2 : 30;
        const fit = dynStation?.hasTrend && inWinX.length >= 5 ? exactTheilSenXY(inWinX, inWinY) : null;
        const meanInWin = inWinY.length ? inWinY.reduce((a, b) => a + b, 0) / inWinY.length : minV;
        const trendText =
          dynStation?.hasTrend && dynStation.ttr !== null && dynStation.tpv !== null
            ? `${formatSigned2(dynStation.ttr)} °C/déc. (${formatPValue(dynStation.tpv)}) · ${dynStation.ny} anos obs.`
            : dynStation
              ? `${dynStation.ny} anos obs. (${dynStation.y0}–${dynStation.y1}) · sem tendência na janela`
              : `Estação sem cobertura suficiente em ${startYear}–${endYear}`;
        return {
          vals,
          normal: meanInWin,
          fit,
          fitStart: inWinX[0] ?? startYear,
          fitEnd: inWinX[inWinX.length - 1] ?? endYear,
          minV,
          maxV,
          trendText,
        };
      }

      const maxV = Math.max(10, Math.ceil((Math.max(...finite, 5) * 1.15) / 10) * 10);
      const trendText = dynStation
        ? `Média em ${startYear}–${endYear}: ${format1(dynStation.h32)} d/ano (${dynStation.ny} anos obs.)`
        : `Estação sem cobertura suficiente em ${startYear}–${endYear}`;
      return {
        vals,
        normal: dynStation?.h32 ?? 0,
        fit: null,
        fitStart: startYear,
        fitEnd: endYear,
        minV: 0,
        maxV,
        trendText,
      };
    }

    const i0 = startYear - 1981;
    const i1 = endYear - 1981;
    const winXs = YEARS.slice(i0, i1 + 1);

    if (topo3d && topo3dAnnual && effectiveMode !== 'rain') {
      const raw = effectiveMode === 'temp' ? topo3dAnnual.tmean : topo3dAnnual.h32;
      const winYs = raw.slice(i0, i1 + 1);
      if (effectiveMode === 'temp') {
        const minV = Math.floor((Math.min(...raw) - 0.5) * 2) / 2;
        const maxV = Math.ceil((Math.max(...raw) + 0.5) * 2) / 2;
        const fit = span >= 10 ? exactTheilSenXY(winXs, winYs) : null;
        const trendText =
          topo3d.ttr !== null && pValTemp !== null
            ? `${formatSigned2(topo3d.ttr)} °C/déc. (${formatPValue(pValTemp)}) · Grade 3D`
            : `Média em ${startYear}–${endYear}: ${format1(topo3d.tm)} °C (Grade 3D)`;
        return {
          vals: raw as (number | null)[],
          normal: topo3d.tm,
          fit,
          fitStart: startYear,
          fitEnd: endYear,
          minV,
          maxV,
          trendText,
        };
      }
      const maxV = Math.max(10, Math.ceil((Math.max(...raw, 5) * 1.15) / 10) * 10);
      const trendText =
        span >= 12
          ? `Grade 3D (${startYear}–${endYear}): ${format1(topo3d.h32)} d/ano (${format1(topo3d.h32First)} → ${format1(topo3d.h32Last)})`
          : `Grade 3D (${startYear}–${endYear}): ${format1(topo3d.h32)} d/ano`;
      return {
        vals: raw as (number | null)[],
        normal: topo3d.h32,
        fit: null,
        fitStart: startYear,
        fitEnd: endYear,
        minV: 0,
        maxV,
        trendText,
      };
    }

    const winYs = rainAnnual.slice(i0, i1 + 1);
    const maxV = Math.max(400, Math.ceil((Math.max(...rainAnnual, 300) * 1.1) / 200) * 200);
    const fit = span >= 10 ? exactTheilSenXY(winXs, winYs) : null;
    const trendText =
      dynRain.tr !== null && pValRain !== null
        ? `${formatSigned1(dynRain.tr)}%/déc. (${formatPValue(pValRain)}) · ${startYear}–${endYear}`
        : `Média em ${startYear}–${endYear}: ${formatInt(dynRain.pa)} mm/ano`;
    return {
      vals: rainAnnual as (number | null)[],
      normal: mun.p81,
      fit,
      fitStart: startYear,
      fitEnd: endYear,
      minV: 0,
      maxV,
      trendText,
    };
  }, [effectiveMode, activeStation, dynStation, topo3d, topo3dAnnual, rainAnnual, mun, dynRain, pValTemp, pValRain, startYear, endYear]);

  const { vals, normal, fit, fitStart, fitEnd, minV, maxV, trendText } = seriesData;
  const span = Math.max(1e-6, maxV - minV);
  const stepX = plotW / YEARS.length;
  const xAt = (i: number) => padL + (i + 0.5) * stepX;
  const yAt = (v: number) => padT + plotH - ((v - minV) / span) * plotH;

  const yTicks = [minV, minV + span / 2, maxV];
  const xTickYears = [1981, 1990, 2000, 2010, 2020, 2025];
  const active = hoverIdx;
  const activeVal = active !== null ? vals[active] : null;

  const winX0 = padL + (startYear - 1981) * stepX;
  const winW = (endYear - startYear + 1) * stepX;

  const tempSegments = useMemo(() => {
    if (effectiveMode !== 'temp') return [];
    const segs: string[] = [];
    let cur: string[] = [];
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i];
      if (v !== null) {
        cur.push(`${cur.length === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
      } else if (cur.length > 0) {
        segs.push(cur.join(' '));
        cur = [];
      }
    }
    if (cur.length > 0) segs.push(cur.join(' '));
    return segs;
  }, [effectiveMode, vals, minV, maxV]);

  return (
    <div className="chart-block">
      <div className="chart-header">
        <div>
          <h3>Série anual (1981–2025)</h3>
          <p className="chart-sub">{trendText}</p>
        </div>
        <div className="seg-tabs" role="tablist" aria-label="Variável da série histórica">
          <button
            type="button"
            role="tab"
            disabled={!hasThermalSeries}
            title={!hasThermalSeries ? 'Selecione uma estação observada para ver a série térmica' : undefined}
            aria-selected={effectiveMode === 'hot32'}
            className={effectiveMode === 'hot32' ? 'active' : ''}
            onClick={() => setMode('hot32')}
          >
            ≥ 32 °C
          </button>
          <button
            type="button"
            role="tab"
            disabled={!hasThermalSeries}
            title={!hasThermalSeries ? 'Selecione uma estação observada para ver a série térmica' : undefined}
            aria-selected={effectiveMode === 'temp'}
            className={effectiveMode === 'temp' ? 'active' : ''}
            onClick={() => setMode('temp')}
          >
            Temp.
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
          activeVal === null ? (
            <>
              <strong>{YEARS[active]}</strong>
              <span className="muted">Sem ano completo na estação</span>
            </>
          ) : effectiveMode === 'temp' ? (
            <>
              <strong>{YEARS[active]}</strong>
              <span>{format1(activeVal)} °C</span>
              <span className="muted">({formatSigned1(activeVal - normal)} °C vs. ref.)</span>
            </>
          ) : effectiveMode === 'hot32' ? (
            <>
              <strong>{YEARS[active]}</strong>
              <span>{formatInt(activeVal)} dias ≥ 32 °C</span>
            </>
          ) : (
            <>
              <strong>{YEARS[active]}</strong>
              <span>{formatInt(activeVal)} mm</span>
              <span className="muted">
                ({formatSigned1(((activeVal - normal) / Math.max(normal, 1)) * 100)}% vs. 1981–2010)
              </span>
            </>
          )
        ) : (
          <span className="muted">
            Faixa destacada: janela ativa ({startYear}–{endYear}) · reta tracejada: tendência Theil-Sen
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
        {(startYear > 1981 || endYear < 2025) && (
          <rect x={winX0} y={padT} width={winW} height={plotH} fill="#1d5b4c" fillOpacity={0.07} />
        )}

        {yTicks.map((tv, idx) => (
          <g key={`yt-${idx}`}>
            <line x1={padL} x2={W - padR} y1={yAt(tv)} y2={yAt(tv)} className="grid-line" />
            <text x={padL - 5} y={yAt(tv) + 3} textAnchor="end" className="axis-label">
              {effectiveMode === 'temp' ? `${format1(tv)}°` : formatInt(tv)}
            </text>
          </g>
        ))}

        <line
          x1={padL}
          x2={W - padR}
          y1={yAt(normal)}
          y2={yAt(normal)}
          stroke="#6b7075"
          strokeWidth={1}
          strokeDasharray="3,3"
        />

        {effectiveMode === 'temp' ? (
          <>
            {tempSegments.map((d, idx) => (
              <path key={idx} d={d} fill="none" stroke="#a6361b" strokeWidth={1.5} strokeOpacity={0.85} />
            ))}
            {vals.map((v, i) => {
              if (v === null) return null;
              const inWin = YEARS[i] >= startYear && YEARS[i] <= endYear;
              return (
                <circle
                  key={YEARS[i]}
                  cx={xAt(i)}
                  cy={yAt(v)}
                  r={active === i ? 3.5 : inWin ? 1.8 : 1.2}
                  fill="#a6361b"
                  fillOpacity={inWin ? 1 : 0.3}
                  stroke={active === i ? '#fff' : 'none'}
                  strokeWidth={1.2}
                />
              );
            })}
            {fit && (
              <line
                x1={xAt(fitStart - 1981)}
                x2={xAt(fitEnd - 1981)}
                y1={yAt(fit.intercept + fit.slope * fitStart)}
                y2={yAt(fit.intercept + fit.slope * fitEnd)}
                stroke="#181a1b"
                strokeWidth={1.35}
                strokeDasharray="5,3"
              />
            )}
          </>
        ) : effectiveMode === 'hot32' ? (
          vals.map((v, i) => {
            if (v === null) return null;
            const bw = Math.max(2, stepX * 0.72);
            const by = yAt(v);
            const bh = Math.max(0, padT + plotH - by);
            const inWin = YEARS[i] >= startYear && YEARS[i] <= endYear;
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
                fillOpacity={isHover ? 1 : inWin ? 0.85 : 0.25}
              />
            );
          })
        ) : (
          <>
            {vals.map((v, i) => {
              if (v === null) return null;
              const bw = Math.max(2, stepX * 0.72);
              const by = yAt(v);
              const bh = Math.max(0, padT + plotH - by);
              const above = v >= normal;
              const inWin = YEARS[i] >= startYear && YEARS[i] <= endYear;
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
                  fillOpacity={isHover ? 1 : inWin ? 0.84 : 0.25}
                />
              );
            })}
            {fit && (
              <line
                x1={xAt(fitStart - 1981)}
                x2={xAt(fitEnd - 1981)}
                y1={yAt(fit.intercept + fit.slope * fitStart)}
                y2={yAt(fit.intercept + fit.slope * fitEnd)}
                stroke="#181a1b"
                strokeWidth={1.35}
                strokeDasharray="5,3"
              />
            )}
          </>
        )}

        {xTickYears.map((yr) => {
          const i = yr - 1981;
          return (
            <text key={yr} x={xAt(i)} y={H - 6} textAnchor="middle" className="axis-label">
              {yr}
            </text>
          );
        })}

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
    </div>
  );
}
