export type ViewMode = 'obs' | 'grade';

export interface StationRef {
  id: string;
  dk: number;
}

export interface Topo3dMeta {
  method: string;
  loocv: {
    n_stations_loocv: number;
    n_stations_spatial: number;
    n_stations_anomaly: number;
    period: string;
    gamma_tmean_c_per_km: number;
    gamma_tmax_c_per_km: number;
    alpha_z_km_per_km: number;
    tmean_mae_c: number;
    tmean_bias_c: number;
    tmean_r2: number;
    h32_mae_days: number;
    h32_bias_days: number;
    h32_r2: number;
  };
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
  stns: StationRef[];
}

export interface MunicipalityMonthly {
  pm: number[]; // 12 monthly CHIRPS v3.0 precip (mm)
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
  | 'calor32'
  | 'combinado'
  | 'reg_termica'
  | 'aquecimento'
  | 'reg_chuva'
  | 'tend_chuva'
  | 'secos';

export interface LayerSpec {
  id: MapLayerId;
  group: 'estacoes' | 'chuva';
  mapKind: 'stations' | 'choropleth';
  label: string;
  shortLabel: string;
  unit: string;
  needsTrend?: boolean;
  stationColorMetric?: 'h32' | 'sub' | 'ts' | 'ttr';
  description: string;
  gradeDescription?: string;
  sourceNote: string;
  gradeSourceNote?: string;
  stops: { value: number; color: string; label: string }[];
}
