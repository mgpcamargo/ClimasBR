export interface StationRef {
  id: string;
  dk: number;
}

export interface ValidationSummary {
  n_stations_validated: number;
  period: string;
  tmean_mae_c: number;
  tmean_bias_c: number;
  tmean_r2: number;
  h32_mae_days: number;
  h32_bias_days: number;
  h32_r2: number;
}

export interface MunicipalitySummary {
  id: string;
  n: string;
  uf: string;
  rg: string;
  lat: number;
  lon: number;
  // CHIRPS v3.0 (0.05 deg, 1981-2025 baseline)
  pa: number;
  cv: number;
  dry: number;
  si: number;
  tr: number;
  pv: number;
  p81: number;
  st: number;
  // BR-DWGD v3.2.4 (0.1 deg, 1981-2025 baseline)
  tm: number;
  t81: number;
  ttr: number;
  tpv: number;
  h32: number;
  h32e: number;
  h32r: number;
  h35: number;
  amp: number;
  diu: number;
  rx1: number;
  ts: number;
  sub: number;
  stns: StationRef[];
}

export interface MunicipalityMonthly {
  pm: number[];  // 12 monthly CHIRPS v3.0 precip (mm)
  mtm: number[]; // 12 monthly BR-DWGD Tmean (C)
  mtx: number[]; // 12 monthly BR-DWGD Tmax (C)
  mtn: number[]; // 12 monthly BR-DWGD Tmin (C)
}

export interface ObservedStation {
  id: string;
  nm: string;
  mun: string;
  uf: string;
  mid: string;
  lat: number;
  lon: number;
  alt: number | null;
  amp: number;
  diu: number;
  mtm: number[];
  mtx: number[];
  mtn: number[];
  yrs: number[];
  ytm: number[];
  ytx: number[];
  ytn: number[];
  yh32: number[];
  yh35: number[];
}

export type MapLayerId =
  | 'combinado'
  | 'reg_termica'
  | 'reg_chuva'
  | 'calor32'
  | 'aquecimento'
  | 'tend_chuva'
  | 'secos';

export interface LayerSpec {
  id: MapLayerId;
  group: 'regularidade' | 'fisica';
  label: string;
  shortLabel: string;
  unit: string;
  needsTrend?: boolean;
  stationColorMetric?: 'h32' | 'ts' | 'ttr' | 'tm';
  description: string;
  sourceNote: string;
  stops: { value: number; color: string; label: string }[];
}
