#!/usr/bin/env python3
"""ClimasBR v2 Master ETL & Station Validation Pipeline:
- Extracts 1981-2025 daily BR-DWGD v3.2.4 (0.1 deg, land-only, station-interpolated
  from 1,194 Brazilian thermometers + ~11,000 rain gauges) at all 5,570 IBGE municipal seats.
- Extracts CHIRPS v3.0 (0.05 deg, 1981-2025) monthly & annual rainfall at all 5,570 seats.
- Packages compact 5,570 x 45 binary TypedArray cubes (~1.96 MB total) for real-time
  client-side [startYear, endYear] dynamic recomputation across all 5,570 municipalities.
- Processes all real observed Brazilian weather stations (Tmax.npz / Tmin.npz) with full
  annual arrays so the [startYear, endYear] slider dynamically filters qualifying stations.
- Runs an automated validation benchmark comparing BR-DWGD 0.1 deg against real INMET/state
  thermometers and writes web/public/data/validation_summary.json.
"""

from __future__ import annotations

import csv
import datetime as dt
import json
import math
import unicodedata
from pathlib import Path
from typing import Any

import netCDF4 as nc
import numpy as np
from scipy.stats import kendalltau, pearsonr, theilslopes

ROOT = Path(__file__).resolve().parents[1]
RAW_CHIRPS = ROOT / "data" / "raw" / "chirps_v3_monthly"
RAW_BRDWGD = ROOT / "data" / "raw" / "br_dwgd_daily"
RAW_OBS = ROOT / "data" / "raw" / "br_dwgd_observed"
PROC = ROOT / "data" / "processed"
OUT_PUBLIC = ROOT / "web" / "public" / "data"

YEARS = list(range(1981, 2026))  # 45 complete calendar years
BBOX_LAT = (-34.2, 5.6)
BBOX_LON = (-74.4, -32.0)

KNOWN_STN_LABELS: dict[str, str] = {
    "83743": "Rio de Janeiro – Saúde / Centro",
    "83007": "Rio de Janeiro – Alto da Boa Vista",
    "A652": "Rio de Janeiro – Forte de Copacabana",
    "A621": "Rio de Janeiro – Vila Militar",
    "A636": "Rio de Janeiro – Jacarepaguá",
    "A602": "Rio de Janeiro – Marambaia",
    "83781": "São Paulo – Mirante de Santana",
    "A701": "São Paulo – Mirante de Santana (Aut.)",
    "83587": "Belo Horizonte – Santo Agostinho",
    "83967": "Porto Alegre – Jardim Botânico",
    "83842": "Curitiba – Bacacheri",
    "A807": "Curitiba (Aut.)",
    "A806": "Florianópolis – São José",
    "83714": "Campos do Jordão",
    "A706": "Campos do Jordão (Aut.)",
    "83692": "Juiz de Fora – UFJF",
    "83914": "Passo Fundo",
    "83985": "Pelotas",
}


def strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn").lower().strip()


def haversine_km(lat1: float, lon1: float, lat2: np.ndarray, lon2: np.ndarray) -> np.ndarray:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = np.radians(lat2)
    dp = p2 - p1
    dl = np.radians(lon2 - lon1)
    a = np.sin(dp / 2.0) ** 2 + math.cos(p1) * np.cos(p2) * np.sin(dl / 2.0) ** 2
    return 2.0 * r * np.arcsin(np.sqrt(np.clip(a, 0.0, 1.0)))


def clean_station_name(raw_name: str) -> str:
    s = " ".join(raw_name.strip().split())
    if not s:
        return ""
    low_words = {"de", "da", "do", "das", "dos", "e"}
    parts = []
    for i, w in enumerate(s.lower().replace("-", " – ").split()):
        if w == "–":
            parts.append("–")
        elif i > 0 and w in low_words:
            parts.append(w)
        else:
            parts.append(w.capitalize())
    return " ".join(parts).replace(" – ", " – ")


def load_isd_lookup() -> tuple[dict[str, str], list[tuple[float, float, str]]]:
    by_wmo: dict[str, str] = {}
    pts: list[tuple[float, float, str]] = []
    isd_path = PROC / "noaa_isd_history.csv"
    if not isd_path.exists():
        return by_wmo, pts
    with open(isd_path, encoding="latin1") as f:
        for r in csv.DictReader(f):
            if r.get("CTRY") != "BR":
                continue
            usaf = (r.get("USAF") or "").strip()
            nm = clean_station_name(r.get("STATION NAME") or "")
            if not nm:
                continue
            if len(usaf) == 6 and usaf.endswith("0") and usaf[:5] not in by_wmo:
                by_wmo[usaf[:5]] = nm
            try:
                pts.append((float(r["LAT"]), float(r["LON"]), nm))
            except (ValueError, KeyError):
                pass
    return by_wmo, pts


def load_municipalities() -> list[dict[str, Any]]:
    prev = json.loads((OUT_PUBLIC / "municipios_chirps.json").read_text(encoding="utf-8"))["items"]
    seats: dict[str, tuple[float, float]] = {}
    with open(PROC / "ibge_sedes.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            seats[str(r["codigo_ibge"])] = (round(float(r["latitude"]), 4), round(float(r["longitude"]), 4))
    out: list[dict[str, Any]] = []
    for r in prev:
        cid = r["id"]
        lat, lon = seats.get(cid, (r["lat"], r["lon"]))
        out.append({"id": cid, "n": r["n"], "uf": r["uf"], "rg": r["rg"], "lat": lat, "lon": lon})
    out.sort(key=lambda r: (r["uf"], r["n"]))
    return out


def extract_chirps(muns: list[dict[str, Any]]) -> tuple[np.ndarray, np.ndarray]:
    """Return (annual_mm (N, 45), clim_monthly_mm (N, 12))."""
    first_nc = nc.Dataset(RAW_CHIRPS / f"chirps-v3.0.{YEARS[0]}.monthly.nc")
    lats_all = np.asarray(first_nc.variables["latitude"][:], dtype=np.float64)
    lons_all = np.asarray(first_nc.variables["longitude"][:], dtype=np.float64)
    lat_mask = np.where((lats_all >= BBOX_LAT[0]) & (lats_all <= BBOX_LAT[1]))[0]
    lon_mask = np.where((lons_all >= BBOX_LON[0]) & (lons_all <= BBOX_LON[1]))[0]
    i0, i1 = int(lat_mask[0]), int(lat_mask[-1]) + 1
    j0, j1 = int(lon_mask[0]), int(lon_mask[-1]) + 1
    lats, lons = lats_all[i0:i1], lons_all[j0:j1]

    sample = np.asarray(first_nc.variables["precip"][:, i0:i1, j0:j1], dtype=np.float32)
    first_nc.close()
    valid_land = np.isfinite(sample[0]) & (sample[0] >= 0.0) & (sample[0] < 10000.0)
    ny, nx = valid_land.shape
    valid_ij = np.argwhere(valid_land)
    valid_lats, valid_lons = lats[valid_ij[:, 0]], lons[valid_ij[:, 1]]

    mun_pixels: list[tuple[np.ndarray, np.ndarray]] = []
    for m in muns:
        ci = int(np.argmin(np.abs(lats - m["lat"])))
        cj = int(np.argmin(np.abs(lons - m["lon"])))
        r0, r1 = max(0, ci - 1), min(ny, ci + 2)
        c0, c1 = max(0, cj - 1), min(nx, cj + 2)
        sub_valid = np.argwhere(valid_land[r0:r1, c0:c1])
        if len(sub_valid) > 0:
            mun_pixels.append((r0 + sub_valid[:, 0], c0 + sub_valid[:, 1]))
        else:
            d2 = (valid_lats - m["lat"]) ** 2 + (valid_lons - m["lon"]) ** 2
            k = int(np.argmin(d2))
            mun_pixels.append((np.array([valid_ij[k, 0]]), np.array([valid_ij[k, 1]])))

    counts = np.array([len(p[0]) for p in mun_pixels], dtype=np.int32)
    offsets = np.zeros(len(muns), dtype=np.int32)
    offsets[1:] = np.cumsum(counts[:-1])
    flat_r = np.concatenate([p[0] for p in mun_pixels])
    flat_c = np.concatenate([p[1] for p in mun_pixels])

    ann = np.empty((len(muns), len(YEARS)), dtype=np.float32)
    mo_sum = np.zeros((len(muns), 12), dtype=np.float64)

    for yi, yr in enumerate(YEARS):
        ds = nc.Dataset(RAW_CHIRPS / f"chirps-v3.0.{yr}.monthly.nc")
        arr = np.asarray(ds.variables["precip"][:, i0:i1, j0:j1], dtype=np.float32)
        ds.close()
        arr = np.where((arr < 0.0) | (~np.isfinite(arr)) | (arr > 10000.0), np.nan, arr)
        gathered = arr[:, flat_r, flat_c]
        valid_g = np.isfinite(gathered)
        summed = np.add.reduceat(np.where(valid_g, gathered, 0.0), offsets, axis=1)
        n_ok = np.add.reduceat(valid_g.astype(np.int32), offsets, axis=1)
        m12 = np.divide(summed, np.maximum(n_ok, 1)).T  # (N, 12)
        ann[:, yi] = m12.sum(axis=1)
        mo_sum += m12

    return ann, (mo_sum / len(YEARS)).astype(np.float32)


def find_nc(prefix: str, span_tag: str) -> Path:
    hits = sorted(RAW_BRDWGD.glob(f"{prefix}_{span_tag}*.nc"))
    if not hits:
        raise FileNotFoundError(f"Missing BR-DWGD NetCDF for {prefix}_{span_tag} in {RAW_BRDWGD}")
    return hits[0]


def detect_var_and_coords(ds: nc.Dataset, prefer: str) -> tuple[str, str, str]:
    lat_name = next(k for k in ds.variables if k.lower() in ("latitude", "lat"))
    lon_name = next(k for k in ds.variables if k.lower() in ("longitude", "lon"))
    var_name = prefer if prefer in ds.variables else next(
        k for k in ds.variables if k not in (lat_name, lon_name, "time") and ds.variables[k].ndim == 3
    )
    return var_name, lat_name, lon_name


def extract_brdwgd_daily(muns: list[dict[str, Any]]) -> dict[str, np.ndarray]:
    """Stream BR-DWGD v3.2.4 daily Tmax, Tmin, pr (1981-2025) year by year for all 5,570 seats."""
    tx_files = [find_nc("Tmax", "19810101_20001231"), find_nc("Tmax", "20010101_20251231")]
    tn_files = [find_nc("Tmin", "19810101_20001231"), find_nc("Tmin", "20010101_20251231")]
    pr_files = [find_nc("pr", "19810101_20001231"), find_nc("pr", "20010101_20251231")]

    # Inspect grid & valid land mask from first Tmax file
    ds0 = nc.Dataset(tx_files[0])
    v_tx, lat_k, lon_k = detect_var_and_coords(ds0, "Tmax")
    lats = np.asarray(ds0.variables[lat_k][:], dtype=np.float64)
    lons = np.asarray(ds0.variables[lon_k][:], dtype=np.float64)
    sample = np.ma.filled(ds0.variables[v_tx][0, :, :], np.nan).astype(np.float32)
    ds0.close()

    valid_land = np.isfinite(sample) & (sample > -50.0) & (sample < 65.0)
    valid_ij = np.argwhere(valid_land)
    valid_lats = lats[valid_ij[:, 0]]
    valid_lons = lons[valid_ij[:, 1]]

    # Map every municipal seat to its exact nearest valid 0.1-deg land pixel
    flat_r = np.empty(len(muns), dtype=np.int32)
    flat_c = np.empty(len(muns), dtype=np.int32)
    snapped = 0
    for idx, m in enumerate(muns):
        ci = int(np.argmin(np.abs(lats - m["lat"])))
        cj = int(np.argmin(np.abs(lons - m["lon"])))
        if valid_land[ci, cj]:
            flat_r[idx], flat_c[idx] = ci, cj
        else:
            d2 = (valid_lats - m["lat"]) ** 2 + (valid_lons - m["lon"]) ** 2
            k = int(np.argmin(d2))
            flat_r[idx], flat_c[idx] = int(valid_ij[k, 0]), int(valid_ij[k, 1])
            snapped += 1

    print(f"    BR-DWGD 0.1 deg grid: ({len(lats)}, {len(lons)}), coastal seats snapped to land: {snapped}", flush=True)

    n_m = len(muns)
    n_y = len(YEARS)
    yr_tmean = np.empty((n_m, n_y), dtype=np.float32)
    yr_tmax = np.empty((n_m, n_y), dtype=np.float32)
    yr_tmin = np.empty((n_m, n_y), dtype=np.float32)
    yr_h32 = np.empty((n_m, n_y), dtype=np.float32)
    yr_h35 = np.empty((n_m, n_y), dtype=np.float32)
    yr_rx1 = np.empty((n_m, n_y), dtype=np.float32)

    mo_tx_sum = np.zeros((n_m, 12), dtype=np.float64)
    mo_tn_sum = np.zeros((n_m, 12), dtype=np.float64)
    mo_cnt = np.zeros(12, dtype=np.int64)
    diu_sum = np.zeros(n_m, dtype=np.float64)
    day_cnt = 0

    for span_idx, (y_start, y_end) in enumerate([(1981, 2000), (2001, 2025)]):
        ds_tx = nc.Dataset(tx_files[span_idx])
        ds_tn = nc.Dataset(tn_files[span_idx])
        ds_pr = nc.Dataset(pr_files[span_idx])
        vtx, _, _ = detect_var_and_coords(ds_tx, "Tmax")
        vtn, _, _ = detect_var_and_coords(ds_tn, "Tmin")
        vpr, _, _ = detect_var_and_coords(ds_pr, "pr")

        # Build exact calendar dates for this file
        n_steps = ds_tx.variables[vtx].shape[0]
        d0 = dt.date(y_start, 1, 1)
        dates = [d0 + dt.timedelta(days=i) for i in range(n_steps)]
        yrs_f = np.array([d.year for d in dates], dtype=np.int32)
        mos_f = np.array([d.month for d in dates], dtype=np.int32)
        assert dates[-1].year == y_end, f"Expected end year {y_end}, got {dates[-1]}"

        for yr in range(y_start, y_end + 1):
            yi = yr - 1981
            idxs = np.where(yrs_f == yr)[0]
            t0, t1 = int(idxs[0]), int(idxs[-1]) + 1
            mos_yr = mos_f[t0:t1]

            # Read 1 year (~365 days) of Brazil grid and gather 5,570 seats immediately
            tx_y = np.ma.filled(ds_tx.variables[vtx][t0:t1, :, :], np.nan).astype(np.float32)[:, flat_r, flat_c]
            tn_y = np.ma.filled(ds_tn.variables[vtn][t0:t1, :, :], np.nan).astype(np.float32)[:, flat_r, flat_c]
            pr_y = np.ma.filled(ds_pr.variables[vpr][t0:t1, :, :], np.nan).astype(np.float32)[:, flat_r, flat_c]

            tm_y = 0.5 * (tx_y + tn_y)
            yr_tmean[:, yi] = np.nanmean(tm_y, axis=0)
            yr_tmax[:, yi] = np.nanmean(tx_y, axis=0)
            yr_tmin[:, yi] = np.nanmean(tn_y, axis=0)
            yr_h32[:, yi] = np.sum(tx_y >= 32.0, axis=0)
            yr_h35[:, yi] = np.sum(tx_y >= 35.0, axis=0)
            yr_rx1[:, yi] = np.nanmax(pr_y, axis=0)

            diu_sum += np.nansum(tx_y - tn_y, axis=0)
            day_cnt += tx_y.shape[0]

            for mo in range(1, 13):
                mm = mos_yr == mo
                n_md = int(np.sum(mm))
                mo_tx_sum[:, mo - 1] += np.nansum(tx_y[mm], axis=0)
                mo_tn_sum[:, mo - 1] += np.nansum(tn_y[mm], axis=0)
                mo_cnt[mo - 1] += n_md

            if yr in (1985, 1995, 2005, 2015, 2025):
                print(f"    Processed BR-DWGD daily through {yr}...", flush=True)

        ds_tx.close()
        ds_tn.close()
        ds_pr.close()

    mtx = (mo_tx_sum / mo_cnt[None, :]).astype(np.float32)
    mtn = (mo_tn_sum / mo_cnt[None, :]).astype(np.float32)
    mtm = 0.5 * (mtx + mtn)
    diu = (diu_sum / day_cnt).astype(np.float32)

    return {
        "yr_tmean": yr_tmean,
        "yr_tmax": yr_tmax,
        "yr_tmin": yr_tmin,
        "yr_h32": yr_h32,
        "yr_h35": yr_h35,
        "yr_rx1": yr_rx1,
        "mtx": mtx,
        "mtn": mtn,
        "mtm": mtm,
        "diu": diu,
    }


def build_observed_stations(muns: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Build observed Brazilian thermometer dataset with full annual arrays for dynamic windowing."""
    tx_f = np.load(RAW_OBS / "Tmax.npz", allow_pickle=True)
    tn_f = np.load(RAW_OBS / "Tmin.npz", allow_pickle=True)
    tx_all, tn_all = tx_f["data"], tn_f["data"]
    lla_tx = tx_f["lat_lon_alt"]
    ids_tx = [str(s).strip() for s in tx_f["ID"]]
    ids_tn = [str(s).strip() for s in tn_f["ID"]]
    tn_idx_by_id = {sid: i for i, sid in enumerate(ids_tn)}

    d0 = dt.date(1961, 1, 1)
    dates = [d0 + dt.timedelta(days=i) for i in range(tx_all.shape[0])]
    years = np.array([d.year for d in dates], dtype=np.int32)
    months = np.array([d.month for d in dates], dtype=np.int32)

    m81 = (years >= 1981) & (years <= 2025)
    tx81, tn81 = tx_all[m81], tn_all[m81]
    yrs81, mos81 = years[m81], months[m81]
    yr_slices = {y: np.where(yrs81 == y)[0] for y in YEARS}
    yr_mo_slices = {y: [np.where((yrs81 == y) & (mos81 == mo))[0] for mo in range(1, 13)] for y in YEARS}

    mun_lats = np.array([m["lat"] for m in muns], dtype=np.float64)
    mun_lons = np.array([m["lon"] for m in muns], dtype=np.float64)
    isd_wmo, isd_pts = load_isd_lookup()
    isd_lats = np.array([p[0] for p in isd_pts], dtype=np.float64) if isd_pts else np.empty(0)
    isd_lons = np.array([p[1] for p in isd_pts], dtype=np.float64) if isd_pts else np.empty(0)

    stations: list[dict[str, Any]] = []
    for col, sid in enumerate(ids_tx):
        lat, lon, alt = float(lla_tx[col, 0]), float(lla_tx[col, 1]), float(lla_tx[col, 2])
        if not (math.isfinite(lat) and math.isfinite(lon) and -34.5 <= lat <= 6.0 and -74.5 <= lon <= -32.0):
            continue
        tn_col = tn_idx_by_id.get(sid)
        if tn_col is None:
            continue
        s_tx = tx81[:, col]
        s_tn = tn81[:, tn_col]

        valid_years, yr_tm, yr_tx, yr_tn, yr_h32, yr_h35 = [], [], [], [], [], []
        monthly_tx = [[] for _ in range(12)]
        monthly_tn = [[] for _ in range(12)]
        diurnal_vals = []

        for y in YEARS:
            idx_y = yr_slices[y]
            vtx, vtn = s_tx[idx_y], s_tn[idx_y]
            ok_both = np.isfinite(vtx) & np.isfinite(vtn)
            if int(np.sum(ok_both)) < 320:
                continue
            mo_ok = True
            mo_tx_m, mo_tn_m = [], []
            for mo_i in range(12):
                im = yr_mo_slices[y][mo_i]
                vmx, vmn = s_tx[im], s_tn[im]
                okm = np.isfinite(vmx) & np.isfinite(vmn)
                if int(np.sum(okm)) < 20:
                    mo_ok = False
                    break
                mo_tx_m.append(float(np.mean(vmx[okm])))
                mo_tn_m.append(float(np.mean(vmn[okm])))
            if not mo_ok:
                continue

            ok_tx = np.isfinite(vtx)
            scale = 365.25 / int(np.sum(ok_tx))
            valid_years.append(y)
            yr_tx.append(float(np.mean(vtx[ok_tx])))
            yr_tn.append(float(np.mean(vtn[ok_both])))
            yr_tm.append(float(np.mean(0.5 * (vtx[ok_both] + vtn[ok_both]))))
            yr_h32.append(float(np.sum(vtx[ok_tx] >= 32.0)) * scale)
            yr_h35.append(float(np.sum(vtx[ok_tx] >= 35.0)) * scale)
            diurnal_vals.append(float(np.mean(vtx[ok_both] - vtn[ok_both])))
            for mo_i in range(12):
                monthly_tx[mo_i].append(mo_tx_m[mo_i])
                monthly_tn[mo_i].append(mo_tn_m[mo_i])

        if len(valid_years) < 5:
            continue

        d_muns = haversine_km(lat, lon, mun_lats, mun_lons)
        near_mun = muns[int(np.argmin(d_muns))]

        if sid in KNOWN_STN_LABELS:
            nm = KNOWN_STN_LABELS[sid]
        else:
            cand = ""
            if sid in isd_wmo:
                cand = isd_wmo[sid]
            elif len(isd_pts) > 0:
                d_isd = haversine_km(lat, lon, isd_lats, isd_lons)
                ki = int(np.argmin(d_isd))
                if float(d_isd[ki]) <= 2.5:
                    cand = isd_pts[ki][2]
            if not cand:
                nm = near_mun["n"]
            else:
                a_s, a_m = strip_accents(cand), strip_accents(near_mun["n"])
                if a_s == a_m or (len(a_s) >= 5 and (a_s in a_m or a_m in a_s) and "–" not in cand and "/" not in cand):
                    nm = near_mun["n"]
                else:
                    nm = cand

        mtx = [round(float(np.mean(monthly_tx[m])), 1) for m in range(12)]
        mtn = [round(float(np.mean(monthly_tn[m])), 1) for m in range(12)]
        mtm = [round(0.5 * (mtx[m] + mtn[m]), 1) for m in range(12)]

        stations.append({
            "id": sid,
            "nm": nm,
            "mun": near_mun["n"],
            "uf": near_mun["uf"],
            "mid": near_mun["id"],
            "lat": round(lat, 4),
            "lon": round(lon, 4),
            "alt": round(alt) if math.isfinite(alt) and alt > -50 else None,
            "amp": round(max(mtm) - min(mtm), 1),
            "diu": round(float(np.mean(diurnal_vals)), 1),
            "mtm": mtm,
            "mtx": mtx,
            "mtn": mtn,
            "yrs": valid_years,
            "ytm": [round(v, 2) for v in yr_tm],
            "ytx": [round(v, 1) for v in yr_tx],
            "ytn": [round(v, 1) for v in yr_tn],
            "yh32": [int(round(v)) for v in yr_h32],
            "yh35": [int(round(v)) for v in yr_h35],
        })

    return stations


def main() -> None:
    (OUT_PUBLIC / "cubes").mkdir(parents=True, exist_ok=True)
    (OUT_PUBLIC / "series").mkdir(parents=True, exist_ok=True)

    print("1/5 Loading 5,570 IBGE municipalities (official seat coordinates)...", flush=True)
    muns = load_municipalities()

    print("2/5 Extracting CHIRPS v3.0 (0.05 deg, 1981-2025) at municipal seats...", flush=True)
    chirps_ann, chirps_clim = extract_chirps(muns)

    print("3/5 Streaming BR-DWGD v3.2.4 daily (0.1 deg, 1981-2025) for 5,570 seats...", flush=True)
    dw = extract_brdwgd_daily(muns)

    print("4/5 Processing real observed Brazilian thermometers (Tmax.npz / Tmin.npz)...", flush=True)
    stations = build_observed_stations(muns)
    print(f"    Retained {len(stations)} observed stations (>=5 strict complete yrs).", flush=True)

    # Link each municipality to nearest observed stations (up to 5 within 28 km, else nearest in 100 km)
    s_lats = np.array([s["lat"] for s in stations], dtype=np.float64)
    s_lons = np.array([s["lon"] for s in stations], dtype=np.float64)
    s_rec_cnt = np.array([sum(1 for y in s["yrs"] if y >= 2011) for s in stations], dtype=np.int32)
    s_ny = np.array([len(s["yrs"]) for s in stations], dtype=np.int32)

    years_arr = np.asarray(YEARS, dtype=np.float64)
    mun_rows: list[dict[str, Any]] = []
    by_uf: dict[str, dict[str, Any]] = {}

    for idx, m in enumerate(muns):
        p_yr = chirps_ann[idx].astype(np.float64)
        p_mo = chirps_clim[idx].astype(np.float64)
        pa = float(p_yr.mean())
        cv = (100.0 * float(p_yr.std(ddof=1)) / pa) if pa > 0 else 0.0
        dry = int(np.sum(p_mo < 60.0))
        si = float(np.sum(np.abs(p_mo - pa / 12.0)) / pa) if pa > 0 else 0.0
        p81 = float(p_yr[:30].mean())
        p_slope, _, _, _ = theilslopes(p_yr, years_arr)
        tr_pct = (100.0 * float(p_slope * 10.0) / pa) if pa > 0 else 0.0
        _, pv = kendalltau(years_arr, p_yr)
        pv = float(pv) if math.isfinite(pv) else 1.0
        st = round(100.0 * (
            0.40 * (1.0 - min(max((cv - 8.0) / 32.0, 0.0), 1.0))
            + 0.35 * (1.0 - min(max(abs(tr_pct) / 12.0, 0.0), 1.0))
            + 0.25 * (1.0 - min(max(si / 1.0, 0.0), 1.0))
        ), 1)

        t_yr = dw["yr_tmean"][idx].astype(np.float64)
        h32_yr = dw["yr_h32"][idx].astype(np.float64)
        h35_yr = dw["yr_h35"][idx].astype(np.float64)
        rx1_yr = dw["yr_rx1"][idx].astype(np.float64)
        mtm = [round(float(v), 1) for v in dw["mtm"][idx]]
        mtx = [round(float(v), 1) for v in dw["mtx"][idx]]
        mtn = [round(float(v), 1) for v in dw["mtn"][idx]]

        tm = float(t_yr.mean())
        t81 = float(t_yr[:30].mean())
        t_slope, _, _, _ = theilslopes(t_yr, years_arr)
        ttr = float(t_slope * 10.0)
        _, tpv = kendalltau(years_arr, t_yr)
        tpv = float(tpv) if math.isfinite(tpv) else 1.0

        h32_all = float(h32_yr.mean())
        h32_e = float(h32_yr[:15].mean())
        h32_r = float(h32_yr[30:].mean())
        h35_all = float(h35_yr.mean())
        rx1_med = float(np.median(rx1_yr))
        amp = round(max(mtm) - min(mtm), 1)
        diu = round(float(dw["diu"][idx]), 1)

        ts = round(100.0 * (
            0.30 * (1.0 - min(max(abs(tm - 20.5) / 8.5, 0.0), 1.0))
            + 0.30 * (1.0 - min(max(h32_r / 120.0, 0.0), 1.0))
            + 0.25 * (1.0 - min(max((abs(ttr) - 0.08) / 0.42, 0.0), 1.0))
            + 0.15 * (1.0 - min(max(abs(h32_r - h32_e) / 30.0, 0.0), 1.0))
        ), 1)
        sub = round(0.55 * ts + 0.45 * st, 1)

        # Nearest real stations
        dists = haversine_km(m["lat"], m["lon"], s_lats, s_lons)
        near_idx = np.where(dists <= 28.0)[0]
        if len(near_idx) > 0:
            ranked = sorted(
                near_idx.tolist(),
                key=lambda i: (
                    0 if stations[i]["uf"] == m["uf"] else 1,
                    round(float(dists[i]) / 4.0),
                    0 if s_rec_cnt[i] >= 5 else 1,
                    -int(s_ny[i]),
                    float(dists[i]),
                ),
            )[:5]
            stns_ref = [{"id": stations[i]["id"], "dk": round(float(dists[i]), 1)} for i in ranked]
        else:
            k = int(np.argmin(dists))
            stns_ref = [{"id": stations[k]["id"], "dk": round(float(dists[k]), 1)}] if float(dists[k]) <= 100.0 else []

        mun_rows.append({
            **m,
            "pa": round(pa),
            "cv": round(cv, 1),
            "dry": dry,
            "si": round(si, 2),
            "tr": round(tr_pct, 1),
            "pv": round(pv, 4),
            "p81": round(p81),
            "st": st,
            "tm": round(tm, 1),
            "t81": round(t81, 1),
            "ttr": round(ttr, 2),
            "tpv": round(tpv, 4),
            "h32": round(h32_all, 1),
            "h32e": round(h32_e, 1),
            "h32r": round(h32_r, 1),
            "h35": round(h35_all, 1),
            "amp": amp,
            "diu": diu,
            "rx1": round(rx1_med, 1),
            "ts": ts,
            "sub": sub,
            "stns": stns_ref,
        })

        by_uf.setdefault(m["uf"], {})[m["id"]] = {
            "pm": [round(float(v), 1) for v in p_mo],
            "mtm": mtm,
            "mtx": mtx,
            "mtn": mtn,
        }

    # 5. Automated validation: BR-DWGD 0.1 deg vs real observed stations (2011-2025)
    print("5/5 Running BR-DWGD 0.1 deg vs. Real Station Validation & saving binary cubes...", flush=True)
    mun_by_id = {r["id"]: r for r in mun_rows}
    obs_tm, grd_tm, obs_h32, grd_h32 = [], [], [], []
    for s in stations:
        # Only validate stations within 10 km of municipal seat with >= 6 complete years in 2011-2025
        m = mun_by_id.get(s["mid"])
        if not m:
            continue
        dk = float(haversine_km(s["lat"], s["lon"], np.array([m["lat"]]), np.array([m["lon"]]))[0])
        rec_i = [i for i, y in enumerate(s["yrs"]) if y >= 2011]
        if dk <= 10.0 and len(rec_i) >= 6:
            obs_tm.append(float(np.mean([s["ytm"][i] for i in rec_i])))
            obs_h32.append(float(np.mean([s["yh32"][i] for i in rec_i])))
            mi = mun_rows.index(m)
            grd_tm.append(float(np.mean(dw["yr_tmean"][mi, 30:])))
            grd_h32.append(float(np.mean(dw["yr_h32"][mi, 30:])))

    obs_tm_a, grd_tm_a = np.array(obs_tm), np.array(grd_tm)
    obs_h_a, grd_h_a = np.array(obs_h32), np.array(grd_h32)
    val_summary = {
        "n_stations_validated": len(obs_tm),
        "period": "2011-2025 (>=6 complete yrs, <=10 km from municipal seat)",
        "tmean_mae_c": round(float(np.mean(np.abs(grd_tm_a - obs_tm_a))), 2),
        "tmean_bias_c": round(float(np.mean(grd_tm_a - obs_tm_a)), 2),
        "tmean_r2": round(float(pearsonr(obs_tm_a, grd_tm_a)[0] ** 2), 3),
        "h32_mae_days": round(float(np.mean(np.abs(grd_h_a - obs_h_a))), 1),
        "h32_bias_days": round(float(np.mean(grd_h_a - obs_h_a)), 1),
        "h32_r2": round(float(pearsonr(obs_h_a, grd_h_a)[0] ** 2), 3),
    }
    print(f"    VALIDATION (n={val_summary['n_stations_validated']} stations <=10 km):", val_summary, flush=True)

    # Write compact little-endian TypedArray binary cubes (exact index order matching mun_rows)
    np.clip(np.rint(chirps_ann), 0, 65535).astype("<u2").tofile(OUT_PUBLIC / "cubes" / "chirps_annual_u16.bin")
    np.clip(np.rint(dw["yr_tmean"] * 100.0), -32768, 32767).astype("<i2").tofile(OUT_PUBLIC / "cubes" / "brdwgd_tmean_i16.bin")
    np.clip(np.rint(dw["yr_h32"]), 0, 65535).astype("<u2").tofile(OUT_PUBLIC / "cubes" / "brdwgd_h32_u16.bin")
    np.clip(np.rint(dw["yr_rx1"] * 10.0), 0, 65535).astype("<u2").tofile(OUT_PUBLIC / "cubes" / "brdwgd_rx1_u16.bin")

    # Write JSONs
    (OUT_PUBLIC / "municipios_chirps.json").write_text(
        json.dumps(
            {
                "meta": {
                    "precip_source": "CHIRPS v3.0 Monthly (0.05 deg, 1981-2025, 3x3 at IBGE seat)",
                    "thermal_source": "BR-DWGD v3.2.4 Daily (0.1 deg, 1981-2025, land-only station-interpolated)",
                    "validation": val_summary,
                    "n_municipalities": len(mun_rows),
                    "n_stations": len(stations),
                },
                "items": mun_rows,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    (OUT_PUBLIC / "stations_obs.json").write_text(
        json.dumps(
            {
                "meta": {
                    "source": "BR-DWGD v3.2.4 Observed Stations (Xavier et al., 2022/2025)",
                    "period": "1981-2025",
                    "n_stations": len(stations),
                },
                "items": stations,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    for uf, payload in by_uf.items():
        (OUT_PUBLIC / "series" / f"{uf}.json").write_text(
            json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    # Print benchmark city spot-check
    print("\n--- BR-DWGD v3.2.4 (0.1 deg) SPOT CHECK AT MUNICIPAL SEATS (1981-2025) ---")
    print(f"{'City (UF)':24s} | {'Tmean':>6s} | {'Ttr':>7s} | {'h32 e->r':>11s} | {'Rain':>5s} | {'Rx1':>5s} | {'ts':>4s} | {'st':>4s} | {'sub':>4s}")
    print("-" * 92)
    for cid in [
        "3304557", "3550308", "3509700", "3303906", "4106902", "4314902", "4205407", "4216503",
        "5300108", "2611606", "2606002", "2305100", "3151800", "3106200", "1302603", "5103403",
        "4209300", "4309100", "3163706", "2933307",
    ]:
        m = mun_by_id.get(cid)
        if m:
            lbl = f"{m['n']} ({m['uf']})"
            print(
                f"{lbl:24s} | {m['tm']:5.1f}C | {m['ttr']:+6.2f} | {m['h32e']:4.1f}->{m['h32r']:5.1f} | "
                f"{m['pa']:5d} | {m['rx1']:5.1f} | {m['ts']:4.1f} | {m['st']:4.1f} | {m['sub']:4.1f}"
            )

    print("\n--- TOP 10 MUNICIPALITIES BY COMBINED SUBTLETY (BR-DWGD 0.1 deg + CHIRPS v3.0) ---")
    for r in sorted(mun_rows, key=lambda x: x["sub"], reverse=True)[:10]:
        print(
            f"  {r['n']} ({r['uf']}): sub={r['sub']} (ts={r['ts']}, st={r['st']}) | "
            f"T={r['tm']}°C ({r['ttr']:+.2f}°C/dec) | h32={r['h32e']}->{r['h32r']} | P={r['pa']}mm ({r['tr']:+.1f}%/dec)"
        )
    print("DONE.")


if __name__ == "__main__":
    main()
