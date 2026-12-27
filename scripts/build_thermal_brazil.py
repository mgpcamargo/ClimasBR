#!/usr/bin/env python3
"""Extract 1981-2025 daily NASA POWER (MERRA-2, 0.5 x 0.625 deg) temperature &
extreme-rain climatology for ALL 5,570 Brazilian municipalities directly from
the public NASA POWER Cloud-Optimized Zarr store on AWS S3.

Updates:
- web/public/data/municipios_chirps.json  (enriched with full 1981-2025 thermal metrics + combined subtlety)
- web/public/data/series/<UF>.json        (compact deduplicated per-cell thermal monthly/annual series + CHIRPS series)
"""

from __future__ import annotations

import datetime as dt
import json
import math
from pathlib import Path
from typing import Any

import fsspec
import numpy as np
import zarr
from scipy.stats import kendalltau, theilslopes

ROOT = Path(__file__).resolve().parents[1]
OUT_PUBLIC = ROOT / "web" / "public" / "data"

ZARR_URL = "https://nasa-power.s3.amazonaws.com/merra2/temporal/power_merra2_daily_temporal_utc.zarr"
BBOX_LAT = (-34.5, 6.0)
BBOX_LON = (-74.5, -32.0)
YEARS = list(range(1981, 2026))  # 45 complete calendar years


def main() -> None:
    print("1/5 Opening public NASA POWER MERRA-2 Zarr store...", flush=True)
    mapper = fsspec.get_mapper(ZARR_URL)
    store = zarr.open_consolidated(mapper, mode="r")

    lats_all = np.asarray(store["lat"][:], dtype=np.float64)
    lons_all = np.asarray(store["lon"][:], dtype=np.float64)
    time_days = np.asarray(store["time"][:], dtype=np.int64)

    # Exact date array: "days since 1980-12-31"
    epoch = dt.date(1980, 12, 31)
    dates = [epoch + dt.timedelta(days=int(d)) for d in time_days]
    years_all = np.array([d.year for d in dates], dtype=np.int32)
    months_all = np.array([d.month for d in dates], dtype=np.int32)

    t_idx = np.where((years_all >= 1981) & (years_all <= 2025))[0]
    t0, t1 = int(t_idx[0]), int(t_idx[-1]) + 1
    years_sub = years_all[t0:t1]
    months_sub = months_all[t0:t1]
    print(f"    Time slice: {dates[t0]} to {dates[t1 - 1]} ({t1 - t0} daily steps)", flush=True)

    lat_idx = np.where((lats_all >= BBOX_LAT[0]) & (lats_all <= BBOX_LAT[1]))[0]
    lon_idx = np.where((lons_all >= BBOX_LON[0]) & (lons_all <= BBOX_LON[1]))[0]
    i0, i1 = int(lat_idx[0]), int(lat_idx[-1]) + 1
    j0, j1 = int(lon_idx[0]), int(lon_idx[-1]) + 1
    lats = lats_all[i0:i1]
    lons = lons_all[j0:j1]
    print(f"    Brazil grid slice: lat={len(lats)} ({lats[0]}..{lats[-1]}), lon={len(lons)} ({lons[0]}..{lons[-1]})", flush=True)

    # Load existing 5,570-municipality CHIRPS summary
    chirps_path = OUT_PUBLIC / "municipios_chirps.json"
    chirps_doc = json.loads(chirps_path.read_text(encoding="utf-8"))
    muns: list[dict[str, Any]] = chirps_doc["items"]

    # Map every municipality to its nearest MERRA-2 grid cell
    mun_cells: list[tuple[int, int]] = []
    unique_cells: set[tuple[int, int]] = set()
    for m in muns:
        ci = int(np.argmin(np.abs(lats - m["lat"])))
        cj = int(np.argmin(np.abs(lons - m["lon"])))
        mun_cells.append((ci, cj))
        unique_cells.add((ci, cj))
    print(f"    Mapped {len(muns)} municipalities to {len(unique_cells)} unique MERRA-2 grid cells.", flush=True)

    print("2/5 Downloading Brazil 1981-2025 daily cubes (T2M, T2M_MAX, T2M_MIN, PRECTOTCORR)...", flush=True)
    t2m = np.asarray(store["T2M"][t0:t1, i0:i1, j0:j1], dtype=np.float32)
    print(f"    T2M loaded: shape={t2m.shape}, units={store['T2M'].attrs.get('units')}", flush=True)
    tmax = np.asarray(store["T2M_MAX"][t0:t1, i0:i1, j0:j1], dtype=np.float32)
    print(f"    T2M_MAX loaded: shape={tmax.shape}", flush=True)
    tmin = np.asarray(store["T2M_MIN"][t0:t1, i0:i1, j0:j1], dtype=np.float32)
    print(f"    T2M_MIN loaded: shape={tmin.shape}", flush=True)
    pr = np.asarray(store["PRECTOTCORR"][t0:t1, i0:i1, j0:j1], dtype=np.float32)
    print(f"    PRECTOTCORR loaded: shape={pr.shape}", flush=True)

    # Auto-convert Kelvin -> Celsius if needed
    if float(np.nanmean(t2m)) > 150.0:
        t2m = t2m - 273.15
        tmax = tmax - 273.15
        tmin = tmin - 273.15

    # Clean fill values
    for arr in (t2m, tmax, tmin):
        arr[arr < -100.0] = np.nan
    pr[pr < 0.0] = np.nan

    print("3/5 Computing climatology, warming slopes, hot-day shifts, and thermal regularity...", flush=True)
    year_masks = [years_sub == y for y in YEARS]
    month_masks = [months_sub == m for m in range(1, 13)]
    yrs_f = np.asarray(YEARS, dtype=np.float64)

    # Pre-aggregate all grid cells across time with vectorized NumPy
    m_tmean_grid = np.stack([np.nanmean(t2m[msk], axis=0) for msk in month_masks], axis=0)  # (12, ny, nx)
    m_tmax_grid = np.stack([np.nanmean(tmax[msk], axis=0) for msk in month_masks], axis=0)
    m_tmin_grid = np.stack([np.nanmean(tmin[msk], axis=0) for msk in month_masks], axis=0)
    diu_grid = np.nanmean(tmax - tmin, axis=0)  # (ny, nx)

    y_tmean_grid = np.stack([np.nanmean(t2m[msk], axis=0) for msk in year_masks], axis=0)  # (45, ny, nx)
    y_hot32_grid = np.stack([np.sum(tmax[msk] >= 32.0, axis=0) for msk in year_masks], axis=0)
    y_hot35_grid = np.stack([np.sum(tmax[msk] >= 35.0, axis=0) for msk in year_masks], axis=0)
    y_rx1_grid = np.stack([np.nanmax(pr[msk], axis=0) for msk in year_masks], axis=0)

    cell_metrics: dict[tuple[int, int], dict[str, Any]] = {}
    cell_series: dict[str, dict[str, Any]] = {}

    for ci, cj in sorted(unique_cells):
        ckey = f"{ci}_{cj}"
        ytm = y_tmean_grid[:, ci, cj].astype(np.float64)
        yh32 = y_hot32_grid[:, ci, cj].astype(np.float64)
        yh35 = y_hot35_grid[:, ci, cj].astype(np.float64)
        yrx1 = y_rx1_grid[:, ci, cj].astype(np.float64)

        mtm = [round(float(v), 1) for v in m_tmean_grid[:, ci, cj]]
        mtx = [round(float(v), 1) for v in m_tmax_grid[:, ci, cj]]
        mtn = [round(float(v), 1) for v in m_tmin_grid[:, ci, cj]]

        t_slope, _, _, _ = theilslopes(ytm, yrs_f)
        t_tr_dec = float(t_slope * 10.0)
        _, t_pval = kendalltau(yrs_f, ytm)
        t_pval = float(t_pval) if math.isfinite(t_pval) else 1.0

        t_mean_all = float(np.mean(ytm))
        t_81_10 = float(np.mean(ytm[:30]))
        t_11_25 = float(np.mean(ytm[30:]))
        t_std = float(np.std(ytm, ddof=1))

        h32_all = float(np.mean(yh32))
        h32_early = float(np.mean(yh32[:15]))
        h32_recent = float(np.mean(yh32[30:]))
        h35_all = float(np.mean(yh35))
        rx1_med = float(np.median(yrx1))
        season_amp = max(mtm) - min(mtm)
        diu_amp = float(diu_grid[ci, cj])

        # Transparent Thermal Regularity & Subtlety Score (0-100):
        # 30% mild annual temperature (centered at 20.5 C)
        # 30% low recent extreme heat burden (days >= 32 C in 2011-2025)
        # 25% low 45-yr warming rate (Theil-Sen C/decade)
        # 15% small recent jump in hot days (1981-1995 -> 2011-2025)
        c_temp = 1.0 - min(max(abs(t_mean_all - 20.5) / 8.5, 0.0), 1.0)
        c_hot = 1.0 - min(max(h32_recent / 120.0, 0.0), 1.0)
        c_warm = 1.0 - min(max((t_tr_dec - 0.08) / 0.42, 0.0), 1.0)
        c_jump = 1.0 - min(max(max(0.0, h32_recent - h32_early) / 45.0, 0.0), 1.0)
        ts = round(100.0 * (0.30 * c_temp + 0.30 * c_hot + 0.25 * c_warm + 0.15 * c_jump), 1)

        cell_metrics[(ci, cj)] = {
            "ck": ckey,
            "tm": round(t_mean_all, 1),
            "t81": round(t_81_10, 1),
            "t11": round(t_11_25, 1),
            "tsd": round(t_std, 2),
            "ttr": round(t_tr_dec, 2),
            "tpv": round(t_pval, 4),
            "h32": round(h32_all, 1),
            "h32e": round(h32_early, 1),
            "h32r": round(h32_recent, 1),
            "h35": round(h35_all, 1),
            "amp": round(season_amp, 1),
            "diu": round(diu_amp, 1),
            "rx1": round(rx1_med, 1),
            "ts": ts,
        }

        cell_series[ckey] = {
            "mtm": mtm,
            "mtx": mtx,
            "mtn": mtn,
            "ytm": [round(float(v), 2) for v in ytm],
            "yh32": [int(round(v)) for v in yh32],
        }

    print("4/5 Writing enriched 5,570-municipality dataset and deduplicated state shards...", flush=True)
    uf_cell_keys: dict[str, set[str]] = {}
    for m, cell_ij in zip(muns, mun_cells):
        cm = cell_metrics[cell_ij]
        m["ck"] = cm["ck"]
        m["tm"] = cm["tm"]
        m["t81"] = cm["t81"]
        m["t11"] = cm["t11"]
        m["tsd"] = cm["tsd"]
        m["ttr"] = cm["ttr"]
        m["tpv"] = cm["tpv"]
        m["h32"] = cm["h32"]
        m["h32e"] = cm["h32e"]
        m["h32r"] = cm["h32r"]
        m["h35"] = cm["h35"]
        m["amp"] = cm["amp"]
        m["diu"] = cm["diu"]
        m["rx1"] = cm["rx1"]
        m["ts"] = cm["ts"]
        # Combined historical subtlety: 55% thermal regularity + 45% rainfall regularity
        m["sub"] = round(0.55 * cm["ts"] + 0.45 * float(m["st"]), 1)
        uf_cell_keys.setdefault(m["uf"], set()).add(cm["ck"])

    chirps_doc["meta"]["thermal_source"] = "NASA POWER MERRA-2 Daily Zarr (0.5 x 0.625 deg, 1981-2025)"
    chirps_doc["meta"]["n_merra2_cells"] = len(unique_cells)
    chirps_path.write_text(
        json.dumps(chirps_doc, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # Embed deduplicated MERRA-2 thermal series inside each state's series/<UF>.json
    for uf, ckeys in uf_cell_keys.items():
        s_path = OUT_PUBLIC / "series" / f"{uf}.json"
        raw_uf = json.loads(s_path.read_text(encoding="utf-8"))
        # Support re-runs whether already wrapped or legacy flat dict
        mun_dict = raw_uf["muns"] if "muns" in raw_uf and "cells" in raw_uf else raw_uf
        wrapped = {
            "muns": mun_dict,
            "cells": {ck: cell_series[ck] for ck in sorted(ckeys)},
        }
        s_path.write_text(json.dumps(wrapped, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Cross-check against benchmark_cities_power.json (Point API vs S3 Zarr)
    print("5/5 Cross-check S3 Zarr vs NASA POWER Point API (QA Spot Check):", flush=True)
    bench = json.loads((OUT_PUBLIC / "benchmark_cities_power.json").read_text(encoding="utf-8"))
    bench_by_id = {b["id"]: b for b in bench["items"]}
    mun_by_id = {m["id"]: m for m in muns}
    for cid in ["4106902", "3550308", "1302603", "2211001", "4209300", "2606002"]:
        m = mun_by_id[cid]
        b = bench_by_id.get(cid)
        b_str = f"API: T={b['tm']} ({b['ttr']:+.2f}/dec)" if b else "API: n/a"
        print(
            f"    {m['n']} ({m['uf']}): Zarr T={m['tm']}°C ({m['ttr']:+.2f}°C/dec, p={m['tpv']:.4f}) | "
            f">=32°C {m['h32e']}->{m['h32r']} | ts={m['ts']} | st={m['st']} | sub={m['sub']} || {b_str}"
        )

    # Show national top 10 by Thermal Regularity and Combined Subtlety
    top_ts = sorted(muns, key=lambda r: r["ts"], reverse=True)[:8]
    print("\nTop 8 Municipalities by Thermal Regularity (ts):")
    for r in top_ts:
        print(f"    {r['n']} ({r['uf']}): ts={r['ts']} | T={r['tm']}°C ({r['ttr']:+.2f}/dec) | >=32°C {r['h32e']}->{r['h32r']}")

    top_sub = sorted(muns, key=lambda r: r["sub"], reverse=True)[:8]
    print("\nTop 8 Municipalities by Combined Subtlety (sub):")
    for r in top_sub:
        print(f"    {r['n']} ({r['uf']}): sub={r['sub']} (ts={r['ts']}, st={r['st']}) | T={r['tm']}°C ({r['ttr']:+.2f}/dec) | P={r['pa']}mm ({r['tr']:+.1f}%/dec)")
    print("DONE.")


if __name__ == "__main__":
    main()
