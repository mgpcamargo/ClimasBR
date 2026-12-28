import type { MunicipalityMonthly, MunicipalitySummary, ObservedStation } from '../types';
import type { ComputedMunMetrics, ComputedStationMetrics } from './windowStats';

export const YEARS = Array.from({ length: 45 }, (_, i) => 1981 + i);
export const MONTHS_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const fmt0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const fmt1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatInt = (v: number): string => fmt0.format(Math.round(v));
export const format1 = (v: number): string => fmt1.format(v);
export const format2 = (v: number): string => fmt2.format(v);
export const formatSigned1 = (v: number): string =>
  v >= 0 ? `+${fmt1.format(v)}` : `\u2212${fmt1.format(Math.abs(v))}`;
export const formatSigned2 = (v: number): string =>
  v >= 0 ? `+${fmt2.format(v)}` : `\u2212${fmt2.format(Math.abs(v))}`;

export function formatPValue(p: number): string {
  if (p < 0.001) return 'p < 0,001';
  if (p < 0.01) return 'p < 0,01';
  if (p < 0.05) return `p = ${fmt2.format(p)}`;
  return `p = ${fmt2.format(p)}, n.s.`;
}

export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function buildGridVerdictText(
  mun: MunicipalitySummary,
  dyn: ComputedMunMetrics,
  pValTemp: number | null,
  pValRain: number | null,
  y0: number,
  y1: number
): string {
  const span = y1 - y0 + 1;
  const tempTrend =
    dyn.ttr !== null && pValTemp !== null
      ? pValTemp < 0.05
        ? `, com tendência de ${formatSigned2(dyn.ttr)} °C/década (${formatPValue(pValTemp)})`
        : `, sem tendência térmica significativa (${formatSigned2(dyn.ttr)} °C/década, ${formatPValue(pValTemp)})`
      : '';

  const rainTrend =
    dyn.tr !== null && pValRain !== null
      ? pValRain < 0.05
        ? dyn.tr < 0
          ? `, tendência de queda nas chuvas (${formatSigned1(dyn.tr)}%/década, ${formatPValue(pValRain)})`
          : `, tendência de aumento nas chuvas (${formatSigned1(dyn.tr)}%/década, ${formatPValue(pValRain)})`
        : `, sem tendência significativa nas chuvas (${formatSigned1(dyn.tr)}%/década, ${formatPValue(pValRain)})`
      : '';

  const hotLine =
    span >= 12
      ? `Os dias com máxima ≥ 32 °C foram em média ${format1(dyn.h32)}/ano (passando de ${format1(dyn.h32First)} para ${format1(dyn.h32Last)}/ano entre o início e o fim da janela).`
      : `Registrou média de ${format1(dyn.h32)} dias/ano com máxima ≥ 32 °C.`;

  return `Entre ${y0} e ${y1} (${span} anos), a sede de ${mun.n} (${mun.uf}) registrou temperatura média de ${format1(dyn.tm)} °C (BR-DWGD 0,1°)${tempTrend} e chuva média de ${formatInt(dyn.pa)} mm/ano (CHIRPS v3.0)${rainTrend}. ${hotLine}`;
}

export function buildStationVerdictText(
  mun: MunicipalitySummary,
  stn: ObservedStation,
  dynStn: ComputedStationMetrics | null,
  distKm: number | null,
  y0: number,
  y1: number
): string {
  const altPart = stn.alt != null ? `, ${formatInt(stn.alt)} m` : '';
  const wherePart =
    distKm != null && distKm > 15
      ? `Na estação observada ${stn.nm} (cód. ${stn.id}${altPart}, a ${format1(distKm)} km de ${mun.n})`
      : `Na estação observada ${stn.nm} (cód. ${stn.id}${altPart})`;

  if (!dynStn) {
    return `${wherePart}, não há anos completos suficientes (≥ 50% de cobertura) dentro da janela ${y0}–${y1} para calcular climatologia confiável. Amplie ou ajuste o período no controle deslizante.`;
  }

  const trendPart =
    dynStn.hasTrend && dynStn.ttr !== null && dynStn.tpv !== null
      ? dynStn.tpv < 0.05
        ? `, com tendência observada de ${formatSigned2(dynStn.ttr)} °C/década (${formatPValue(dynStn.tpv)})`
        : `, sem tendência significativa (${formatSigned2(dynStn.ttr)} °C/década, ${formatPValue(dynStn.tpv)})`
      : '';

  return `${wherePart}, nos ${dynStn.ny} anos completos observados entre ${dynStn.y0} e ${dynStn.y1}, a temperatura média foi de ${format1(dynStn.tm)} °C${trendPart}, com média de ${format1(dynStn.h32)} dias/ano ≥ 32 °C (${format1(dynStn.h35)} dias/ano ≥ 35 °C).`;
}

export function buildCityCsv(
  mun: MunicipalitySummary,
  monthly: MunicipalityMonthly | null,
  annual: { rain: number[]; tmean: number[]; h32: number[]; rx1: number[] },
  stn: ObservedStation | null,
  y0: number,
  y1: number
): string {
  const lines: string[] = [
    `# ClimasBR v2 — Climatologia Historica (${y0}-${y1})`,
    `# Municipio: ${mun.n} (${mun.uf}) | IBGE: ${mun.id} | Sede: ${mun.lat}, ${mun.lon}`,
    `# Grade: BR-DWGD v3.2.4 (0.1 deg, 1981-2025) + CHIRPS v3.0 (0.05 deg, 1981-2025)`,
    stn ? `# Estacao observada selecionada: ${stn.id} (${stn.nm}, ${stn.alt ?? 'n/a'} m)` : '# Estacao observada: nenhuma selecionada',
    '',
    'secao,periodo,chuva_chirps_mm,tmean_brdwgd_c,dias32_brdwgd,rx1day_brdwgd_mm,tmean_estacao_c,dias32_estacao',
  ];

  if (monthly) {
    for (let m = 0; m < 12; m++) {
      lines.push(
        `climatologia_mensal_1981_2025,${MONTHS_PT[m]},${monthly.pm[m]},${monthly.mtm[m]},,,${stn ? stn.mtm[m] : ''},`
      );
    }
  }

  const stnMap = new Map<number, { tm: number; h32: number }>();
  if (stn) {
    for (let i = 0; i < stn.yrs.length; i++) {
      stnMap.set(stn.yrs[i], { tm: stn.ytm[i], h32: stn.yh32[i] });
    }
  }

  for (let i = 0; i < YEARS.length; i++) {
    const yr = YEARS[i];
    if (yr < y0 || yr > y1) continue;
    const o = stnMap.get(yr);
    lines.push(
      `serie_anual,${yr},${annual.rain[i]},${annual.tmean[i]},${annual.h32[i]},${annual.rx1[i]},${o ? o.tm : ''},${o ? o.h32 : ''}`
    );
  }

  return lines.join('\n');
}
