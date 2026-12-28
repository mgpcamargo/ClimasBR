import type {
  LayerSpec,
  MunicipalityMonthly,
  MunicipalitySummary,
  ObservedStation,
  ValidationSummary,
} from '../types';
import type { AnnualCubes } from './windowStats';

export const MAP_LAYERS: LayerSpec[] = [
  {
    id: 'combinado',
    group: 'regularidade',
    label: 'Clima Mais Sutil',
    shortLabel: 'Clima mais sutil',
    unit: 'índice 0–100',
    stationColorMetric: 'ts',
    description:
      'Combina regularidade térmica (55%, BR-DWGD 0,1° interpolado de termômetros brasileiros) com regularidade de chuva (45%, CHIRPS v3.0 0,05°) no período selecionado.',
    sourceNote: 'BR-DWGD v3.2.4 (0,1°) + CHIRPS v3.0 (0,05°) · 5.570 sedes',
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
    group: 'regularidade',
    label: 'Regularidade Térmica',
    shortLabel: 'Reg. térmica',
    unit: 'índice 0–100',
    stationColorMetric: 'ts',
    description:
      'Média amena (~20,5 °C), baixa carga de dias ≥ 32 °C, menor aquecimento e pequeno salto de calor no período selecionado (BR-DWGD 0,1°).',
    sourceNote: 'BR-DWGD v3.2.4 (0,1°, estações brasileiras) · 5.570 sedes',
    stops: [
      { value: 20, color: '#9e2f24', label: '20 · intenso' },
      { value: 42, color: '#dc854c', label: '42' },
      { value: 60, color: '#ebd9a6', label: '60' },
      { value: 76, color: '#79b2a4', label: '76' },
      { value: 90, color: '#1f6461', label: '90+ · estável' },
    ],
  },
  {
    id: 'reg_chuva',
    group: 'regularidade',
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
    id: 'calor32',
    group: 'fisica',
    label: 'Dias Quentes (≥ 32 °C)',
    shortLabel: '≥ 32 °C',
    unit: 'dias / ano',
    stationColorMetric: 'h32',
    description:
      'Média anual de dias com temperatura máxima ≥ 32 °C no período selecionado (BR-DWGD 0,1° com termômetros diretos sobrepostos; alterne em “Estações”).',
    sourceNote: 'BR-DWGD v3.2.4 (0,1°) · dias/ano ≥ 32 °C',
    stops: [
      { value: 0, color: '#216e60', label: '0' },
      { value: 30, color: '#8cc4ab', label: '30' },
      { value: 90, color: '#edd48a', label: '90' },
      { value: 160, color: '#de7841', label: '160' },
      { value: 250, color: '#8c1d18', label: '250+' },
    ],
  },
  {
    id: 'aquecimento',
    group: 'fisica',
    label: 'Aquecimento no Período',
    shortLabel: 'Aquecimento',
    unit: '°C / década',
    needsTrend: true,
    stationColorMetric: 'ttr',
    description:
      'Inclinação Theil-Sen da temperatura média anual na janela selecionada (requer ≥ 10 anos).',
    sourceNote: 'BR-DWGD v3.2.4 (0,1°) · Theil-Sen',
    stops: [
      { value: 0.0, color: '#45948c', label: '0,0°' },
      { value: 0.15, color: '#e2ebe4', label: '+0,15°' },
      { value: 0.30, color: '#efc67d', label: '+0,30°' },
      { value: 0.45, color: '#cb4f2e', label: '+0,45°' },
      { value: 0.60, color: '#7a1618', label: '+0,60°+' },
    ],
  },
  {
    id: 'tend_chuva',
    group: 'fisica',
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
    group: 'fisica',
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
const DATA_BASE = `${import.meta.env.BASE_URL}data`;

export async function loadInitialData(): Promise<{
  municipalities: MunicipalitySummary[];
  validation: ValidationSummary | null;
  stations: ObservedStation[];
  cubes: AnnualCubes;
  ufsGeoJson: GeoJSON.FeatureCollection;
  topoJson: Record<string, unknown>;
}> {
  const [munRes, stnRes, ufRes, topoRes, pBinRes, tBinRes, hBinRes, rBinRes] = await Promise.all([
    fetch(`${DATA_BASE}/municipios_chirps.json`),
    fetch(`${DATA_BASE}/stations_obs.json`),
    fetch(`${DATA_BASE}/br_ufs.geojson`),
    fetch(`${DATA_BASE}/br_municipios_topo.json`),
    fetch(`${DATA_BASE}/cubes/chirps_annual_u16.bin`),
    fetch(`${DATA_BASE}/cubes/brdwgd_tmean_i16.bin`),
    fetch(`${DATA_BASE}/cubes/brdwgd_h32_u16.bin`),
    fetch(`${DATA_BASE}/cubes/brdwgd_rx1_u16.bin`),
  ]);

  const [munJson, stnJson, ufsGeoJson, topoJson, pBuf, tBuf, hBuf, rBuf] = await Promise.all([
    munRes.json(),
    stnRes.json(),
    ufRes.json(),
    topoRes.json(),
    pBinRes.arrayBuffer(),
    tBinRes.arrayBuffer(),
    hBinRes.arrayBuffer(),
    rBinRes.arrayBuffer(),
  ]);

  const municipalities = munJson.items as MunicipalitySummary[];
  const cubes: AnnualCubes = {
    nMuns: municipalities.length,
    chirpsAnn: new Uint16Array(pBuf),
    tmeanAnn: new Int16Array(tBuf),
    h32Ann: new Uint16Array(hBuf),
    rx1Ann: new Uint16Array(rBuf),
  };

  return {
    municipalities,
    validation: (munJson.meta?.validation ?? null) as ValidationSummary | null,
    stations: stnJson.items as ObservedStation[],
    cubes,
    ufsGeoJson,
    topoJson,
  };
}

export async function loadMunMonthly(uf: string, id: string): Promise<MunicipalityMonthly | null> {
  if (!monthlyCache.has(uf)) {
    const res = await fetch(`${DATA_BASE}/series/${uf}.json`);
    if (!res.ok) return null;
    monthlyCache.set(uf, (await res.json()) as Record<string, MunicipalityMonthly>);
  }
  return monthlyCache.get(uf)?.[id] ?? null;
}

export function sliceMunAnnual(cubes: AnnualCubes, munIdx: number) {
  const base = munIdx * 45;
  const rain: number[] = new Array(45);
  const tmean: number[] = new Array(45);
  const h32: number[] = new Array(45);
  const rx1: number[] = new Array(45);
  for (let i = 0; i < 45; i++) {
    rain[i] = cubes.chirpsAnn[base + i];
    tmean[i] = Number((cubes.tmeanAnn[base + i] * 0.01).toFixed(2));
    h32[i] = cubes.h32Ann[base + i];
    rx1[i] = Number((cubes.rx1Ann[base + i] * 0.1).toFixed(1));
  }
  return { rain, tmean, h32, rx1 };
}
