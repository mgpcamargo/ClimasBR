#!/usr/bin/env python3
"""Fetch 1981-2025 daily NASA POWER (MERRA-2) temperature & extreme-rain benchmarks
for 63 diverse Brazilian cities (all 27 capitals + 36 highland, coastal, and
interior relocation candidates).

Computes exact 1981-2025 thermal mildness, warming slope (Theil-Sen + Mann-Kendall),
hot-day shifts (>=32 C and >=35 C), seasonal & diurnal amplitude, and median annual
maximum daily rainfall (Rx1day).
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import math
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import numpy as np
from scipy.stats import kendalltau, theilslopes

ROOT = Path(__file__).resolve().parents[1]
OUT_PUBLIC = ROOT / "web" / "public" / "data"

BENCHMARK_IBGE_IDS = [
    # 27 Capitals
    "1100205",  # Porto Velho RO
    "1200401",  # Rio Branco AC
    "1302603",  # Manaus AM
    "1400100",  # Boa Vista RR
    "1501402",  # Belém PA
    "1600303",  # Macapá AP
    "1721000",  # Palmas TO
    "2111300",  # São Luís MA
    "2211001",  # Teresina PI
    "2304400",  # Fortaleza CE
    "2408102",  # Natal RN
    "2507507",  # João Pessoa PB
    "2611606",  # Recife PE
    "2704302",  # Maceió AL
    "2800308",  # Aracaju SE
    "2927408",  # Salvador BA
    "3106200",  # Belo Horizonte MG
    "3205309",  # Vitória ES
    "3304557",  # Rio de Janeiro RJ
    "3550308",  # São Paulo SP
    "4106902",  # Curitiba PR
    "4205407",  # Florianópolis SC
    "4314902",  # Porto Alegre RS
    "5002704",  # Campo Grande MS
    "5103403",  # Cuiabá MT
    "5208707",  # Goiânia GO
    "5300108",  # Brasília DF
    # 36 Notable highland / mild / coastal / regional relocation candidates
    "3303906",  # Petrópolis RJ
    "3305802",  # Teresópolis RJ
    "3303401",  # Nova Friburgo RJ
    "3509700",  # Campos do Jordão SP
    "3509502",  # Campinas SP
    "3549904",  # São José dos Campos SP
    "3543402",  # Ribeirão Preto SP
    "3548500",  # Santos SP
    "3151800",  # Poços de Caldas MG
    "3146107",  # Ouro Preto MG
    "3136702",  # Juiz de Fora MG
    "3121605",  # Diamantina MG
    "3170206",  # Uberlândia MG
    "3201902",  # Domingos Martins ES
    "4113700",  # Londrina PR
    "4115200",  # Maringá PR
    "4119905",  # Ponta Grossa PR
    "4209102",  # Joinville SC
    "4202404",  # Blumenau SC
    "4209300",  # Lages SC
    "4216008",  # São Joaquim SC
    "4218954",  # Urubici SC
    "4204202",  # Chapecó SC
    "4309100",  # Gramado RS
    "4305108",  # Caxias do Sul RS
    "4302105",  # Bento Gonçalves RS
    "4314407",  # Pelotas RS
    "2606002",  # Garanhuns PE
    "2615706",  # Triunfo PE
    "2305100",  # Guaramiranga CE
    "2933307",  # Vitória da Conquista BA
    "2919306",  # Lençóis BA
    "5217302",  # Pirenópolis GO
    "5103007",  # Chapada dos Guimarães MT
    "5002209",  # Bonito MS
    "1506807",  # Santarém PA
]

YEARS = list(range(1981, 2026))


def fetch_power(city: dict[str, Any]) -> dict[str, Any]:
    params = urllib.parse.urlencode({
        "parameters": "T2M,T2M_MAX,T2M_MIN,PRECTOTCORR",
        "community": "RE",
        "longitude": f"{city['lon']:.4f}",
        "latitude": f"{city['lat']:.4f}",
        "start": "19810101",
        "end": "20251231",
        "format": "JSON",
    })
    url = f"https://power.larc.nasa.gov/api/temporal/daily/point?{params}"
    last_err: Exception | None = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "ClimasBR/1.0"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as err:
            last_err = err
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"NASA POWER failed for {city['n']} ({city['uf']}): {last_err}")


def summarize_power(city: dict[str, Any], raw: dict[str, Any]) -> dict[str, Any]:
    coords = raw["geometry"]["coordinates"]
    elev = round(float(coords[2])) if len(coords) >= 3 else 0
    param = raw["properties"]["parameter"]
    p_t2m = param["T2M"]
    p_tmax = param["T2M_MAX"]
    p_tmin = param["T2M_MIN"]
    p_pr = param["PRECTOTCORR"]

    keys = sorted(p_t2m.keys())
    years = np.array([int(k[:4]) for k in keys], dtype=np.int32)
    months = np.array([int(k[4:6]) for k in keys], dtype=np.int32)

    def clean(d: dict[str, float]) -> np.ndarray:
        arr = np.array([float(d.get(k, -999.0)) for k in keys], dtype=np.float64)
        arr[arr <= -900.0] = np.nan
        return arr

    tmean = clean(p_t2m)
    tmax = clean(p_tmax)
    tmin = clean(p_tmin)
    pr = clean(p_pr)

    m_tmean = [round(float(np.nanmean(tmean[months == m])), 1) for m in range(1, 13)]
    m_tmax = [round(float(np.nanmean(tmax[months == m])), 1) for m in range(1, 13)]
    m_tmin = [round(float(np.nanmean(tmin[months == m])), 1) for m in range(1, 13)]

    yr_tmean = np.empty(len(YEARS), dtype=np.float64)
    yr_hot32 = np.empty(len(YEARS), dtype=np.float64)
    yr_hot35 = np.empty(len(YEARS), dtype=np.float64)
    yr_rx1 = np.empty(len(YEARS), dtype=np.float64)

    for i, y in enumerate(YEARS):
        mask = years == y
        yr_tmean[i] = np.nanmean(tmean[mask])
        yr_hot32[i] = float(np.sum(tmax[mask] >= 32.0))
        yr_hot35[i] = float(np.sum(tmax[mask] >= 35.0))
        yr_rx1[i] = float(np.nanmax(pr[mask]))

    yrs_f = np.asarray(YEARS, dtype=np.float64)
    t_slope, _, _, _ = theilslopes(yr_tmean, yrs_f)
    t_tr_dec = float(t_slope * 10.0)
    _, t_pval = kendalltau(yrs_f, yr_tmean)
    t_pval = float(t_pval) if math.isfinite(t_pval) else 1.0

    t_mean_all = float(np.mean(yr_tmean))
    t_81_10 = float(np.mean(yr_tmean[:30]))
    t_11_25 = float(np.mean(yr_tmean[30:]))
    hot32_all = float(np.mean(yr_hot32))
    hot32_early = float(np.mean(yr_hot32[:15]))
    hot32_recent = float(np.mean(yr_hot32[30:]))
    hot35_all = float(np.mean(yr_hot35))
    rx1_med = float(np.median(yr_rx1))
    season_amp = max(m_tmean) - min(m_tmean)
    diurnal_amp = float(np.nanmean(tmax - tmin))

    c_temp = 1.0 - min(max(abs(t_mean_all - 20.5) / 8.5, 0.0), 1.0)
    c_hot = 1.0 - min(max(hot32_recent / 120.0, 0.0), 1.0)
    c_warm = 1.0 - min(max((t_tr_dec - 0.08) / 0.42, 0.0), 1.0)
    c_jump = 1.0 - min(max(max(0.0, hot32_recent - hot32_early) / 45.0, 0.0), 1.0)
    thermal_subtlety = round(100.0 * (0.30 * c_temp + 0.30 * c_hot + 0.25 * c_warm + 0.15 * c_jump), 1)

    return {
        "id": city["id"],
        "n": city["n"],
        "uf": city["uf"],
        "lat": city["lat"],
        "lon": city["lon"],
        "elev": elev,
        "tm": round(t_mean_all, 1),
        "t81": round(t_81_10, 1),
        "t11": round(t_11_25, 1),
        "ttr": round(t_tr_dec, 2),
        "tpv": round(t_pval, 4),
        "h32": round(hot32_all, 1),
        "h32e": round(hot32_early, 1),
        "h32r": round(hot32_recent, 1),
        "h35": round(hot35_all, 1),
        "amp": round(season_amp, 1),
        "diu": round(diurnal_amp, 1),
        "rx1": round(rx1_med, 1),
        "ts": thermal_subtlety,
        "mtm": m_tmean,
        "mtx": m_tmax,
        "mtn": m_tmin,
        "ytm": [round(float(v), 2) for v in yr_tmean],
        "yh32": [int(round(v)) for v in yr_hot32],
    }


def main() -> None:
    chirps = json.loads((OUT_PUBLIC / "municipios_chirps.json").read_text(encoding="utf-8"))
    by_id = {r["id"]: r for r in chirps["items"]}
    targets = [by_id[cid] for cid in BENCHMARK_IBGE_IDS if cid in by_id]
    print(f"Fetching NASA POWER (MERRA-2) 1981-2025 daily archive for {len(targets)} benchmark cities...", flush=True)

    results: list[dict[str, Any]] = []
    done = 0
    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = {pool.submit(fetch_power, city): city for city in targets}
        for fut in as_completed(futs):
            city = futs[fut]
            raw = fut.result()
            rec = summarize_power(city, raw)
            rec["sub"] = round(0.55 * rec["ts"] + 0.45 * float(city["st"]), 1)
            rec["pa"] = city["pa"]
            rec["ptr"] = city["tr"]
            rec["st"] = city["st"]
            results.append(rec)
            done += 1
            if done % 15 == 0 or done == len(targets):
                print(f"  Completed {done}/{len(targets)}", flush=True)

    results.sort(key=lambda r: r["sub"], reverse=True)
    out_path = OUT_PUBLIC / "benchmark_cities_power.json"
    out_path.write_text(
        json.dumps(
            {
                "meta": {
                    "source": "NASA POWER (MERRA-2, 0.5 deg) + CHIRPS v3.0 (0.05 deg)",
                    "period": "1981-2025",
                    "n_cities": len(results),
                },
                "items": results,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    print("\nTop 10 Most Subtle / Stable Benchmark Cities (1981-2025):")
    for r in results[:10]:
        print(
            f"  {r['n']} ({r['uf']}, {r['elev']}m): sub={r['sub']} | "
            f"T={r['tm']}°C ({r['ttr']:+.2f}°C/dec, p={r['tpv']:.4f}) | >=32°C: {r['h32e']}->{r['h32r']} d/yr | "
            f"P={r['pa']}mm ({r['ptr']:+.1f}%/dec)"
        )
    print("\nBottom 5 Benchmark Cities:")
    for r in results[-5:]:
        print(
            f"  {r['n']} ({r['uf']}, {r['elev']}m): sub={r['sub']} | "
            f"T={r['tm']}°C ({r['ttr']:+.2f}°C/dec, p={r['tpv']:.4f}) | >=32°C: {r['h32e']}->{r['h32r']} d/yr | "
            f"P={r['pa']}mm ({r['ptr']:+.1f}%/dec)"
        )


if __name__ == "__main__":
    main()
