#!/usr/bin/env python3
"""Build Homogenized 3D Elevation-Aware Interpolated Temperature Cubes (ClimasBR ?modo=grade).

Addresses two physical limitations of 2D horizontal daily-Tmax grids (such as BR-DWGD 0.1 deg):
1. Mountain/lowland smearing: incorporates ~270 m Terrarium DEM elevations for all 5,570 IBGE
   municipal seats, 3D topographic distance weighting (alpha_z = 120 km/km), and empirical
   Brazilian environmental lapse rates (Gamma_Tmean = 5.4 C/km, Gamma_Tmax = 6.0 C/km).
2. Threshold variance-compression & station-network step-jumps: aligns 902 Brazilian thermometer
   baselines (post-2000 location when available, avoiding 1980s site relocations such as Rio
   Castelo -> Saude) to a common 1991-2020 climatology using a temporally anchored 207-station
   long-record anomaly field, then evaluates lapse-adjusted exceedance curves directly.

Outputs (lazy-loaded only when ?modo=grade is active):
  - web/public/data/cubes/topo3d_tmean_i16.bin  (5,570 x 45 Int16, C * 100)
  - web/public/data/cubes/topo3d_h32_u16.bin    (5,570 x 45 Uint16, days/yr >= 32 C)
  - web/public/data/cubes/topo3d_elev_u16.bin   (5,570 Uint16, seat elevation in meters)
  - web/public/data/topo3d_meta.json            (exact LOOCV metrics + method metadata)
"""

from __future__ import annotations

import csv
import datetime as dt
import json
import math
import time
from pathlib import Path

import numpy as np
from scipy.stats import pearsonr, theilslopes

ROOT = Path(__file__).resolve().parents[1]
RAW_OBS = ROOT / "data" / "raw" / "br_dwgd_observed"
PROC = ROOT / "data" / "processed"
OUT_PUBLIC = ROOT / "web" / "public" / "data"

YEARS = np.arange(1981, 2026, dtype=np.float64)
THRS = np.arange(16.0, 44.25, 0.25, dtype=np.float32)  # 113 bins, 0.25 C step
IDX_32 = int(round((32.0 - 16.0) * 4.0))
assert THRS[IDX_32] == 32.0

# Empirical Brazilian lapse rates (measured across 930 nearby station pairs <80 km, |dz|>=300 m)
GAMMA_TM = 5.4  # C / km
GAMMA_TX = 6.0  # C / km
ALPHA_Z = 120.0  # 1000 m elevation diff ~= 120 km horizontal separation
D0_KM = 15.0
K_NBRS = 10
K_ANOM = 15
D0_ANOM = 150.0


def interp_anom_series(dk_row: np.ndarray, anom_mat: np.ndarray) -> np.ndarray:
    out = np.zeros(45, dtype=np.float32)
    for yi in range(45):
        av = np.where(np.isfinite(anom_mat[:, yi]))[0]
        da = dk_row[av]
        k = min(K_ANOM, len(da) - 1)
        tk = np.argpartition(da, k)[: K_ANOM]
        w = 1.0 / (da[tk] ** 2 + D0_ANOM ** 2)
        out[yi] = float(np.dot(w, anom_mat[av[tk], yi]) / w.sum())
    return out


def main() -> None:
    t0 = time.time()
    print("1/4 Loading observed Brazilian stations (Tmax.npz / Tmin.npz)...", flush=True)
    tx_f = np.load(RAW_OBS / "Tmax.npz", allow_pickle=True)
    tn_f = np.load(RAW_OBS / "Tmin.npz", allow_pickle=True)
    tx_all, tn_all = tx_f["data"], tn_f["data"]
    lla_tx = tx_f["lat_lon_alt"]
    ids_tx = [str(s).strip() for s in tx_f["ID"]]
    ids_tn = [str(s).strip() for s in tn_f["ID"]]
    tn_map = {sid: i for i, sid in enumerate(ids_tn)}

    d0_date = dt.date(1961, 1, 1)
    yrs_all = np.array([(d0_date + dt.timedelta(days=i)).year for i in range(tx_all.shape[0])], dtype=np.int32)
    m81 = (yrs_all >= 1981) & (yrs_all <= 2025)
    tx81 = tx_all[m81].astype(np.float32)
    tn81 = tn_all[m81].astype(np.float32)
    yrs81 = yrs_all[m81]

    keep_cols, keep_tn, s_lat, s_lon, s_alt, s_ids = [], [], [], [], [], []
    for c, sid in enumerate(ids_tx):
        la, lo, al = float(lla_tx[c, 0]), float(lla_tx[c, 1]), float(lla_tx[c, 2])
        tc = tn_map.get(sid)
        if (
            tc is not None
            and math.isfinite(la)
            and math.isfinite(lo)
            and math.isfinite(al)
            and -34.5 <= la <= 6.0
            and -74.5 <= lo <= -32.0
            and al > -50.0
        ):
            keep_cols.append(c)
            keep_tn.append(tc)
            s_lat.append(la)
            s_lon.append(lo)
            s_alt.append(al)
            s_ids.append(sid)

    tx_m = tx81[:, keep_cols]
    tn_m = tn81[:, keep_tn]
    tm_m = 0.5 * (tx_m + tn_m)
    s_lat = np.array(s_lat, dtype=np.float64)
    s_lon = np.array(s_lon, dtype=np.float64)
    s_alt = np.array(s_alt, dtype=np.float64)
    N = len(s_ids)

    yr_tm = np.full((N, 45), np.nan, dtype=np.float32)
    yr_tx = np.full((N, 45), np.nan, dtype=np.float32)
    yr_hcurve = np.full((N, 45, len(THRS)), np.nan, dtype=np.float32)

    for yi, yr in enumerate(range(1981, 2026)):
        sl = yrs81 == yr
        vtx, vtm = tx_m[sl], tm_m[sl]
        good = np.isfinite(vtm).sum(axis=0) >= 300
        if np.any(good):
            yr_tm[good, yi] = np.nanmean(vtm[:, good], axis=0)
            yr_tx[good, yi] = np.nanmean(vtx[:, good], axis=0)
            tx_g = vtx[:, good]
            scale = 365.25 / np.isfinite(tx_g).sum(axis=0)
            tx_sorted = np.sort(np.where(np.isfinite(tx_g), tx_g, -999.0), axis=0)
            n_days = tx_sorted.shape[0]
            for j, si in enumerate(np.where(good)[0]):
                pos = np.searchsorted(tx_sorted[:, j], THRS, side="left")
                yr_hcurve[si, yi, :] = (n_days - pos) * scale[j]

    # Step 1: Temporally anchored long-record stations (>=22 valid yrs, >=4 in 1981-1995 & >=4 in 2011-2025)
    ny_all = np.sum(np.isfinite(yr_tm), axis=1)
    ny_early = np.sum(np.isfinite(yr_tm[:, :15]), axis=1)
    ny_late = np.sum(np.isfinite(yr_tm[:, 30:]), axis=1)
    long_idx = np.where((ny_all >= 22) & (ny_early >= 4) & (ny_late >= 4))[0]

    anom_tm = np.full((len(long_idx), 45), np.nan, dtype=np.float32)
    anom_tx = np.full((len(long_idx), 45), np.nan, dtype=np.float32)
    for k, i in enumerate(long_idx):
        ref_m = np.isfinite(yr_tm[i, 10:40])
        if ref_m.sum() >= 12:
            b_tm = float(np.nanmean(yr_tm[i, 10:40]))
            b_tx = float(np.nanmean(yr_tx[i, 10:40]))
        else:
            b_tm = float(np.nanmean(yr_tm[i]))
            b_tx = float(np.nanmean(yr_tx[i]))
        anom_tm[k] = yr_tm[i] - b_tm
        anom_tx[k] = yr_tx[i] - b_tx

    # Align all stations with >= 5 valid years to homogeneous 1991-2020 baseline.
    # Use post-2000 observations when >= 5 valid years exist since 2001 (avoids 1980s station relocations).
    active_idx = np.where(ny_all >= 5)[0]
    dx_sl = (s_lon[:, None] - s_lon[long_idx][None, :]) * 111.32 * np.cos(
        np.radians(0.5 * (s_lat[:, None] + s_lat[long_idx][None, :]))
    )
    dy_sl = (s_lat[:, None] - s_lat[long_idx][None, :]) * 110.57
    dk_sl = np.hypot(dx_sl, dy_sl)

    stn_base_tm = np.full(N, np.nan, dtype=np.float32)
    stn_base_hcurve = np.full((N, len(THRS)), np.nan, dtype=np.float32)

    for i in active_idx:
        a_tm_i = interp_anom_series(dk_sl[i], anom_tm)
        a_tx_i = interp_anom_series(dk_sl[i], anom_tx)
        ok_all = np.isfinite(yr_tm[i])
        ok_mod = ok_all.copy()
        ok_mod[:20] = False  # 2001-2025
        ok = ok_mod if ok_mod.sum() >= 5 else ok_all

        stn_base_tm[i] = float(np.mean(yr_tm[i, ok] - a_tm_i[ok]))
        mean_atx = float(np.mean(a_tx_i[ok]))
        raw_c = np.mean(yr_hcurve[i, ok, :], axis=0)
        f = np.clip((THRS + mean_atx - 16.0) * 4.0, 0.0, len(THRS) - 1.0001)
        k0 = f.astype(np.int32)
        fr = f - k0
        stn_base_hcurve[i] = raw_c[k0] * (1.0 - fr) + raw_c[k0 + 1] * fr

    print(
        f"2/4 Running strict out-of-sample LOOCV across all qualifying stations "
        f"(long={len(long_idx)}, active={len(active_idx)})...",
        flush=True,
    )
    val_idx = [int(i) for i in active_idx if np.sum(np.isfinite(yr_tm[i, 30:])) >= 6]
    dx_m = (s_lon[:, None] - s_lon[None, :]) * 111.32 * np.cos(np.radians(0.5 * (s_lat[:, None] + s_lat[None, :])))
    dy_m = (s_lat[:, None] - s_lat[None, :]) * 110.57
    dk_mat = np.hypot(dx_m, dy_m)
    dz_mat = (s_alt[None, :] - s_alt[:, None]) / 1000.0
    obs_tm = np.array([float(np.nanmean(yr_tm[i, 30:])) for i in val_idx])
    obs_h32 = np.array([float(np.nanmean(yr_hcurve[i, 30:, IDX_32])) for i in val_idx])

    p_tm = np.zeros(len(val_idx))
    p_h = np.zeros(len(val_idx))
    long_pos = {int(s): idx for idx, s in enumerate(long_idx)}

    for vi, i in enumerate(val_idx):
        deff = np.hypot(dk_mat[i], ALPHA_Z * np.abs(dz_mat[i]))
        cand = active_idx[active_idx != i]
        da = deff[cand]
        tk = np.argpartition(da, K_NBRS)[:K_NBRS]
        nbrs = cand[tk]
        w = 1.0 / (da[tk] ** 2 + D0_KM ** 2)
        w /= w.sum()
        dz_n = (s_alt[nbrs] - s_alt[i]) / 1000.0
        base_tm_i = float(np.dot(w, stn_base_tm[nbrs] + GAMMA_TM * dz_n))

        dk_l = dk_sl[i].copy()
        if i in long_pos:
            dk_l[long_pos[i]] = 1e9
        a_tm_i = interp_anom_series(dk_l, anom_tm)
        a_tx_i = interp_anom_series(dk_l, anom_tx)

        ok_r = np.where(np.isfinite(yr_tm[i, 30:]))[0] + 30
        p_tm[vi] = float(np.mean(base_tm_i + a_tm_i[ok_r]))
        yh = []
        for yi in ok_r:
            thr_n = 32.0 - GAMMA_TX * dz_n - a_tx_i[yi]
            f = np.clip((thr_n - 16.0) * 4.0, 0.0, len(THRS) - 1.0001)
            k0 = f.astype(np.int32)
            fr = f - k0
            h_n = stn_base_hcurve[nbrs, k0] * (1.0 - fr) + stn_base_hcurve[nbrs, k0 + 1] * fr
            yh.append(float(np.dot(w, h_n)))
        p_h[vi] = float(np.mean(yh))

    loocv = {
        "n_stations_loocv": len(val_idx),
        "n_stations_spatial": int(len(active_idx)),
        "n_stations_anomaly": int(len(long_idx)),
        "period": "2011-2025 (>=6 complete yrs, strict Leave-One-Out Cross-Validation)",
        "gamma_tmean_c_per_km": GAMMA_TM,
        "gamma_tmax_c_per_km": GAMMA_TX,
        "alpha_z_km_per_km": ALPHA_Z,
        "tmean_mae_c": round(float(np.mean(np.abs(p_tm - obs_tm))), 2),
        "tmean_bias_c": round(float(np.mean(p_tm - obs_tm)), 2),
        "tmean_r2": round(float(pearsonr(obs_tm, p_tm)[0] ** 2), 3),
        "h32_mae_days": round(float(np.mean(np.abs(p_h - obs_h32))), 1),
        "h32_bias_days": round(float(np.mean(p_h - obs_h32)), 1),
        "h32_r2": round(float(pearsonr(obs_h32, p_h)[0] ** 2), 3),
    }
    print(f"    LOOCV (n={loocv['n_stations_loocv']}): {loocv}", flush=True)

    # Step 3: Interpolate all 5,570 IBGE municipal seats (exact order matching municipios_chirps.json)
    print("3/4 Computing homogenized 3D elevation-aware cubes for 5,570 IBGE seats...", flush=True)
    mun_doc = json.loads((OUT_PUBLIC / "municipios_chirps.json").read_text(encoding="utf-8"))
    muns = mun_doc["items"]
    elev_map = {r["codigo_ibge"]: float(r["elev_m"]) for r in csv.DictReader(open(PROC / "ibge_sedes_elev.csv"))}

    n_muns = len(muns)
    out_tm = np.zeros((n_muns, 45), dtype=np.float32)
    out_h32 = np.zeros((n_muns, 45), dtype=np.float32)
    out_elev = np.zeros(n_muns, dtype=np.uint16)

    act_lat = s_lat[active_idx]
    act_lon = s_lon[active_idx]
    act_alt = s_alt[active_idx]
    act_base_tm = stn_base_tm[active_idx]
    act_base_hc = stn_base_hcurve[active_idx]

    lng_lat = s_lat[long_idx]
    lng_lon = s_lon[long_idx]

    for idx, m in enumerate(muns):
        lat, lon = m["lat"], m["lon"]
        z = elev_map.get(m["id"], 0.0)
        out_elev[idx] = int(round(max(0.0, z)))
        cos_l = math.cos(math.radians(lat))

        dx = (act_lon - lon) * 111.32 * cos_l
        dy = (act_lat - lat) * 110.57
        dz = (act_alt - z) / 1000.0
        deff = np.hypot(np.hypot(dx, dy), ALPHA_Z * np.abs(dz))
        tk = np.argpartition(deff, K_NBRS)[:K_NBRS]
        w = 1.0 / (deff[tk] ** 2 + D0_KM ** 2)
        w /= w.sum()
        dzn = dz[tk]
        base_tm = float(np.dot(w, act_base_tm[tk] + GAMMA_TM * dzn))

        dx_l = (lng_lon - lon) * 111.32 * cos_l
        dy_l = (lng_lat - lat) * 110.57
        dk_l = np.hypot(dx_l, dy_l)
        a_tm = interp_anom_series(dk_l, anom_tm)
        a_tx = interp_anom_series(dk_l, anom_tx)

        out_tm[idx] = base_tm + a_tm
        # Vectorized 45-year exceedance evaluation over K_NBRS
        # thr_mat: (45, K_NBRS)
        thr_mat = 32.0 - GAMMA_TX * dzn[None, :] - a_tx[:, None]
        f = np.clip((thr_mat - 16.0) * 4.0, 0.0, len(THRS) - 1.0001)
        k0 = f.astype(np.int32)
        fr = f - k0
        hc_n = act_base_hc[tk]  # (K_NBRS, n_thrs)
        nbr_rows = np.arange(K_NBRS)[None, :]
        h_mat = hc_n[nbr_rows, k0] * (1.0 - fr) + hc_n[nbr_rows, k0 + 1] * fr
        out_h32[idx] = h_mat @ w

        if (idx + 1) % 1500 == 0:
            print(f"    Processed {idx + 1}/{n_muns} seats ({time.time() - t0:.1f}s)...", flush=True)

    print("4/4 Writing compact binary cubes and metadata...", flush=True)
    cubes_dir = OUT_PUBLIC / "cubes"
    cubes_dir.mkdir(parents=True, exist_ok=True)
    np.clip(np.rint(out_tm * 100.0), -32768, 32767).astype("<i2").tofile(cubes_dir / "topo3d_tmean_i16.bin")
    np.clip(np.rint(out_h32), 0, 65535).astype("<u2").tofile(cubes_dir / "topo3d_h32_u16.bin")
    out_elev.astype("<u2").tofile(cubes_dir / "topo3d_elev_u16.bin")
    (OUT_PUBLIC / "topo3d_meta.json").write_text(
        json.dumps(
            {
                "method": "Homogenized 3D Elevation-Aware Topographic Interpolation (Terrarium DEM 270 m + 902 INMET/state stations + 207-station anomaly field)",
                "loocv": loocv,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    # Spot check benchmark cities
    idx_by_id = {m["id"]: i for i, m in enumerate(muns)}
    print("\n--- HOMOGENIZED 3D GRADE BENCHMARK CHECK (1981-2025) ---")
    for cid in [
        "3304557", "3303302", "3301702", "3303500", "3304904", "3300456", "3303906", "3305802", "3301009",
        "3550308", "3106200", "3121605", "3509700", "4106902", "4314902", "4205407", "4305454", "5300108",
        "2611606", "1302603",
    ]:
        i = idx_by_id[cid]
        m = muns[i]
        t_y = out_tm[i].astype(np.float64)
        h_y = out_h32[i].astype(np.float64)
        ttr = float(theilslopes(t_y, YEARS)[0] * 10.0)
        print(
            f"  {m['n']:22s} ({m['uf']}, {out_elev[i]:4d}m) | T={t_y.mean():4.1f}C ({ttr:+.2f}/dec) | "
            f"h32: 81-95={h_y[:15].mean():5.1f} | 96-10={h_y[15:30].mean():5.1f} | 11-25={h_y[30:].mean():5.1f} | all={h_y.mean():5.1f}"
        )
    print(f"\nDONE in {time.time() - t0:.1f}s.")


if __name__ == "__main__":
    main()
