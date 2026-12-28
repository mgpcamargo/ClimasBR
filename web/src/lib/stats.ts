import type { MunicipalityMonthly, MunicipalitySummary, ObservedStation } from '../types';
import type { ComputedMunRain, ComputedStationMetrics, ComputedTopo3dMetrics } from './windowStats';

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

export function buildRainOnlyVerdictText(
  mun: MunicipalitySummary,
  dynRain: ComputedMunRain,
  pValRain: number | null,
  y0: number,
  y1: number
): string {
  const span = y1 - y0 + 1;
  const rainTrend =
    dynRain.tr !== null && pValRain !== null
      ? pValRain < 0.05
        ? dynRain.tr < 0
          ? `, com tendência de queda (${formatSigned1(dynRain.tr)}%/década, ${formatPValue(pValRain)})`
          : `, com tendência de aumento (${formatSigned1(dynRain.tr)}%/década, ${formatPValue(pValRain)})`
        : `, sem tendência significativa (${formatSigned1(dynRain.tr)}%/década, ${formatPValue(pValRain)})`
      : '';

  const dryPart =
    mun.dry === 0
      ? 'sem meses secos (< 60 mm)'
      : `${mun.dry} ${mun.dry === 1 ? 'mês seco' : 'meses secos'} (< 60 mm)`;

  return `Entre ${y0} e ${y1} (${span} anos), a sede de ${mun.n} (${mun.uf}) registrou chuva média de ${formatInt(dynRain.pa)} mm/ano (CHIRPS v3.0)${rainTrend} e ${dryPart}. Não há termômetro real qualificado a ≤ 10,5 km nesta janela — selecione uma estação próxima acima ou alterne para a versão Grade 3D.`;
}

export function buildTopo3dVerdictText(
  mun: MunicipalitySummary,
  dynRain: ComputedMunRain,
  topo: ComputedTopo3dMetrics,
  pValTemp: number | null,
  pValRain: number | null,
  y0: number,
  y1: number
): string {
  const span = y1 - y0 + 1;
  const tempTrend =
    topo.ttr !== null && pValTemp !== null
      ? pValTemp < 0.05
        ? `, com tendência homogeneizada de ${formatSigned2(topo.ttr)} °C/década (${formatPValue(pValTemp)})`
        : `, sem tendência térmica significativa (${formatSigned2(topo.ttr)} °C/década, ${formatPValue(pValTemp)})`
      : '';

  const rainTrend =
    dynRain.tr !== null && pValRain !== null && pValRain < 0.05
      ? ` (${formatSigned1(dynRain.tr)}%/década, ${formatPValue(pValRain)})`
      : '';

  const hotLine =
    span >= 12
      ? `Estimativa de ${format1(topo.h32)} dias/ano ≥ 32 °C (passando de ${format1(topo.h32First)} para ${format1(topo.h32Last)} d/ano entre o início e o fim da janela).`
      : `Estimativa de ${format1(topo.h32)} dias/ano com máxima ≥ 32 °C.`;

  return `Na grade topográfica 3D para a sede de ${mun.n} (${mun.uf}, elev. ${formatInt(topo.elevM)} m) entre ${y0} e ${y1}, a temperatura média estimada foi de ${format1(topo.tm)} °C${tempTrend} e a chuva média foi de ${formatInt(dynRain.pa)} mm/ano (CHIRPS v3.0)${rainTrend}. ${hotLine}`;
}

export function buildStationVerdictText(
  mun: MunicipalitySummary,
  dynRain: ComputedMunRain,
  pValRain: number | null,
  stn: ObservedStation,
  dynStn: ComputedStationMetrics | null,
  distKm: number | null,
  y0: number,
  y1: number
): string {
  const altPart = stn.alt != null ? `, ${formatInt(stn.alt)} m` : '';
  const wherePart =
    distKm != null && distKm > 10.5
      ? `Na estação observada ${stn.nm} (cód. ${stn.id}${altPart}, a ${format1(distKm)} km de ${mun.n})`
      : `Na estação observada ${stn.nm} (cód. ${stn.id}${altPart})`;

  if (!dynStn) {
    return `${wherePart}, não há anos completos suficientes (≥ 50% de cobertura) dentro da janela ${y0}–${y1} para calcular climatologia térmica confiável. Ajuste o período no controle deslizante ou escolha outro termômetro.`;
  }

  const trendPart =
    dynStn.hasTrend && dynStn.ttr !== null && dynStn.tpv !== null
      ? dynStn.tpv < 0.05
        ? `, com tendência observada de ${formatSigned2(dynStn.ttr)} °C/década (${formatPValue(dynStn.tpv)})`
        : `, sem tendência térmica significativa (${formatSigned2(dynStn.ttr)} °C/década, ${formatPValue(dynStn.tpv)})`
      : '';

  const rainTrend =
    dynRain.tr !== null && pValRain !== null && pValRain < 0.05
      ? ` (${formatSigned1(dynRain.tr)}%/década, ${formatPValue(pValRain)})`
      : '';

  return `${wherePart}, nos ${dynStn.ny} anos completos observados entre ${dynStn.y0} e ${dynStn.y1}, a temperatura média foi de ${format1(dynStn.tm)} °C${trendPart}, com média de ${format1(dynStn.h32)} dias/ano ≥ 32 °C (${format1(dynStn.h35)} dias/ano ≥ 35 °C). Na sede de ${mun.n}, a chuva média foi de ${formatInt(dynRain.pa)} mm/ano (CHIRPS v3.0)${rainTrend}.`;
}

export function buildCityCsv(
  mun: MunicipalitySummary,
  monthly: MunicipalityMonthly | null,
  rainAnnual: number[],
  stn: ObservedStation | null,
  topoAnnual: { tmean: number[]; h32: number[] } | null,
  y0: number,
  y1: number
): string {
  const lines: string[] = [
    `# ClimasBR — Climatologia Historica (${y0}-${y1})`,
    `# Municipio: ${mun.n} (${mun.uf}) | IBGE: ${mun.id} | Sede: ${mun.lat}, ${mun.lon}`,
    topoAnnual
      ? '# Modo: Grade topografica 3D homogeneizada (DEM 270 m + 902 estacoes) + CHIRPS v3.0'
      : '# Modo: Estritamente termometros reais (zero interpolacao) + CHIRPS v3.0',
    stn
      ? `# Estacao observada selecionada: ${stn.id} (${stn.nm}, ${stn.alt ?? 'n/a'} m)`
      : '# Estacao observada: nenhuma selecionada',
    '',
    topoAnnual
      ? 'secao,periodo,chuva_chirps_mm,tmean_grade3d_c,dias32_grade3d,tmean_estacao_c,dias32_estacao'
      : 'secao,periodo,chuva_chirps_mm,tmean_estacao_c,tmax_estacao_c,tmin_estacao_c,dias32_estacao,dias35_estacao',
  ];

  if (monthly) {
    for (let m = 0; m < 12; m++) {
      if (topoAnnual) {
        lines.push(`climatologia_mensal,${MONTHS_PT[m]},${monthly.pm[m]},,,${stn ? stn.mtm[m] : ''},`);
      } else {
        lines.push(
          `climatologia_mensal,${MONTHS_PT[m]},${monthly.pm[m]},${stn ? stn.mtm[m] : ''},${stn ? stn.mtx[m] : ''},${stn ? stn.mtn[m] : ''},,`
        );
      }
    }
  }

  const stnMap = new Map<number, { tm: number; tx: number; tn: number; h32: number; h35: number }>();
  if (stn) {
    for (let i = 0; i < stn.yrs.length; i++) {
      stnMap.set(stn.yrs[i], {
        tm: stn.ytm[i],
        tx: stn.ytx[i],
        tn: stn.ytn[i],
        h32: stn.yh32[i],
        h35: stn.yh35[i],
      });
    }
  }

  for (let i = 0; i < YEARS.length; i++) {
    const yr = YEARS[i];
    if (yr < y0 || yr > y1) continue;
    const o = stnMap.get(yr);
    if (topoAnnual) {
      lines.push(
        `serie_anual,${yr},${rainAnnual[i]},${topoAnnual.tmean[i]},${topoAnnual.h32[i]},${o ? o.tm : ''},${o ? o.h32 : ''}`
      );
    } else {
      lines.push(
        `serie_anual,${yr},${rainAnnual[i]},${o ? o.tm : ''},${o ? o.tx : ''},${o ? o.tn : ''},${o ? o.h32 : ''},${o ? o.h35 : ''}`
      );
    }
  }

  return lines.join('\n');
}
