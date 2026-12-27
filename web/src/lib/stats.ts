import type { ChirpsSeries, Era5Climatology, MunicipalitySummary } from '../types';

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

/** Exact pairwise Theil-Sen median slope & intercept (matching scipy.stats.theilslopes). */
export function theilSen(xs: number[], ys: number[]): { slope: number; intercept: number } {
  const slopes: number[] = [];
  const n = xs.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = xs[j] - xs[i];
      if (dx !== 0) slopes.push((ys[j] - ys[i]) / dx);
    }
  }
  slopes.sort((a, b) => a - b);
  const mid = Math.floor(slopes.length / 2);
  const slope = slopes.length % 2 === 1 ? slopes[mid] : 0.5 * (slopes[mid - 1] + slopes[mid]);
  const medX = median(xs);
  const medY = median(ys);
  return { slope, intercept: medY - slope * medX };
}

export function median(arr: number[]): number {
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-a * a));
  return sign * y;
}

/** Mann-Kendall two-sided p-value (tie-corrected normal approximation for n=45). */
export function mannKendallPValue(ys: number[]): number {
  const n = ys.length;
  let S = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (ys[j] > ys[i]) S += 1;
      else if (ys[j] < ys[i]) S -= 1;
    }
  }
  const counts = new Map<number, number>();
  for (const v of ys) {
    const key = Math.round(v * 1e6);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let tieTerm = 0;
  for (const t of counts.values()) {
    if (t > 1) tieTerm += t * (t - 1) * (2 * t + 5);
  }
  const varS = (n * (n - 1) * (2 * n + 5) - tieTerm) / 18;
  if (varS <= 0) return 1.0;
  const z = S > 0 ? (S - 1) / Math.sqrt(varS) : S < 0 ? (S + 1) / Math.sqrt(varS) : 0;
  return Math.max(0, Math.min(1, 1 - erf(Math.abs(z) / Math.SQRT2)));
}

/** Aggregate daily NASA POWER (MERRA-2 / GEOS-IT, 1981-present) payload into Era5Climatology. */
export function aggregateNasaPowerArchive(
  mun: MunicipalitySummary,
  raw: {
    geometry?: { coordinates?: number[] };
    properties: {
      parameter: {
        T2M: Record<string, number>;
        T2M_MAX: Record<string, number>;
        T2M_MIN: Record<string, number>;
        PRECTOTCORR: Record<string, number>;
      };
    };
  }
): Era5Climatology {
  const { T2M, T2M_MAX, T2M_MIN, PRECTOTCORR } = raw.properties.parameter;
  const keys = Object.keys(T2M).sort();
  const elev = Math.round(raw.geometry?.coordinates?.[2] ?? 0);

  const mSumMean = new Float64Array(12);
  const mSumMax = new Float64Array(12);
  const mSumMin = new Float64Array(12);
  const mCnt = new Int32Array(12);

  const ySumMean = new Float64Array(45);
  const yCntMean = new Int32Array(45);
  const yHot32 = new Int32Array(45);
  const yHot35 = new Int32Array(45);
  const yRx1 = new Float64Array(45);

  let diuSum = 0;
  let diuCnt = 0;

  let y26Sum = 0;
  let y26Cnt = 0;
  let y26Hot32 = 0;
  let y26Last = '';

  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const yr = Number(k.slice(0, 4));
    const mo = Number(k.slice(4, 6)) - 1;
    const tm = T2M[k];
    const tx = T2M_MAX[k];
    const tn = T2M_MIN[k];
    const pr = PRECTOTCORR[k];
    const okT = tm > -900 && tx > -900 && tn > -900;
    const okP = pr > -900;

    if (yr >= 1981 && yr <= 2025) {
      const yi = yr - 1981;
      if (okT) {
        mSumMean[mo] += tm;
        mSumMax[mo] += tx;
        mSumMin[mo] += tn;
        mCnt[mo] += 1;

        ySumMean[yi] += tm;
        yCntMean[yi] += 1;
        if (tx >= 32.0) yHot32[yi] += 1;
        if (tx >= 35.0) yHot35[yi] += 1;

        diuSum += tx - tn;
        diuCnt += 1;
      }
      if (okP && pr > yRx1[yi]) {
        yRx1[yi] = pr;
      }
    } else if (yr === 2026 && okT) {
      y26Sum += tm;
      y26Cnt += 1;
      if (tx >= 32.0) y26Hot32 += 1;
      y26Last = `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`;
    }
  }

  const mtm = Array.from({ length: 12 }, (_, m) => Number((mSumMean[m] / Math.max(mCnt[m], 1)).toFixed(1)));
  const mtx = Array.from({ length: 12 }, (_, m) => Number((mSumMax[m] / Math.max(mCnt[m], 1)).toFixed(1)));
  const mtn = Array.from({ length: 12 }, (_, m) => Number((mSumMin[m] / Math.max(mCnt[m], 1)).toFixed(1)));
  const ytm = Array.from({ length: 45 }, (_, y) => Number((ySumMean[y] / Math.max(yCntMean[y], 1)).toFixed(2)));
  const yh32 = Array.from(yHot32);
  const yh35 = Array.from(yHot35);

  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const tmAll = avg(ytm);
  const t81 = avg(ytm.slice(0, 30));
  const t11 = avg(ytm.slice(30));
  const h32All = avg(yh32);
  const h32e = avg(yh32.slice(0, 15));
  const h32r = avg(yh32.slice(30));
  const h35All = avg(yh35);

  const { slope } = theilSen(YEARS, ytm);
  const ttr = Number((slope * 10).toFixed(2));
  const tpv = Number(mannKendallPValue(ytm).toFixed(4));
  const amp = Number((Math.max(...mtm) - Math.min(...mtm)).toFixed(1));
  const diu = Number((diuSum / Math.max(diuCnt, 1)).toFixed(1));
  const rx1 = Number(median(Array.from(yRx1)).toFixed(1));

  const cTemp = 1 - Math.min(Math.max(Math.abs(tmAll - 20.5) / 8.5, 0), 1);
  const cHot = 1 - Math.min(Math.max(h32r / 120.0, 0), 1);
  const cWarm = 1 - Math.min(Math.max((ttr - 0.08) / 0.42, 0), 1);
  const cJump = 1 - Math.min(Math.max(Math.max(0, h32r - h32e) / 45.0, 0), 1);
  const ts = Number((100 * (0.3 * cTemp + 0.3 * cHot + 0.25 * cWarm + 0.15 * cJump)).toFixed(1));
  const sub = Number((0.55 * ts + 0.45 * mun.st).toFixed(1));

  return {
    id: mun.id,
    elev,
    tm: Number(tmAll.toFixed(1)),
    t81: Number(t81.toFixed(1)),
    t11: Number(t11.toFixed(1)),
    ttr,
    tpv,
    h32: Number(h32All.toFixed(1)),
    h32e: Number(h32e.toFixed(1)),
    h32r: Number(h32r.toFixed(1)),
    h35: Number(h35All.toFixed(1)),
    amp,
    diu,
    rx1,
    ts,
    sub,
    mtm,
    mtx,
    mtn,
    ytm,
    yh32,
    ...(y26Cnt > 30
      ? {
          ytd2026: {
            endDate: y26Last,
            nDays: y26Cnt,
            tmean: Number((y26Sum / y26Cnt).toFixed(1)),
            hot32: y26Hot32,
          },
        }
      : {}),
  };
}

/** Plain-language, scientifically grounded historical summary in Brazilian Portuguese. */
export function buildVerdictText(mun: MunicipalitySummary, era5: Era5Climatology | null): string {
  const rainTrendDesc =
    mun.pv < 0.05
      ? mun.tr < 0
        ? `com tendência significativa de redução nas chuvas (${formatSigned1(mun.tr)}%/década, ${formatPValue(mun.pv)})`
        : `com tendência significativa de aumento nas chuvas (${formatSigned1(mun.tr)}%/década, ${formatPValue(mun.pv)})`
      : `sem tendência estatisticamente significativa nas chuvas (${formatSigned1(mun.tr)}%/década, ${formatPValue(mun.pv)})`;

  const dryDesc =
    mun.dry === 0
      ? 'sem meses secos (< 60 mm)'
      : mun.dry === 1
        ? 'com apenas 1 mês seco (< 60 mm)'
        : `com ${mun.dry} meses secos (< 60 mm/mês)`;

  if (!era5) {
    return `Entre 1981 e 2025, ${mun.n} (${mun.uf}) registrou média de ${formatInt(mun.pa)} mm/ano de chuva (CHIRPS v3.0), ${rainTrendDesc}, ${dryDesc} e variabilidade interanual (CV) de ${format1(mun.cv)}%.`;
  }

  const tempTrendDesc =
    era5.tpv < 0.05
      ? `aquecendo ${formatSigned2(era5.ttr)} °C/década (${formatPValue(era5.tpv)})`
      : `sem tendência térmica significativa (${formatSigned2(era5.ttr)} °C/década, ${formatPValue(era5.tpv)})`;

  const hotDesc =
    era5.h32r < 5 && era5.h32e < 5
      ? `Calor acima de 32 °C permaneceu raro (${format1(era5.h32r)} dias/ano em 2011–2025).`
      : `Os dias com máxima ≥ 32 °C passaram de ${format1(era5.h32e)}/ano (1981–1995) para ${format1(era5.h32r)}/ano (2011–2025).`;

  const elevPart = era5.elev != null ? `, ${formatInt(era5.elev)} m` : '';
  return `Entre 1981 e 2025, ${mun.n} (${mun.uf}${elevPart}) teve temperatura média de ${format1(era5.tm)} °C, ${tempTrendDesc}, e chuva média de ${formatInt(mun.pa)} mm/ano, ${rainTrendDesc} e ${dryDesc}. ${hotDesc}`;
}

export function buildCityCsv(
  mun: MunicipalitySummary,
  chirps: ChirpsSeries | null,
  era5: Era5Climatology | null
): string {
  const lines: string[] = [
    `# ClimasBR — Climatologia Historica (1981-2025)`,
    `# Municipio: ${mun.n} (${mun.uf}) | IBGE: ${mun.id} | Lat: ${mun.lat} | Lon: ${mun.lon}`,
    `# Fontes: CHIRPS v3.0 Monthly (0.05 deg, 1981-2025) e NASA POWER MERRA-2 (0.5 deg, 1981-2025)`,
    '',
    'secao,periodo,chuva_chirps_mm,tmean_c,tmax_c,tmin_c,dias_ge_32c',
  ];

  for (let m = 0; m < 12; m++) {
    const p = chirps ? chirps.m[m] : '';
    const tm = era5 ? era5.mtm[m] : '';
    const tx = era5 ? era5.mtx[m] : '';
    const tn = era5 ? era5.mtn[m] : '';
    lines.push(`climatologia_mensal,${MONTHS_PT[m]},${p},${tm},${tx},${tn},`);
  }

  for (let i = 0; i < YEARS.length; i++) {
    const p = chirps ? chirps.y[i] : '';
    const tm = era5 ? era5.ytm[i] : '';
    const h32 = era5 ? era5.yh32[i] : '';
    lines.push(`serie_anual,${YEARS[i]},${p},${tm},,,${h32}`);
  }

  return lines.join('\n');
}
