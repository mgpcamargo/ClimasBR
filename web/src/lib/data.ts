import type {
  LayerSpec,
  MunicipalityMonthly,
  MunicipalitySummary,
  ObservedStation,
  Topo3dMeta,
} from '../types';
import type { RainCube, Topo3dCubes } from './windowStats';

export const MAP_LAYERS: LayerSpec[] = [
  {
    id: 'calor32',
    group: 'estacoes',
    mapKind: 'stations',
    label: 'Dias Quentes (≥ 32 °C)',
    shortLabel: '≥ 32 °C',
    unit: 'dias / ano',
    stationColorMetric: 'h32',
    description:
      'Medição direta em termômetros reais brasileiros (INMET e redes estaduais) no período selecionado. Sem interpolação espacial nem reanálise.',
    gradeDescription:
      'Grade topográfica 3D homogeneizada (DEM 270 m + gradiente térmico 6,0 °C/km + 902 estações reais, sem compressão de variância) para todos os 5.570 municípios.',
    sourceNote: 'Termômetros reais (INMET / redes estaduais) · zero interpolação',
    gradeSourceNote: 'Grade topográfica 3D (902 estações + DEM 270 m) · 5.570 sedes',
    stops: [
      { value: 0, color: '#216e60', label: '0' },
      { value: 25, color: '#8cc4ab', label: '25' },
      { value: 75, color: '#edd48a', label: '75' },
      { value: 140, color: '#de7841', label: '140' },
      { value: 240, color: '#8c1d18', label: '240+' },
    ],
  },
  {
    id: 'combinado',
    group: 'estacoes',
    mapKind: 'stations',
    label: 'Clima Mais Sutil',
    shortLabel: 'Clima sutil',
    unit: 'índice 0–100',
    stationColorMetric: 'sub',
    description:
      'Combina regularidade térmica medida diretamente no termômetro (55%) com regularidade de chuva CHIRPS v3.0 na sede (45%), sem interpolar temperatura.',
    gradeDescription:
      'Combina regularidade térmica da grade topográfica 3D (55%) com regularidade de chuva CHIRPS v3.0 (45%) para todos os 5.570 municípios.',
    sourceNote: 'Termômetros reais (55%) + CHIRPS v3.0 (45%) · zero interpolação térmica',
    gradeSourceNote: 'Grade topográfica 3D (55%) + CHIRPS v3.0 (45%) · 5.570 sedes',
    stops: [
      { value: 30, color: '#a63e26', label: '30 · intenso' },
      { value: 48, color: '#dd9352', label: '48' },
      { value: 62, color: '#e8dba8', label: '62' },
      { value: 74, color: '#78b09c', label: '74' },
      { value: 85, color: '#1d6352', label: '85+ · sutil' },
    ],
  },
  {
    id: 'reg_termica',
    group: 'estacoes',
    mapKind: 'stations',
    label: 'Regularidade Térmica',
    shortLabel: 'Reg. térmica',
    unit: 'índice 0–100',
    stationColorMetric: 'ts',
    description:
      'Média amena (~20,5 °C), baixa carga de dias ≥ 32 °C e menor variação térmica observada diretamente em cada estação na janela ativa.',
    gradeDescription:
      'Média amena (~20,5 °C), baixa carga de dias ≥ 32 °C e menor variação térmica na grade topográfica 3D homogeneizada (5.570 sedes).',
    sourceNote: 'Termômetros reais (INMET / redes estaduais) · índice 0–100',
    gradeSourceNote: 'Grade topográfica 3D homogeneizada · 5.570 sedes',
    stops: [
      { value: 20, color: '#9e2f24', label: '20 · intenso' },
      { value: 42, color: '#dc854c', label: '42' },
      { value: 60, color: '#ebd9a6', label: '60' },
      { value: 76, color: '#79b2a4', label: '76' },
      { value: 90, color: '#1f6461', label: '90+ · estável' },
    ],
  },
  {
    id: 'aquecimento',
    group: 'estacoes',
    mapKind: 'stations',
    label: 'Aquecimento Observado',
    shortLabel: 'Aquecimento',
    unit: '°C / década',
    needsTrend: true,
    stationColorMetric: 'ttr',
    description:
      'Inclinação Theil-Sen da temperatura média anual medida diretamente em estações com cobertura no início e no fim da janela (requer ≥ 10 anos).',
    gradeDescription:
      'Inclinação Theil-Sen do campo de anomalia homogeneizado (207 estações de série longa, sem saltos de rede) na janela selecionada.',
    sourceNote: 'Termômetros reais com série longa · Theil-Sen observado',
    gradeSourceNote: 'Campo de anomalia homogeneizado (207 séries longas) · Theil-Sen',
    stops: [
      { value: 0.0, color: '#45948c', label: '0,0°' },
      { value: 0.15, color: '#e2ebe4', label: '+0,15°' },
      { value: 0.30, color: '#efc67d', label: '+0,30°' },
      { value: 0.45, color: '#cb4f2e', label: '+0,45°' },
      { value: 0.60, color: '#7a1618', label: '+0,60°+' },
    ],
  },
  {
    id: 'reg_chuva',
    group: 'chuva',
    mapKind: 'choropleth',
    label: 'Regularidade da Chuva',
    shortLabel: 'Reg. chuva',
    unit: 'índice 0–100',
    description:
      'Baixa variabilidade interanual (CV), pouca deriva no período selecionado e sazonalidade suave na sede municipal (CHIRPS v3.0).',
    sourceNote: 'CHIRPS v3.0 (0,05°) · 5.570 sedes municipais',
    stops: [
      { value: 25, color: '#b4532a', label: '25 · errático' },
      { value: 45, color: '#df9b56', label: '45' },
      { value: 60, color: '#e9d8a6', label: '60' },
      { value: 72, color: '#84b59f', label: '72' },
      { value: 85, color: '#2b6e5b', label: '85+ · estável' },
    ],
  },
  {
    id: 'tend_chuva',
    group: 'chuva',
    mapKind: 'choropleth',
    label: 'Tendência de Chuva',
    shortLabel: 'Tend. chuva',
    unit: '% / década',
    needsTrend: true,
    description:
      'Inclinação Theil-Sen da precipitação anual na janela selecionada (marrom = ficou mais seco; azul-petróleo = mais chuvoso).',
    sourceNote: 'CHIRPS v3.0 (0,05°) · Theil-Sen',
    stops: [
      { value: -8, color: '#8c510a', label: '−8%' },
      { value: -4, color: '#d8b365', label: '−4%' },
      { value: 0, color: '#f3f1ea', label: '0%' },
      { value: 4, color: '#5ab4ac', label: '+4%' },
      { value: 8, color: '#01665e', label: '+8%' },
    ],
  },
  {
    id: 'secos',
    group: 'chuva',
    mapKind: 'choropleth',
    label: 'Meses Secos no Ano',
    shortLabel: 'Meses secos',
    unit: 'meses < 60 mm',
    description:
      'Meses com média climatológica inferior a 60 mm na sede municipal (CHIRPS v3.0, 1981–2025).',
    sourceNote: 'CHIRPS v3.0 (0,05°) · 1981–2025',
    stops: [
      { value: 0, color: '#2d7a64', label: '0' },
      { value: 2, color: '#94c5a3', label: '2' },
      { value: 4, color: '#ebd494', label: '4' },
      { value: 6, color: '#df9152', label: '6' },
      { value: 9, color: '#9e3a26', label: '9+' },
    ],
  },
];

const monthlyCache = new Map<string, Record<string, MunicipalityMonthly>>();
let topo3dPromise: Promise<{ cubes: Topo3dCubes; meta: Topo3dMeta }> | null = null;
const DATA_BASE = `${import.meta.env.BASE_URL}data`;

export async function loadInitialData(): Promise<{
  municipalities: MunicipalitySummary[];
  stations: ObservedStation[];
  rainCube: RainCube;
  ufsGeoJson: GeoJSON.FeatureCollection;
  topoJson: Record<string, unknown>;
}> {
  const [munRes, stnRes, ufRes, topoRes, pBinRes] = await Promise.all([
    fetch(`${DATA_BASE}/municipios_chirps.json`),
    fetch(`${DATA_BASE}/stations_obs.json`),
    fetch(`${DATA_BASE}/br_ufs.geojson`),
    fetch(`${DATA_BASE}/br_municipios_topo.json`),
    fetch(`${DATA_BASE}/cubes/chirps_annual_u16.bin`),
  ]);

  const [munJson, stnJson, ufsGeoJson, topoJson, pBuf] = await Promise.all([
    munRes.json(),
    stnRes.json(),
    ufRes.json(),
    topoRes.json(),
    pBinRes.arrayBuffer(),
  ]);

  const municipalities = munJson.items as MunicipalitySummary[];
  const rainCube: RainCube = {
    nMuns: municipalities.length,
    chirpsAnn: new Uint16Array(pBuf),
  };

  return {
    municipalities,
    stations: stnJson.items as ObservedStation[],
    rainCube,
    ufsGeoJson,
    topoJson,
  };
}

/** Lazy-loaded strictly when ?modo=grade is activated (0 bytes fetched on default station-only site). */
export function loadTopo3dData(nMuns: number): Promise<{ cubes: Topo3dCubes; meta: Topo3dMeta }> {
  if (!topo3dPromise) {
    topo3dPromise = Promise.all([
      fetch(`${DATA_BASE}/cubes/topo3d_tmean_i16.bin`).then((r) => r.arrayBuffer()),
      fetch(`${DATA_BASE}/cubes/topo3d_h32_u16.bin`).then((r) => r.arrayBuffer()),
      fetch(`${DATA_BASE}/cubes/topo3d_elev_u16.bin`).then((r) => r.arrayBuffer()),
      fetch(`${DATA_BASE}/topo3d_meta.json`).then((r) => r.json() as Promise<Topo3dMeta>),
    ]).then(([tBuf, hBuf, eBuf, meta]) => ({
      cubes: {
        nMuns,
        tmeanAnn: new Int16Array(tBuf),
        h32Ann: new Uint16Array(hBuf),
        elevM: new Uint16Array(eBuf),
      },
      meta,
    }));
  }
  return topo3dPromise;
}

export async function loadMunMonthly(uf: string, id: string): Promise<MunicipalityMonthly | null> {
  if (!monthlyCache.has(uf)) {
    const res = await fetch(`${DATA_BASE}/series/${uf}.json`);
    if (!res.ok) return null;
    monthlyCache.set(uf, (await res.json()) as Record<string, MunicipalityMonthly>);
  }
  return monthlyCache.get(uf)?.[id] ?? null;
}

export function sliceMunRain(cube: RainCube, munIdx: number): number[] {
  const base = munIdx * 45;
  const rain: number[] = new Array(45);
  for (let i = 0; i < 45; i++) {
    rain[i] = cube.chirpsAnn[base + i];
  }
  return rain;
}

export function sliceTopo3dAnnual(cubes: Topo3dCubes, munIdx: number): { tmean: number[]; h32: number[] } {
  const base = munIdx * 45;
  const tmean: number[] = new Array(45);
  const h32: number[] = new Array(45);
  for (let i = 0; i < 45; i++) {
    tmean[i] = Number((cubes.tmeanAnn[base + i] * 0.01).toFixed(2));
    h32[i] = cubes.h32Ann[base + i];
  }
  return { tmean, h32 };
}
