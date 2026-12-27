import type {
  BenchmarkCity,
  ChirpsSeries,
  Era5Climatology,
  LayerSpec,
  MunicipalitySummary,
  ThermalSeries,
} from '../types';

export const MAP_LAYERS: LayerSpec[] = [
  {
    id: 'combinado',
    group: 'regularidade',
    prop: 'sub',
    label: 'Clima Mais Sutil (Térmica + Chuva)',
    shortLabel: 'Clima mais sutil',
    unit: 'índice 0–100',
    description:
      'Combina regularidade térmica (55%: temperatura amena, poucos dias ≥ 32 °C e baixo aquecimento) com regularidade pluviométrica (45%: baixo CV, pouca deriva e sazonalidade suave) em 1981–2025.',
    sourceNote: 'NASA POWER (MERRA-2) + CHIRPS v3.0 · 1981–2025 · 5.570 municípios',
    stops: [
      { value: 30, color: '#a63e26', label: '30 (intenso)' },
      { value: 48, color: '#dd9352', label: '48' },
      { value: 62, color: '#e8dba8', label: '62' },
      { value: 74, color: '#78b09c', label: '74' },
      { value: 85, color: '#1d6352', label: '85+ (sutil)' },
    ],
  },
  {
    id: 'reg_termica',
    group: 'regularidade',
    prop: 'ts',
    label: 'Regularidade Térmica',
    shortLabel: 'Reg. térmica',
    unit: 'índice 0–100',
    description:
      'Contraparte térmica da regularidade da chuva: combina média amena (~20,5 °C), baixa carga de calor (≥ 32 °C), menor taxa de aquecimento (1981–2025) e pequeno salto de dias quentes.',
    sourceNote: 'NASA POWER (MERRA-2, 0,5°) · 1981–2025 · 5.570 municípios',
    stops: [
      { value: 20, color: '#9e2f24', label: '20 (quente/deriva)' },
      { value: 42, color: '#dc854c', label: '42' },
      { value: 60, color: '#ebd9a6', label: '60' },
      { value: 76, color: '#79b2a4', label: '76' },
      { value: 90, color: '#1f6461', label: '90+ (estável)' },
    ],
  },
  {
    id: 'reg_chuva',
    group: 'regularidade',
    prop: 'st',
    label: 'Regularidade da Chuva',
    shortLabel: 'Reg. chuva',
    unit: 'índice 0–100',
    description:
      'Combina baixa variabilidade interanual (CV), pouca deriva de longo prazo (1981–2025) e sazonalidade suave (índice de Walsh–Lawler).',
    sourceNote: 'CHIRPS v3.0 (0,05°) · 1981–2025 · 5.570 municípios',
    stops: [
      { value: 25, color: '#b4532a', label: '25 (errático)' },
      { value: 45, color: '#df9b56', label: '45' },
      { value: 60, color: '#e9d8a6', label: '60' },
      { value: 72, color: '#84b59f', label: '72' },
      { value: 85, color: '#2b6e5b', label: '85+ (estável)' },
    ],
  },
  {
    id: 'aquecimento',
    group: 'fisica',
    prop: 'ttr',
    label: 'Aquecimento Histórico',
    shortLabel: 'Aquecimento',
    unit: '°C / década',
    description:
      'Inclinação Theil-Sen da temperatura média anual entre 1981 e 2025 (tons claros = menor aquecimento; vermelho escuro = aquecimento mais acelerado).',
    sourceNote: 'NASA POWER (MERRA-2) · Theil-Sen 1981–2025',
    stops: [
      { value: 0.05, color: '#edf3f0', label: '+0,05°' },
      { value: 0.18, color: '#f3d9a4', label: '+0,18°' },
      { value: 0.30, color: '#e39053', label: '+0,30°' },
      { value: 0.42, color: '#c1452b', label: '+0,42°' },
      { value: 0.55, color: '#7a1618', label: '+0,55°+' },
    ],
  },
  {
    id: 'tend_chuva',
    group: 'fisica',
    prop: 'tr',
    label: 'Tendência de Chuva',
    shortLabel: 'Tend. chuva',
    unit: '% / década',
    description:
      'Inclinação Theil-Sen da precipitação anual entre 1981 e 2025 (marrom = ficou mais seco; azul-petróleo = ficou mais chuvoso).',
    sourceNote: 'CHIRPS v3.0 · Theil-Sen 1981–2025',
    stops: [
      { value: -8, color: '#8c510a', label: '−8%' },
      { value: -4, color: '#d8b365', label: '−4%' },
      { value: 0, color: '#f3f1ea', label: '0%' },
      { value: 4, color: '#5ab4ac', label: '+4%' },
      { value: 8, color: '#01665e', label: '+8%' },
    ],
  },
  {
    id: 'calor32',
    group: 'fisica',
    prop: 'h32r',
    label: 'Dias Quentes (≥ 32 °C)',
    shortLabel: 'Dias ≥ 32 °C',
    unit: 'dias / ano (2011–25)',
    description:
      'Média anual recente (2011–2025) de dias com temperatura máxima igual ou superior a 32 °C.',
    sourceNote: 'NASA POWER (MERRA-2) · 2011–2025',
    stops: [
      { value: 0, color: '#2f7a68', label: '0' },
      { value: 25, color: '#99c7ad', label: '25' },
      { value: 70, color: '#edd490', label: '70' },
      { value: 130, color: '#dc7c47', label: '130' },
      { value: 210, color: '#8f221b', label: '210+' },
    ],
  },
  {
    id: 'secos',
    group: 'fisica',
    prop: 'dry',
    label: 'Meses Secos no Ano',
    shortLabel: 'Meses secos',
    unit: 'meses < 60 mm',
    description:
      'Quantidade de meses com média climatológica inferior a 60 mm (limiar de estação seca de Köppen).',
    sourceNote: 'CHIRPS v3.0 · 1981–2025',
    stops: [
      { value: 0, color: '#2d7a64', label: '0' },
      { value: 2, color: '#94c5a3', label: '2' },
      { value: 4, color: '#ebd494', label: '4' },
      { value: 6, color: '#df9152', label: '6' },
      { value: 9, color: '#9e3a26', label: '9+' },
    ],
  },
];

interface StateSeriesPayload {
  muns: Record<string, ChirpsSeries>;
  cells: Record<string, ThermalSeries>;
}

const stateShardCache = new Map<string, StateSeriesPayload>();
const ytd2026Cache = new Map<string, Era5Climatology['ytd2026'] | null>();
const elevByIdCache = new Map<string, number>();

const DATA_BASE = `${import.meta.env.BASE_URL}data`;

export async function loadInitialData(): Promise<{
  municipalities: MunicipalitySummary[];
  benchmarks: BenchmarkCity[];
  ufsGeoJson: GeoJSON.FeatureCollection;
  topoJson: Record<string, unknown>;
}> {
  const [munRes, benchRes, ufRes, topoRes] = await Promise.all([
    fetch(`${DATA_BASE}/municipios_chirps.json`),
    fetch(`${DATA_BASE}/benchmark_cities_power.json`),
    fetch(`${DATA_BASE}/br_ufs.geojson`),
    fetch(`${DATA_BASE}/br_municipios_topo.json`),
  ]);
  const [munJson, benchJson, ufsGeoJson, topoJson] = await Promise.all([
    munRes.json(),
    benchRes.json(),
    ufRes.json(),
    topoRes.json(),
  ]);

  const benchmarks: BenchmarkCity[] = benchJson.items ?? [];
  for (const b of benchmarks) {
    if (b.elev != null) elevByIdCache.set(b.id, b.elev);
  }

  return {
    municipalities: munJson.items as MunicipalitySummary[],
    benchmarks,
    ufsGeoJson,
    topoJson,
  };
}

/** Load both 5.5 km CHIRPS v3.0 rainfall series and MERRA-2 thermal series from the local state shard. */
export async function loadCityFullSeries(mun: MunicipalitySummary): Promise<{
  chirps: ChirpsSeries | null;
  thermal: Era5Climatology;
}> {
  if (!stateShardCache.has(mun.uf)) {
    const res = await fetch(`${DATA_BASE}/series/${mun.uf}.json`);
    if (!res.ok) {
      throw new Error(`Falha ao carregar série de ${mun.uf}`);
    }
    stateShardCache.set(mun.uf, (await res.json()) as StateSeriesPayload);
  }
  const shard = stateShardCache.get(mun.uf)!;
  const chirps = shard.muns[mun.id] ?? null;
  const cell = shard.cells[mun.ck];

  const thermal: Era5Climatology = {
    id: mun.id,
    elev: elevByIdCache.get(mun.id),
    tm: mun.tm,
    t81: mun.t81,
    t11: mun.t11,
    ttr: mun.ttr,
    tpv: mun.tpv,
    h32: mun.h32,
    h32e: mun.h32e,
    h32r: mun.h32r,
    h35: mun.h35,
    amp: mun.amp,
    diu: mun.diu,
    rx1: mun.rx1,
    ts: mun.ts,
    sub: mun.sub,
    mtm: cell?.mtm ?? Array(12).fill(mun.tm),
    mtx: cell?.mtx ?? Array(12).fill(mun.tm + 5),
    mtn: cell?.mtn ?? Array(12).fill(mun.tm - 5),
    ytm: cell?.ytm ?? Array(45).fill(mun.tm),
    yh32: cell?.yh32 ?? Array(45).fill(Math.round(mun.h32)),
    ...(ytd2026Cache.get(mun.ck) ? { ytd2026: ytd2026Cache.get(mun.ck)! } : {}),
  };

  return { chirps, thermal };
}

/** Lightweight optional background fetch of current-year (2026) YTD + elevation (~20 KB) from NASA POWER. */
export async function fetchLiveYtd2026(
  mun: MunicipalitySummary
): Promise<{ elev?: number; ytd2026?: Era5Climatology['ytd2026'] }> {
  if (ytd2026Cache.has(mun.ck)) {
    return { elev: elevByIdCache.get(mun.id), ytd2026: ytd2026Cache.get(mun.ck) ?? undefined };
  }
  const end = new Date(Date.now() - 4 * 86400_000);
  if (end.getUTCFullYear() < 2026) return {};
  const endStr = `${end.getUTCFullYear()}${String(end.getUTCMonth() + 1).padStart(2, '0')}${String(end.getUTCDate()).padStart(2, '0')}`;
  const url =
    `https://power.larc.nasa.gov/api/temporal/daily/point` +
    `?parameters=T2M,T2M_MAX&community=RE` +
    `&longitude=${mun.lon.toFixed(4)}&latitude=${mun.lat.toFixed(4)}` +
    `&start=20260101&end=${endStr}&format=JSON`;

  try {
    const res = await fetch(url);
    if (!res.ok) return {};
    const raw = await res.json();
    const elev = raw?.geometry?.coordinates?.[2] != null ? Math.round(raw.geometry.coordinates[2]) : undefined;
    if (elev != null) elevByIdCache.set(mun.id, elev);

    const t2m = raw?.properties?.parameter?.T2M as Record<string, number> | undefined;
    const tmax = raw?.properties?.parameter?.T2M_MAX as Record<string, number> | undefined;
    if (!t2m || !tmax) return { elev };

    let sum = 0;
    let cnt = 0;
    let hot32 = 0;
    let lastKey = '';
    for (const k of Object.keys(t2m).sort()) {
      const tm = t2m[k];
      const tx = tmax[k];
      if (tm > -900 && tx > -900) {
        sum += tm;
        cnt += 1;
        if (tx >= 32.0) hot32 += 1;
        lastKey = k;
      }
    }
    const ytd2026 =
      cnt > 30
        ? {
            endDate: `${lastKey.slice(0, 4)}-${lastKey.slice(4, 6)}-${lastKey.slice(6, 8)}`,
            nDays: cnt,
            tmean: Number((sum / cnt).toFixed(1)),
            hot32,
          }
        : undefined;
    ytd2026Cache.set(mun.ck, ytd2026 ?? null);
    return { elev, ytd2026 };
  } catch {
    return {};
  }
}
