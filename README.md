# ClimasBR — Climatologia Histórica Observada do Brasil (1981–2025)

Mapa interativo minimalista para explorar a climatologia histórica do Brasil (`1981–2025`) com **zero interpolação espacial de temperatura** — usando exclusivamente medições diretas de termômetros brasileiros (INMET e redes estaduais) para temperatura e **`CHIRPS v3.0`** (`0,05°`) para precipitação nos 5.570 municípios, com janela temporal dinâmica `[1981 ↔ 2025]` recalculada em tempo real no navegador.

**Demo ao vivo (GitHub Pages):**
- **Versão padrão (estritamente termômetros reais, zero interpolação térmica):** https://mgpcamargo.github.io/ClimasBR/
- **Versão alternativa (grade topográfica 3D homogeneizada para todos os 5.570 municípios):** https://mgpcamargo.github.io/ClimasBR/?modo=grade

## Fontes de dados e rigor metodológico

- **Temperatura observada (padrão — zero interpolação):** **835 estações meteorológicas reais** (`BR-DWGD v3.2.4 observed_data/Tmax.npz` e `Tmin.npz`, Xavier et al., *International Journal of Climatology*, 2022/2025). Apenas anos estritamente completos (`≥ 320` dias válidos e `≥ 20` dias em cada um dos 12 meses) entram nas médias; lacunas históricas são preservadas sem preenchimento.
- **Grade topográfica 3D homogeneizada (`?modo=grade`):** interpolação com altitude real de cada sede municipal (AWS Terrarium DEM ~270 m), distância topográfica 3D (`α = 120 km/km`), gradientes térmicos empíricos brasileiros (`Γ Tméd = 5,4 °C/km`, `Γ Tmáx = 6,0 °C/km`), 902 estações alinhadas e campo de anomalia de 207 séries longas (eliminando tanto a contaminação serra/baixada no Rio de Janeiro quanto saltos artificiais de rede). Validação cruzada *leave-one-out* (`n = 704` estações, `2011–2025`): `Tméd MAE = 0,38 °C` (`R² = 0,977`), `≥ 32 °C MAE = 19,7 d/ano` (`viés +1,2 d`, `R² = 0,915`).
- **Vista de satélite e inclinação 3D:** botão `Satélite` (Esri World Imagery) + bússola e inclinação interativa (botão direito ou `Ctrl + arrastar` no mapa).
- **Janela dinâmica `[1981 ↔ 2025]`:** as estações aparecem e desaparecem automaticamente conforme atingem `≥ 50%` de anos completos na janela escolhida (padrão `2008–2025` com `402` estações cobrindo todas as 27 capitais; atalhos de 1 clique para `1981–2025` com `174` séries longas e `1991–2020`).
- **Precipitação (`1981–2025`, 5.570 municípios):** **`CHIRPS v3.0`** (`0,05° ≈ 5,5 km`, UC Santa Barbara Climate Hazards Center), média espacial 3×3 centrada na coordenada oficial da **sede municipal** (IBGE), recalculada dinamicamente via cubo binário compacto (`5.570 × 45` anos, `501 KB`).
- **Estatística em tempo real no navegador:** inclinação exata de **Theil-Sen** (quickselect) e teste bilateral de **Mann-Kendall** calculados diretamente no cliente, sem servidor backend.

## Como executar localmente

```bash
cd web
npm install
npm run dev
# Acesse http://localhost:5178
```

## Limites metodológicos

- Sem interpolação de temperatura, municípios sem estação qualificada a `≤ 10,5 km` da sede exibem apenas os indicadores de chuva (CHIRPS v3.0) e permitem inspecionar manualmente a estação real mais próxima.
- Em metrópoles com relevo ou frente costeira forte (ex.: Rio de Janeiro — Saúde/Centro e Vila Militar com `123–128 d/ano ≥ 32 °C` vs. Forte de Copacabana com `43 d/ano` e Alto da Boa Vista a `356 m` com `51 d/ano`), cada estação aparece separadamente sem mascarar o calor urbano por médias espaciais.
- Janelas curtas (`< 15` anos) são sensíveis à variabilidade interanual (ENSO); abaixo de `10` anos, as tendências são ocultadas automaticamente.
- A estabilidade climática histórica não substitui projeções futuras (CMIP6) nem mapeamentos locais de inundação ou deslizamento.
