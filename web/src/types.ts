export interface MunicipalitySummary {
  id: string;
  n: string;    // Municipality name
  uf: string;   // State abbreviation
  rg: string;   // Region abbreviation
  lat: number;
  lon: number;
  pa: number;   // Mean annual precip 1981-2025 (mm/yr)
  cv: number;   // Interannual CV (%)
  dry: number;  // Dry months (<60 mm/month)
  si: number;   // Walsh-Lawler Seasonality Index
  tr: number;   // Theil-Sen rainfall trend (%/decade)
  trm: number;  // Theil-Sen rainfall trend (mm/decade)
  pv: number;   // Mann-Kendall p-value
  p81: number;  // 1981-2010 WMO normal rainfall (mm/yr)
  p11: number;  // 2011-2025 recent rainfall (mm/yr)
  dp: number;   // % shift 2011-2025 vs 1981-2010
  st: number;   // Rainfall regularity / subtlety index (0-100)
}

export interface ChirpsSeries {
  m: number[];  // 12 monthly climatology values (mm)
  y: number[];  // 45 annual totals (1981-2025, mm)
}

export interface Era5Climatology {
  id: string;
  elev: number;
  tm: number;      // 1981-2025 mean annual temp (C)
  t81: number;     // 1981-2010 normal temp (C)
  t11: number;     // 2011-2025 mean temp (C)
  ttr: number;     // Theil-Sen warming slope (C/decade)
  tpv: number;     // Mann-Kendall p-value
  h32: number;     // Mean days/yr >= 32 C (1981-2025)
  h32e: number;    // Mean days/yr >= 32 C (1981-1995)
  h32r: number;    // Mean days/yr >= 32 C (2011-2025)
  h35: number;     // Mean days/yr >= 35 C (1981-2025)
  amp: number;     // Seasonal thermal amplitude (C)
  diu: number;     // Mean diurnal range (C)
  rx1: number;     // Median annual max daily rain (mm)
  ts: number;      // Thermal subtlety score (0-100)
  sub: number;     // Combined historical subtlety (0-100)
  mtm: number[];   // 12 monthly mean temp (C)
  mtx: number[];   // 12 monthly mean Tmax (C)
  mtn: number[];   // 12 monthly mean Tmin (C)
  ytm: number[];   // 45 annual mean temps (1981-2025)
  yh32: number[];  // 45 annual counts of days >= 32 C
  ytd2026?: {
    endDate: string;
    nDays: number;
    tmean: number;
    hot32: number;
  };
}

export interface BenchmarkCity extends Era5Climatology {
  n: string;
  uf: string;
  lat: number;
  lon: number;
  pa: number;
  ptr: number;
  st: number;
}

export type MapLayerId = 'regularidade' | 'tendencia' | 'chuva' | 'secos' | 'referencia';

export interface LayerSpec {
  id: MapLayerId;
  label: string;
  shortLabel: string;
  unit: string;
  description: string;
  sourceNote: string;
  stops: { value: number; color: string; label: string }[];
}
