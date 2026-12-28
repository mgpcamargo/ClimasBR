export interface StationRef {
  id: string;
  dk: number;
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
  sourceNote: string;
  stops: { value: number; color: string; label: string }[];
}
