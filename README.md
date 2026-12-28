# ClimasBR — Climatologia Histórica do Brasil (1981–2025)

Mapa interativo minimalista dos **5.570 municípios brasileiros** para explorar a climatologia histórica (`1981–2025`), ajustar dinamicamente a janela de anos (`[1981 ↔ 2025]`) e inspecionar tanto a grade terrestre de alta resolução quanto as medições diretas de termômetros brasileiros.

**Demo ao vivo (GitHub Pages):** https://mgpcamargo.github.io/ClimasBR/

## Fontes de dados e validação

- **Temperatura e chuva diária extrema (`Rx1day`, `1981–2025`)**: **`BR-DWGD v3.2.4`** (Xavier, A. C., Scanlon, B. R., King, C. W., & Alves, A. I., *International Journal of Climatology*, 2022; atualizado 1961–2025, `0,1° ≈ 11 km`, exclusivamente terrestre), interpolado diretamente de 1.194 estações termométricas e ~11.000 pluviômetros brasileiros (INMET, ANA e redes estaduais) e amostrado na coordenada oficial da **sede municipal** (IBGE).
- **Estações observadas diretas (sobrepostas por padrão no mapa + seletor prioritário no painel)**: **835 estações meteorológicas reais** (`BR-DWGD v3.2.4 observed_data/Tmax.npz` e `Tmin.npz`, anos estritamente completos com `≥ 320` dias válidos e `≥ 20` dias em cada um dos 12 meses), filtradas dinamicamente conforme o período selecionado no slider `[startYear, endYear]`. Ao abrir qualquer município com termômetro qualificado a até 15 km (com guarda de microclima acima de 6 km), o painel exibe primeiro a medição direta, mantendo `BR-DWGD 0,1°` a um clique.
- **Precipitação mensal/anual (`1981–2025`)**: **`CHIRPS v3.0`** (`0,05° ≈ 5,5 km`, UC Santa Barbara Climate Hazards Center), média espacial 3×3 (~15 km) centrada na sede municipal.
- **Validação `BR-DWGD v3.2.4` (0,1°) vs. termômetros reais** (`n = 483` estações a `≤ 10 km` da sede municipal, `2011–2025`, `≥ 6` anos completos):
  - Temperatura média: **`MAE = 0,28 °C`**, viés **`−0,02 °C`**, **`R² = 0,984`**
  - Dias com máxima `≥ 32 °C`: **`MAE = 11,9 dias/ano`**, viés **`−3,4 dias/ano`**, **`R² = 0,969`**
- **Estatística dinâmica no navegador**: cubos binários compactos (`5.570 × 45` anos, `~2 MB`) permitem recalcular médias, variabilidade (`CV`), inclinação exata de **Theil-Sen** (via quickselect) e teste bilateral de **Mann-Kendall** em tempo real para qualquer janela `[1981 ↔ 2025]` sem servidor backend.

## Como executar localmente

### 1. Reprocessar dados (opcional — já pré-computados em `web/public/data/`)

```bash
.venv/bin/python scripts/build_v2_brdwgd.py
```

### 2. Rodar a aplicação web

```bash
cd web
npm install
npm run dev
# Acesse http://localhost:5178
```

## Limites metodológicos

- Mesmo a `0,1°` (~11 km), microclimas urbanos ou de relevo íngreme (ex.: Forte de Copacabana vs. Alto da Boa Vista vs. Saúde/Vila Militar no Rio de Janeiro) variam dentro do mesmo município — use o seletor de estações reais no painel da cidade para comparar medições pontuais.
- Janelas curtas (`< 15` anos) são sensíveis à variabilidade interanual (El Niño / La Niña); abaixo de `10` anos, as tendências são ocultadas automaticamente.
- A estabilidade climática histórica (`1981–2025`) não substitui projeções futuras (CMIP6) nem mapeamentos locais de risco de inundação ou deslizamento.
