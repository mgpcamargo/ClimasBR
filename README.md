# ClimasBR — Climatologia Histórica do Brasil (1981–presente)

Mapa interativo minimalista dos **5.570 municípios brasileiros** para explorar a climatologia histórica (`1981–presente`) e identificar onde o clima tem sido historicamente mais ameno e regular.

**Demo ao vivo (GitHub Pages):** https://mgpcamargo.github.io/ClimasBR/

## Fontes de dados e metodologia

- **Precipitação (1981–2025, 45 anos completos)**: `CHIRPS v3.0` mensal (`0,05° ≈ 5,5 km`, UC Santa Barbara Climate Hazards Center), vinculado via symlink relativo (`data/raw/chirps_v3_monthly`) ao Data Hub centralizado (`~/Desktop/Projects/Data/01_Precipitation/CHIRPS_v3_Global/monthly`). Para cada município do IBGE, extrai-se a média espacial 3×3 (~15 km) sobre pixels terrestres válidos centrados no centroide municipal.
- **Temperatura e extremos diários (1981–presente)**: reanálise `NASA POWER (MERRA-2 / GEOS-IT, 0,5°)` via `power.larc.nasa.gov`. 63 cidades de referência (27 capitais + 36 serras, litorais e polos regionais) são pré-computadas em `web/public/data/benchmark_cities_power.json`; qualquer outro dos 5.570 municípios é carregado sob demanda ao clicar e armazenado em cache local no navegador.
- **Limites geográficos**: malhas oficiais do IBGE (municípios em TopoJSON e estados em GeoJSON).
- **Estatística de tendência**: inclinação não-paramétrica de **Theil-Sen** (`°C/década` e `%/década`) e teste bilateral de **Mann-Kendall** calculados estritamente sobre os **45 anos completos (1981–2025)**. Dados parciais do ano corrente (2026) são exibidos separadamente para evitar viés de ano incompleto.

## Como executar localmente

### 1. Reprocessar dados (opcional — já pré-computados em `web/public/data/`)

```bash
.venv/bin/python scripts/build_climatology.py
.venv/bin/python scripts/build_power_benchmarks.py
```

### 2. Rodar a aplicação web

```bash
cd web
npm install
npm run dev
# Acesse http://localhost:5178
```

## Limite metodológico

A regularidade climática histórica (`1981–2025`) ajuda a identificar onde o clima foi mais sutil nas últimas quatro décadas e meia, mas não substitui projeções climáticas futuras (CMIP6) nem vistorias locais de risco de inundação, deslizamento ou ilha de calor urbana.
