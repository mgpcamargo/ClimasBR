import type { MunicipalitySummary, ObservedStation } from '../types';

export interface RainCube {
  nMuns: number;
  chirpsAnn: Uint16Array; // mm/yr (nMuns * 45)
}

export interface Topo3dCubes {
  nMuns: number;
  tmeanAnn: Int16Array;  // C * 100 (nMuns * 45)
  h32Ann: Uint16Array;   // days/yr >= 32 C (nMuns * 45)
  elevM: Uint16Array;    // Terrarium DEM seat elevation in meters (nMuns)
}

export interface ComputedMunRain {
  pa: number;
  cv: number;
  tr: number | null;
  st: number;
}

export interface ComputedTopo3dMetrics {
  elevM: number;
  tm: number;
  h32: number;
  h32First: number;
  h32Last: number;
  ttr: number | null;
  ts: number;
  sub: number;
}

export interface ComputedStationMetrics {
  id: string;
  qualifies: boolean;
  hasTrend: boolean;
  ny: number;
  y0: number;
  y1: number;
  tm: number;
  tx: number;
  tn: number;
  h32: number;
  h32First: number;
  h32Last: number;
  h35: number;
  ttr: number | null;
  tpv: number | null;
  ts: number;
}

// Reusable scratch buffer for O(m) quickselect Theil-Sen slopes (max 45*44/2 = 990)
const slopeBuf = new Float64Array(1024);

function quickselect(arr: Float64Array, len: number, k: number): number {
  let left = 0;
  let right = len - 1;
  while (left < right) {
    const mid = (left + right) >> 1;
    const pivot = arr[mid];
    let i = left;
    let j = right;
    while (i <= j) {
      while (arr[i] < pivot) i++;
      while (arr[j] > pivot) j--;
      if (i <= j) {
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
        i++;
        j--;
      }
    }
    if (j < k) left = i;
    if (k < i) right = j;
  }
  return arr[k];
}

export function fastTheilSenConsecutive(ys: Float64Array | number[], n: number): number {
  let m = 0;
  for (let i = 0; i < n; i++) {
    const yi = ys[i];
    for (let j = i + 1; j < n; j++) {
      slopeBuf[m++] = (ys[j] - yi) / (j - i);
    }
  }
  if (m === 0) return 0;
  const mid = m >> 1;
  const hi = quickselect(slopeBuf, m, mid);
  if (m & 1) return hi;
  let lo = slopeBuf[0];
  for (let i = 1; i < mid; i++) {
    if (slopeBuf[i] > lo) lo = slopeBuf[i];
  }
  return 0.5 * (lo + hi);
}

export function exactTheilSenXY(xs: number[], ys: number[]): { slope: number; intercept: number } {
  let m = 0;
  const n = xs.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = xs[j] - xs[i];
      if (dx !== 0) slopeBuf[m++] = (ys[j] - ys[i]) / dx;
    }
  }
  let slope = 0;
  if (m > 0) {
    const mid = m >> 1;
    const hi = quickselect(slopeBuf, m, mid);
    if (m & 1) {
      slope = hi;
    } else {
      let lo = slopeBuf[0];
      for (let i = 1; i < mid; i++) {
        if (slopeBuf[i] > lo) lo = slopeBuf[i];
      }
      slope = 0.5 * (lo + hi);
    }
  }
  const medX = medianNum(xs);
  const medY = medianNum(ys);
  return { slope, intercept: medY - slope * medX };
}

function medianNum(arr: number[]): number {
  const s = [...arr].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length & 1 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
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

export function mannKendallP(ys: number[]): number {
  const n = ys.length;
  if (n < 4) return 1.0;
  let S = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (ys[j] > ys[i]) S += 1;
      else if (ys[j] < ys[i]) S -= 1;
    }
  }
  const counts = new Map<number, number>();
  for (const v of ys) {
    const key = Math.round(v * 1e5);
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

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function recomputeMunicipalRainForWindow(
  muns: MunicipalitySummary[],
  cube: RainCube,
  y0: number,
  y1: number
): Map<string, ComputedMunRain> {
  const i0 = Math.max(0, y0 - 1981);
  const i1 = Math.min(44, y1 - 1981);
  const n = i1 - i0 + 1;
  const allowTrend = n >= 10;

  const pSlice = new Float64Array(n);
  const out = new Map<string, ComputedMunRain>();
  const { chirpsAnn } = cube;

  for (let idx = 0; idx < muns.length; idx++) {
    const m = muns[idx];
    const base = idx * 45;

    let pSum = 0;
    for (let k = 0; k < n; k++) {
      const pv = chirpsAnn[base + i0 + k];
      pSlice[k] = pv;
      pSum += pv;
    }

    const pa = pSum / n;
    let pVar = 0;
    for (let k = 0; k < n; k++) {
      const d = pSlice[k] - pa;
      pVar += d * d;
    }
    const pStd = n > 1 ? Math.sqrt(pVar / (n - 1)) : 0;
    const cv = pa > 0 ? (100 * pStd) / pa : 0;

    let trPct: number | null = null;
    if (allowTrend) {
      const pSlope = fastTheilSenConsecutive(pSlice, n);
      trPct = pa > 0 ? (100 * pSlope * 10) / pa : 0;
    }

    const cCv = 1 - clamp01((cv - 8) / 32);
    const cSi = 1 - clamp01(m.si / 1.0);
    const st = allowTrend
      ? 100 * (0.40 * cCv + 0.35 * (1 - clamp01(Math.abs(trPct!) / 12)) + 0.25 * cSi)
      : 100 * (0.62 * cCv + 0.38 * cSi);

    out.set(m.id, {
      pa: Math.round(pa),
      cv: Number(cv.toFixed(1)),
      tr: trPct !== null ? Number(trPct.toFixed(1)) : null,
      st: Number(st.toFixed(1)),
    });
  }

  return out;
}

/**
 * Dynamically recompute Homogenized 3D Elevation-Aware thermal metrics for all 5,570 municipalities (?modo=grade).
 */
export function recomputeTopo3dForWindow(
  muns: MunicipalitySummary[],
  munRain: Map<string, ComputedMunRain>,
  cubes: Topo3dCubes,
  y0: number,
  y1: number
): Map<string, ComputedTopo3dMetrics> {
  const i0 = Math.max(0, y0 - 1981);
  const i1 = Math.min(44, y1 - 1981);
  const n = i1 - i0 + 1;
  const allowTrend = n >= 10;
  const third = Math.max(2, Math.floor(n / 3));

  const tSlice = new Float64Array(n);
  const out = new Map<string, ComputedTopo3dMetrics>();
  const { tmeanAnn, h32Ann, elevM } = cubes;

  for (let idx = 0; idx < muns.length; idx++) {
    const m = muns[idx];
    const base = idx * 45;

    let tSum = 0;
    let hSum = 0;
    let hFirstSum = 0;
    let hLastSum = 0;

    for (let k = 0; k < n; k++) {
      const off = base + i0 + k;
      const tv = tmeanAnn[off] * 0.01;
      const hv = h32Ann[off];
      tSlice[k] = tv;
      tSum += tv;
      hSum += hv;
      if (k < third) hFirstSum += hv;
      if (k >= n - third) hLastSum += hv;
    }

    const tm = tSum / n;
    const h32 = hSum / n;
    const h32First = hFirstSum / third;
    const h32Last = hLastSum / third;

    let ttrDec: number | null = null;
    if (allowTrend) {
      ttrDec = fastTheilSenConsecutive(tSlice, n) * 10;
    }

    const cTemp = 1 - clamp01(Math.abs(tm - 20.5) / 8.5);
    const cHot = 1 - clamp01(h32Last / 120);
    const ts = allowTrend
      ? 100 *
        (0.30 * cTemp +
          0.30 * cHot +
          0.25 * (1 - clamp01((Math.abs(ttrDec!) - 0.08) / 0.42)) +
          0.15 * (1 - clamp01(Math.abs(h32Last - h32First) / 30)))
      : 100 * (0.48 * cTemp + 0.52 * cHot);

    const rainSt = munRain.get(m.id)?.st ?? m.st;
    const sub = 0.55 * ts + 0.45 * rainSt;

    out.set(m.id, {
      elevM: elevM[idx],
      tm: Number(tm.toFixed(1)),
      h32: Number(h32.toFixed(1)),
      h32First: Number(h32First.toFixed(1)),
      h32Last: Number(h32Last.toFixed(1)),
      ttr: ttrDec !== null ? Number(ttrDec.toFixed(2)) : null,
      ts: Number(ts.toFixed(1)),
      sub: Number(sub.toFixed(1)),
    });
  }

  return out;
}

export function recomputeStationsForWindow(
  stations: ObservedStation[],
  y0: number,
  y1: number
): Map<string, ComputedStationMetrics> {
  const span = y1 - y0 + 1;
  const minYears = Math.max(5, Math.round(0.5 * span));
  const allowTrend = span >= 10;
  const thirdEdge1 = y0 + Math.floor(span / 3);
  const thirdEdge2 = y1 - Math.floor(span / 3);

  const out = new Map<string, ComputedStationMetrics>();

  for (const s of stations) {
    const xs: number[] = [];
    const tms: number[] = [];
    const txs: number[] = [];
    const tns: number[] = [];
    const h32s: number[] = [];
    const h35s: number[] = [];

    let firstCnt = 0;
    let lastCnt = 0;
    let hFirstSum = 0;
    let hLastSum = 0;

    for (let i = 0; i < s.yrs.length; i++) {
      const yr = s.yrs[i];
      if (yr < y0 || yr > y1) continue;
      xs.push(yr);
      tms.push(s.ytm[i]);
      txs.push(s.ytx[i]);
      tns.push(s.ytn[i]);
      h32s.push(s.yh32[i]);
      h35s.push(s.yh35[i]);

      if (yr <= thirdEdge1) {
        firstCnt++;
        hFirstSum += s.yh32[i];
      }
      if (yr >= thirdEdge2) {
        lastCnt++;
        hLastSum += s.yh32[i];
      }
    }

    const ny = xs.length;
    if (ny < minYears) continue;

    const avg = (a: number[]) => a.reduce((p, c) => p + c, 0) / a.length;
    const tm = avg(tms);
    const tx = avg(txs);
    const tn = avg(tns);
    const h32 = avg(h32s);
    const h35 = avg(h35s);
    const h32First = firstCnt > 0 ? hFirstSum / firstCnt : h32;
    const h32Last = lastCnt > 0 ? hLastSum / lastCnt : h32;

    const hasTrend =
      allowTrend && firstCnt >= 2 && lastCnt >= 2 && xs[ny - 1] - xs[0] >= Math.max(8, Math.round(0.6 * span));
    let ttr: number | null = null;
    let tpv: number | null = null;

    const cTemp = 1 - clamp01(Math.abs(tm - 20.5) / 8.5);
    const cHot = 1 - clamp01(h32Last / 120);
    let ts: number;

    if (hasTrend) {
      const { slope } = exactTheilSenXY(xs, tms);
      ttr = Number((slope * 10).toFixed(2));
      tpv = Number(mannKendallP(tms).toFixed(4));

      const cWarm = 1 - clamp01((Math.abs(ttr) - 0.08) / 0.42);
      const cJump = 1 - clamp01(Math.abs(h32Last - h32First) / 30);
      ts = Number((100 * (0.30 * cTemp + 0.30 * cHot + 0.25 * cWarm + 0.15 * cJump)).toFixed(1));
    } else {
      ts = Number((100 * (0.48 * cTemp + 0.52 * cHot)).toFixed(1));
    }

    out.set(s.id, {
      id: s.id,
      qualifies: true,
      hasTrend,
      ny,
      y0: xs[0],
      y1: xs[ny - 1],
      tm: Number(tm.toFixed(1)),
      tx: Number(tx.toFixed(1)),
      tn: Number(tn.toFixed(1)),
      h32: Number(h32.toFixed(1)),
      h32First: Number(h32First.toFixed(1)),
      h32Last: Number(h32Last.toFixed(1)),
      h35: Number(h35.toFixed(1)),
      ttr,
      tpv,
      ts,
    });
  }

  return out;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const p1 = lat1 * rad;
  const p2 = lat2 * rad;
  const dp = (lat2 - lat1) * rad;
  const dl = (lon2 - lon1) * rad;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, a)));
}
