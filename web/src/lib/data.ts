import type { BenchmarkCity, ChirpsSeries, Era5Climatology, LayerSpec, MunicipalitySummary } from '../types';
import { aggregateNasaPowerArchive } from './stats';

export const MAP_LAYERS: LayerSpec[] = [
  {
    id: 'regularidade',
    label: 'Regularidade da Chuva',
    shortLabel: 'Regularidade',
    unit: 'índice 0–100',
    description:
      'Combina baixa variabilidade interanual (CV), pouca deriva de longo prazo (1981–2025) e sazonalidade suave (CHIRPS v3.0).',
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
    id: 'tendencia',
    label: 'Tendência de Chuva',
    shortLabel: 'Tendência chuva',
    unit: '% / década',
    description: 'Inclinação Theil-Sen da precipitação anual entre 1981 e 2025 (marrom = ficou mais seco; azul-petróleo = ficou mais chuvoso).',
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
    id: 'chuva',
    label: 'Chuva Anual Média',
    shortLabel: 'Chuva anual',
    unit: 'mm / ano',
    description: 'Precipitação média anual entre 1981 e 2025 (média espacial 3×3 ~15 km centrada no município).',
    sourceNote: 'CHIRPS v3.0 · 1981–2025',
    stops: [
      { value: 500, color: '#ebe3c7', label: '500 mm' },
      { value: 1100, color: '#a8d5ba', label: '1.100' },
      { value: 1600, color: '#4ea3ad', label: '1.600' },
      { value: 2200, color: '#2b6b96', label: '2.200' },
      { value: 3000, color: '#1b3a6b', label: '3.000+' },
    ],
  },
  {
    id: 'secos',
    label: 'Meses Secos no Ano',
    shortLabel: 'Meses secos',
    unit: 'meses < 60 mm',
    description: 'Quantidade de meses com média climatológica inferior a 60 mm (limiar de estação seca de Köppen).',
    sourceNote: 'CHIRPS v3.0 · 1981–2025',
    stops: [
      { value: 0, color: '#2d7a64', label: '0' },
      { value: 2, color: '#94c5a3', label: '2' },
      { value: 4, color: '#ebd494', label: '4' },
      { value: 6, color: '#df9152', label: '6' },
      { value: 9, color: '#9e3a26', label: '9+' },
    ],
  },
  {
    id: 'referencia',
    label: 'Conforto & Aquecimento (63 cidades)',
    shortLabel: 'Mais amenas (63)',
    unit: 'estabilidade 0–100',
    description:
      '63 cidades de referência (27 capitais + 36 serras, litorais e polos regionais) combinando clima ameno, baixo aquecimento (NASA POWER / MERRA-2) e chuva regular (CHIRPS v3.0). Clique em qualquer outro município para avaliar ao vivo.',
    sourceNote: 'NASA POWER (MERRA-2) + CHIRPS v3.0 · 1981–2025',
    stops: [
      { value: 35, color: '#b4412a', label: '35 (intenso)' },
      { value: 52, color: '#e09a52', label: '52' },
      { value: 66, color: '#d8cfa2', label: '66' },
      { value: 78, color: '#64a694', label: '78' },
      { value: 88, color: '#1d6352', label: '88+ (sutil)' },
    ],
  },
];

const seriesCache = new Map<string, Record<string, ChirpsSeries>>();
const era5MemCache = new Map<string, Era5Climatology>();
const LS_PREFIX = 'climasbr_power_v1_';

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
    era5MemCache.set(b.id, b);
  }

  return {
    municipalities: munJson.items as MunicipalitySummary[],
    benchmarks,
    ufsGeoJson,
    topoJson,
  };
}

export async function loadChirpsSeries(uf: string, id: string): Promise<ChirpsSeries | null> {
  if (!seriesCache.has(uf)) {
    const res = await fetch(`${DATA_BASE}/series/${uf}.json`);
    if (!res.ok) return null;
    seriesCache.set(uf, (await res.json()) as Record<string, ChirpsSeries>);
  }
  return seriesCache.get(uf)?.[id] ?? null;
}

export async function loadEra5Climatology(mun: MunicipalitySummary): Promise<Era5Climatology> {
  const cached = era5MemCache.get(mun.id);
  if (cached) return cached;

  try {
    const rawStored = localStorage.getItem(LS_PREFIX + mun.id);
    if (rawStored) {
      const parsed = JSON.parse(rawStored) as Era5Climatology;
      era5MemCache.set(mun.id, parsed);
      return parsed;
    }
  } catch {
    // Ignore storage access errors
  }

  // Query NASA POWER daily archive (1981-01-01 through 4 days ago, MERRA-2 + GEOS-IT)
  const end = new Date(Date.now() - 4 * 86400_000);
  const endStr = `${end.getUTCFullYear()}${String(end.getUTCMonth() + 1).padStart(2, '0')}${String(end.getUTCDate()).padStart(2, '0')}`;
  const url =
    `https://power.larc.nasa.gov/api/temporal/daily/point` +
    `?parameters=T2M,T2M_MAX,T2M_MIN,PRECTOTCORR&community=RE` +
    `&longitude=${mun.lon.toFixed(4)}&latitude=${mun.lat.toFixed(4)}` +
    `&start=19810101&end=${endStr}&format=JSON`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`NASA POWER HTTP ${res.status}`);
  }
  const raw = await res.json();
  if (!raw?.properties?.parameter?.T2M) {
    throw new Error('Resposta inválida da API NASA POWER');
  }
  const summary = aggregateNasaPowerArchive(mun, raw);
  era5MemCache.set(mun.id, summary);
  try {
    localStorage.setItem(LS_PREFIX + mun.id, JSON.stringify(summary));
  } catch {
    // Ignore quota errors
  }
  return summary;
}
