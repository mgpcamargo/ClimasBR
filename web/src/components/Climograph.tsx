import { useState } from 'react';
import type { ChirpsSeries, Era5Climatology } from '../types';
import { MONTHS_PT, format1 } from '../lib/stats';

interface Props {
  chirps: ChirpsSeries | null;
  era5: Era5Climatology | null;
  loadingEra5: boolean;
}

export function Climograph({ chirps, era5, loadingEra5 }: Props) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const W = 400;
  const H = 205;
  const padL = 38;
  const padR = 36;
  const padT = 22;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const precip = chirps?.m ?? Array(12).fill(0);
  const maxP = Math.max(120, Math.ceil((Math.max(...precip, 100) * 1.15) / 50) * 50);

  const allTemps = era5 ? [...era5.mtn, ...era5.mtx] : [10, 35];
  const minT = Math.floor((Math.min(...allTemps) - 2) / 5) * 5;
  const maxT = Math.ceil((Math.max(...allTemps) + 2) / 5) * 5;
  const spanT = Math.max(10, maxT - minT);

  const colW = plotW / 12;
  const xCenter = (i: number) => padL + (i + 0.5) * colW;
  const yP = (v: number) => padT + plotH - (v / maxP) * plotH;
  const yT = (v: number) => padT + plotH - ((v - minT) / spanT) * plotH;

  const buildPath = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? 'M' : 'L'}${xCenter(i).toFixed(1)},${yT(v).toFixed(1)}`).join(' ');

  const bandPath = era5
    ? [
        ...era5.mtx.map((v, i) => `${i === 0 ? 'M' : 'L'}${xCenter(i).toFixed(1)},${yT(v).toFixed(1)}`),
        ...[...era5.mtn]
          .reverse()
          .map((v, k) => `L${xCenter(11 - k).toFixed(1)},${yT(v).toFixed(1)}`),
        'Z',
      ].join(' ')
    : '';

  const pTicks = [0, maxP / 2, maxP];
  const tTicks = [minT, minT + spanT / 2, maxT];
  const active = hoverIdx;

  return (
    <div className="chart-block">
      <div className="chart-header">
        <div>
          <h3>Climograma médio (1981–2025)</h3>
          <p className="chart-sub">Chuva mensal (CHIRPS v3.0) e temperatura (NASA POWER / MERRA-2)</p>
        </div>
        {loadingEra5 && !era5 && <span className="inline-status">Carregando temperatura…</span>}
      </div>

      <div className="chart-readout" aria-live="polite">
        {active !== null ? (
          <>
            <strong>{MONTHS_PT[active]}</strong>
            <span>Chuva {format1(precip[active])} mm</span>
            {era5 && (
              <>
                <span>Tméd {format1(era5.mtm[active])} °C</span>
                <span className="muted">
                  ({format1(era5.mtn[active])}–{format1(era5.mtx[active])} °C)
                </span>
              </>
            )}
          </>
        ) : (
          <span className="muted">Passe o cursor sobre os meses para ver os valores exatos</span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart-svg"
        role="img"
        aria-label="Climograma mensal 1981-2025"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal gridlines */}
        {pTicks.map((tv) => (
          <g key={`pg-${tv}`}>
            <line x1={padL} x2={W - padR} y1={yP(tv)} y2={yP(tv)} className="grid-line" />
            <text x={padL - 5} y={yP(tv) + 3} textAnchor="end" className="axis-label axis-p">
              {Math.round(tv)}
            </text>
          </g>
        ))}

        {/* Right temperature axis labels */}
        {era5 &&
          tTicks.map((tv) => (
            <text key={`tg-${tv}`} x={W - padR + 5} y={yT(tv) + 3} textAnchor="start" className="axis-label axis-t">
              {Math.round(tv)}°
            </text>
          ))}

        {/* Axis unit headers */}
        <text x={padL - 5} y={9} textAnchor="end" className="axis-unit axis-p">
          mm
        </text>
        {era5 && (
          <text x={W - padR + 5} y={9} textAnchor="start" className="axis-unit axis-t">
            °C
          </text>
        )}

        {/* Precipitation bars */}
        {precip.map((v, i) => {
          const barW = colW * 0.62;
          const bx = xCenter(i) - barW / 2;
          const by = yP(v);
          const bh = Math.max(0, padT + plotH - by);
          const isHot = active === i;
          return (
            <rect
              key={`bar-${i}`}
              x={bx}
              y={by}
              width={barW}
              height={bh}
              rx={1.5}
              fill={isHot ? '#2e6f7e' : '#74a8b5'}
              fillOpacity={isHot ? 0.95 : 0.72}
            />
          );
        })}

        {/* ERA5-Land temperature band & lines */}
        {era5 && (
          <>
            <path d={bandPath} fill="#c65d3b" fillOpacity={0.13} />
            <path d={buildPath(era5.mtx)} fill="none" stroke="#c65d3b" strokeWidth={1.1} strokeDasharray="3,2.5" />
            <path d={buildPath(era5.mtn)} fill="none" stroke="#d48c55" strokeWidth={1.1} strokeDasharray="3,2.5" />
            <path d={buildPath(era5.mtm)} fill="none" stroke="#a6361b" strokeWidth={2.1} />
            {active !== null && (
              <circle cx={xCenter(active)} cy={yT(era5.mtm[active])} r={3.6} fill="#a6361b" stroke="#fff" strokeWidth={1.3} />
            )}
          </>
        )}

        {/* Month labels + invisible pointer capture columns */}
        {MONTHS_PT.map((label, i) => (
          <g key={label}>
            <text
              x={xCenter(i)}
              y={H - 7}
              textAnchor="middle"
              className={`axis-label ${active === i ? 'axis-active' : ''}`}
            >
              {label}
            </text>
            <rect
              x={padL + i * colW}
              y={padT}
              width={colW}
              height={plotH + padB}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
            />
          </g>
        ))}
      </svg>

      <div className="chart-legend">
        <span>
          <i className="swatch swatch-rain" /> Chuva mensal (mm)
        </span>
        {era5 && (
          <>
            <span>
              <i className="swatch swatch-tmean" /> T média (°C)
            </span>
            <span>
              <i className="swatch swatch-trange" /> Faixa T mín–T máx
            </span>
          </>
        )}
      </div>
    </div>
  );
}
