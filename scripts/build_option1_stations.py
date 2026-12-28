#!/usr/bin/env python3
"""Build Option 1 ClimasBR dataset:
1. Re-extract CHIRPS v3.0 (0.05 deg, 1981-2025) rainfall at exact IBGE municipal
   seat coordinates (sedes municipais) for all 5,570 municipalities.
2. Process real quality-controlled Brazilian thermometer stations from
   BR-DWGD v3.2.4 observed_data (Tmax.npz & Tmin.npz, Xavier et al. 2022/2025).
   Zero reanalysis averaging: strictly observed daily thermometer records.
"""

from __future__ import annotations

import csv
import datetime as dt
import json
import math
from pathlib import Path
from typing import Any

import netCDF4 as nc
import numpy as np
from scipy.stats import kendalltau, theilslopes

ROOT = Path(__file__).resolve().parents[1]
RAW_CHIRPS = ROOT / "data" / "raw" / "chirps_v3_monthly"
RAW_OBS = ROOT / "data" / "raw" / "br_dwgd_observed"
PROC = ROOT / "data" / "processed"
OUT_PUBLIC = ROOT / "web" / "public" / "data"

YEARS = list(range(1981, 2026))  # 45 complete calendar years
BBOX_LAT = (-34.2, 5.6)
BBOX_LON = (-74.4, -32.0)


def haversine_km(lat1: float, lon1: float, lat2: np.ndarray, lon2: np.ndarray) -> np.ndarray:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = np.radians(lat2)
    dp = p2 - p1
    dl = np.radians(lon2 - lon1)
    a = np.sin(dp / 2.0) ** 2 + math.cos(p1) * np.cos(p2) * np.sin(dl / 2.0) ** 2
    return 2.0 * r * np.arcsin(np.sqrt(np.clip(a, 0.0, 1.0)))


def strip_accents(s: str) -> str:
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn").lower().strip()


KNOWN_STN_LABELS: dict[str, str] = {
    "83743": "Rio de Janeiro – Saúde / Centro",
    "83007": "Rio de Janeiro – Alto da Boa Vista",
    "A652": "Rio de Janeiro – Forte de Copacabana",
    "A621": "Rio de Janeiro – Vila Militar",
    "A636": "Rio de Janeiro – Jacarepaguá",
    "A602": "Rio de Janeiro – Marambaia",
    "83781": "São Paulo – Mirante de Santana",
    "A701": "São Paulo – Mirante de Santana (Aut.)",
    "83842": "Curitiba – Bacacheri",
    "A807": "Curitiba (Aut.)",
    "83714": "Campos do Jordão",
    "A706": "Campos do Jordão (Aut.)",
}


def resolve_station_label(
    sid: str,
    lat: float,
    lon: float,
    near_mun: dict[str, Any],
    isd_wmo: dict[str, str],
    isd_pts: list[tuple[float, float, str]],
    isd_lats: np.ndarray,
    isd_lons: np.ndarray,
) -> str:
    if sid in KNOWN_STN_LABELS:
        return KNOWN_STN_LABELS[sid]
    stn_label = ""
    if sid in isd_wmo:
        stn_label = isd_wmo[sid]
    elif len(isd_pts) > 0:
        d_isd = haversine_km(lat, lon, isd_lats, isd_lons)
        ki = int(np.argmin(d_isd))
        if float(d_isd[ki]) <= 2.5:
            stn_label = isd_pts[ki][2]
    if not stn_label:
        return near_mun["n"]
    a_stn = strip_accents(stn_label)
    a_mun = strip_accents(near_mun["n"])
    if a_stn == a_mun or (len(a_stn) >= 5 and (a_stn in a_mun or a_mun in a_stn) and "–" not in stn_label and "/" not in stn_label):
        return near_mun["n"]
    return stn_label


def clean_station_name(raw_name: str) -> str:
    s = " ".join(raw_name.strip().split())
    if not s:
        return ""
    # Title-case cleanly while preserving Portuguese prepositions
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
            if len(usaf) == 6 and usaf.endswith("0"):
                wmo5 = usaf[:5]
                if wmo5 not in by_wmo:
                    by_wmo[wmo5] = nm
            try:
                lat = float(r["LAT"])
                lon = float(r["LON"])
                pts.append((lat, lon, nm))
            except (ValueError, KeyError):
                pass
    return by_wmo, pts


def load_municipalities_with_seats() -> list[dict[str, Any]]:
    # Load existing 5,570 municipalities to preserve exact IBGE TopoJSON coverage
    prev = json.loads((OUT_PUBLIC / "municipios_chirps.json").read_text(encoding="utf-8"))["items"]
    seats: dict[str, tuple[float, float]] = {}
    with open(PROC / "ibge_sedes.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            seats[str(r["codigo_ibge"])] = (round(float(r["latitude"]), 4), round(float(r["longitude"]), 4))

    muns: list[dict[str, Any]] = []
    seat_hits = 0
    for r in prev:
        cid = r["id"]
        if cid in seats:
            lat, lon = seats[cid]
            seat_hits += 1
        else:
            lat, lon = r["lat"], r["lon"]
        muns.append({
            "id": cid,
            "n": r["n"],
            "uf": r["uf"],
            "rg": r["rg"],
            "lat": lat,
            "lon": lon,
        })
    print(f"    Matched official municipal seat coordinates for {seat_hits}/{len(muns)} municipalities.", flush=True)
    return muns


def extract_chirps_at_seats(muns: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    first_nc = nc.Dataset(RAW_CHIRPS / f"chirps-v3.0.{YEARS[0]}.monthly.nc")
    lats_all = np.asarray(first_nc.variables["latitude"][:], dtype=np.float64)
    lons_all = np.asarray(first_nc.variables["longitude"][:], dtype=np.float64)
    lat_mask = np.where((lats_all >= BBOX_LAT[0]) & (lats_all <= BBOX_LAT[1]))[0]
    lon_mask = np.where((lons_all >= BBOX_LON[0]) & (lons_all <= BBOX_LON[1]))[0]
    i0, i1 = int(lat_mask[0]), int(lat_mask[-1]) + 1
    j0, j1 = int(lon_mask[0]), int(lon_mask[-1]) + 1
    lats = lats_all[i0:i1]
    lons = lons_all[j0:j1]

    sample = np.asarray(first_nc.variables["precip"][:, i0:i1, j0:j1], dtype=np.float32)
    first_nc.close()
    valid_land = np.isfinite(sample[0]) & (sample[0] >= 0.0) & (sample[0] < 10000.0)
    ny, nx = valid_land.shape
    valid_ij = np.argwhere(valid_land)
    valid_lats = lats[valid_ij[:, 0]]
    valid_lons = lons[valid_ij[:, 1]]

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

    cube = np.empty((len(muns), len(YEARS), 12), dtype=np.float32)
    for yi, yr in enumerate(YEARS):
        ds = nc.Dataset(RAW_CHIRPS / f"chirps-v3.0.{yr}.monthly.nc")
        arr = np.asarray(ds.variables["precip"][:, i0:i1, j0:j1], dtype=np.float32)
        ds.close()
        arr = np.where((arr < 0.0) | (~np.isfinite(arr)) | (arr > 10000.0), np.nan, arr)
        gathered = arr[:, flat_r, flat_c]
        valid_g = np.isfinite(gathered)
        summed = np.add.reduceat(np.where(valid_g, gathered, 0.0), offsets, axis=1)
        n_ok = np.add.reduceat(valid_g.astype(np.int32), offsets, axis=1)
        cube[:, yi, :] = np.divide(summed, np.maximum(n_ok, 1)).T

    years_arr = np.asarray(YEARS, dtype=np.float64)
    summary_rows: list[dict[str, Any]] = []
    by_uf: dict[str, dict[str, Any]] = {}

    for idx, m in enumerate(muns):
        monthly = cube[idx].astype(np.float64)
        annual = monthly.sum(axis=1)
        clim_12 = monthly.mean(axis=0)

        pa = float(annual.mean())
        cv = (100.0 * float(annual.std(ddof=1)) / pa) if pa > 0 else 0.0
        dry = int(np.sum(clim_12 < 60.0))
        si = float(np.sum(np.abs(clim_12 - pa / 12.0)) / pa) if pa > 0 else 0.0
        p81 = float(annual[:30].mean())
        p11 = float(annual[30:].mean())
        dp = (100.0 * (p11 - p81) / p81) if p81 > 0 else 0.0

        slope_yr, _, _, _ = theilslopes(annual, years_arr)
        tr_mm = float(slope_yr * 10.0)
        tr_pct = (100.0 * tr_mm / pa) if pa > 0 else 0.0
        _, pv = kendalltau(years_arr, annual)
        pv = float(pv) if math.isfinite(pv) else 1.0

        c_cv = 1.0 - min(max((cv - 8.0) / 32.0, 0.0), 1.0)
        c_tr = 1.0 - min(max(abs(tr_pct) / 12.0, 0.0), 1.0)
        c_si = 1.0 - min(max(si / 1.0, 0.0), 1.0)
        st = round(100.0 * (0.40 * c_cv + 0.35 * c_tr + 0.25 * c_si), 1)

        summary_rows.append({
            **m,
            "pa": round(pa),
            "cv": round(cv, 1),
            "dry": dry,
            "si": round(si, 2),
            "tr": round(tr_pct, 1),
            "trm": round(tr_mm, 1),
            "pv": round(pv, 4),
            "p81": round(p81),
            "p11": round(p11),
            "dp": round(dp, 1),
            "st": st,
        })
        by_uf.setdefault(m["uf"], {})[m["id"]] = {
            "m": [round(float(v), 1) for v in clim_12],
            "y": [round(float(v)) for v in annual],
        }

    return summary_rows, by_uf


def build_observed_stations(muns: list[dict[str, Any]]) -> list[dict[str, Any]]:
    tx_f = np.load(RAW_OBS / "Tmax.npz", allow_pickle=True)
    tn_f = np.load(RAW_OBS / "Tmin.npz", allow_pickle=True)
    tx_all = tx_f["data"]
    tn_all = tn_f["data"]
    lla_tx = tx_f["lat_lon_alt"]
    ids_tx = [str(s).strip() for s in tx_f["ID"]]
    ids_tn = [str(s).strip() for s in tn_f["ID"]]
    tn_idx_by_id = {sid: i for i, sid in enumerate(ids_tn)}

    d0 = dt.date(1961, 1, 1)
    dates = [d0 + dt.timedelta(days=i) for i in range(tx_all.shape[0])]
    years = np.array([d.year for d in dates], dtype=np.int32)
    months = np.array([d.month for d in dates], dtype=np.int32)

    m81 = (years >= 1981) & (years <= 2025)
    tx81 = tx_all[m81]
    tn81 = tn_all[m81]
    yrs81 = years[m81]
    mos81 = months[m81]

    # Precompute slices for each year & month
    yr_slices = {y: np.where(yrs81 == y)[0] for y in YEARS}
    yr_mo_slices = {
        y: [np.where((yrs81 == y) & (mos81 == mo))[0] for mo in range(1, 13)]
        for y in YEARS
    }

    mun_lats = np.array([m["lat"] for m in muns], dtype=np.float64)
    mun_lons = np.array([m["lon"] for m in muns], dtype=np.float64)
    isd_wmo, isd_pts = load_isd_lookup()
    isd_lats = np.array([p[0] for p in isd_pts], dtype=np.float64) if isd_pts else np.empty(0)
    isd_lons = np.array([p[1] for p in isd_pts], dtype=np.float64) if isd_pts else np.empty(0)

    stations: list[dict[str, Any]] = []

    for col, sid in enumerate(ids_tx):
        lat, lon, alt = float(lla_tx[col, 0]), float(lla_tx[col, 1]), float(lla_tx[col, 2])
        if not (math.isfinite(lat) and math.isfinite(lon)):
            continue
        if not (-34.5 <= lat <= 6.0 and -74.5 <= lon <= -32.0):
            continue

        s_tx = tx81[:, col]
        tn_col = tn_idx_by_id.get(sid)
        s_tn = tn81[:, tn_col] if tn_col is not None else None

        # Strict completeness: >= 320 valid days AND >= 20 valid days in all 12 months
        valid_years: list[int] = []
        yr_tm: list[float] = []
        yr_tx: list[float] = []
        yr_tn: list[float] = []
        yr_h32: list[float] = []
        yr_h35: list[float] = []
        monthly_tx = [[] for _ in range(12)]
        monthly_tn = [[] for _ in range(12)]
        diurnal_vals: list[float] = []

        for y in YEARS:
            idx_y = yr_slices[y]
            vtx = s_tx[idx_y]
            ok_tx = np.isfinite(vtx)
            if int(np.sum(ok_tx)) < 320:
                continue
            # Ensure all 12 months have >= 20 valid Tmax days (no summer-missing bias)
            mo_ok = True
            mo_tx_means = []
            mo_tn_means = []
            for mo_i in range(12):
                im = yr_mo_slices[y][mo_i]
                vm_tx = s_tx[im]
                okm = np.isfinite(vm_tx)
                if int(np.sum(okm)) < 20:
                    mo_ok = False
                    break
                mo_tx_means.append(float(np.mean(vm_tx[okm])))
                if s_tn is not None:
                    vm_tn = s_tn[im]
                    okn = np.isfinite(vm_tn)
                    if int(np.sum(okn)) >= 20:
                        mo_tn_means.append(float(np.mean(vm_tn[okn])))
                    else:
                        mo_ok = False
                        break
                else:
                    mo_ok = False
                    break
            if not mo_ok:
                continue

            vtn = s_tn[idx_y]
            ok_both = ok_tx & np.isfinite(vtn)
            if int(np.sum(ok_both)) < 320:
                continue

            n_tx = int(np.sum(ok_tx))
            scale = 365.25 / n_tx
            tx_mean = float(np.mean(vtx[ok_tx]))
            tn_mean = float(np.mean(vtn[ok_both]))
            tm_mean = float(np.mean(0.5 * (vtx[ok_both] + vtn[ok_both])))
            c32 = float(np.sum(vtx[ok_tx] >= 32.0)) * scale
            c35 = float(np.sum(vtx[ok_tx] >= 35.0)) * scale

            valid_years.append(y)
            yr_tx.append(tx_mean)
            yr_tn.append(tn_mean)
            yr_tm.append(tm_mean)
            yr_h32.append(c32)
            yr_h35.append(c35)
            diurnal_vals.append(float(np.mean(vtx[ok_both] - vtn[ok_both])))
            for mo_i in range(12):
                monthly_tx[mo_i].append(mo_tx_means[mo_i])
                monthly_tn[mo_i].append(mo_tn_means[mo_i])

        if len(valid_years) < 6:
            continue

        # Nearest IBGE municipality
        d_muns = haversine_km(lat, lon, mun_lats, mun_lons)
        mi = int(np.argmin(d_muns))
        near_mun = muns[mi]

        stn_label = resolve_station_label(sid, lat, lon, near_mun, isd_wmo, isd_pts, isd_lats, isd_lons)

        mtx = [round(float(np.mean(monthly_tx[m])), 1) for m in range(12)]
        mtn = [round(float(np.mean(monthly_tn[m])), 1) for m in range(12)]
        mtm = [round(0.5 * (mtx[m] + mtn[m]), 1) for m in range(12)]

        tm_all = float(np.mean(yr_tm))
        tx_all = float(np.mean(yr_tx))
        tn_all = float(np.mean(yr_tn))
        h32_all = float(np.mean(yr_h32))
        h35_all = float(np.mean(yr_h35))
        amp = round(max(mtm) - min(mtm), 1)
        diu = round(float(np.mean(diurnal_vals)), 1)

        early_idx = [i for i, y in enumerate(valid_years) if y <= 1995]
        recent_idx = [i for i, y in enumerate(valid_years) if y >= 2011]
        early2000_idx = [i for i, y in enumerate(valid_years) if y <= 2000]
        normal_idx = [i for i, y in enumerate(valid_years) if y <= 2010]

        h32_early = round(float(np.mean([yr_h32[i] for i in early_idx])), 1) if len(early_idx) >= 4 else None
        h32_recent = round(float(np.mean([yr_h32[i] for i in recent_idx])), 1) if len(recent_idx) >= 3 else None
        t_normal = round(float(np.mean([yr_tm[i] for i in normal_idx])), 1) if len(normal_idx) >= 8 else round(tm_all, 1)

        # Strict long-record gate for warming trend & Thermal Regularity Index
        span = valid_years[-1] - valid_years[0]
        is_long = len(valid_years) >= 18 and span >= 24 and len(early2000_idx) >= 5 and len(recent_idx) >= 5
        ttr: float | None = None
        tpv: float | None = None
        ts: float | None = None
        if is_long:
            xs = np.asarray(valid_years, dtype=np.float64)
            ys = np.asarray(yr_tm, dtype=np.float64)
            slope, _, _, _ = theilslopes(ys, xs)
            ttr = round(float(slope * 10.0), 2)
            _, pval = kendalltau(xs, ys)
            tpv = round(float(pval) if math.isfinite(pval) else 1.0, 4)

            # Transparent Observed Thermal Regularity (0-100)
            h_ref = h32_recent if h32_recent is not None else h32_all
            h_e_ref = h32_early if h32_early is not None else float(np.mean([yr_h32[i] for i in early2000_idx]))
            c_temp = 1.0 - min(max(abs(tm_all - 20.5) / 8.5, 0.0), 1.0)
            c_hot = 1.0 - min(max(h_ref / 120.0, 0.0), 1.0)
            c_warm = 1.0 - min(max((ttr - 0.08) / 0.42, 0.0), 1.0)
            c_jump = 1.0 - min(max(max(0.0, h_ref - h_e_ref) / 45.0, 0.0), 1.0)
            ts = round(100.0 * (0.30 * c_temp + 0.30 * c_hot + 0.25 * c_warm + 0.15 * c_jump), 1)

        stations.append({
            "id": sid,
            "nm": stn_label,
            "mun": near_mun["n"],
            "uf": near_mun["uf"],
            "mid": near_mun["id"],
            "lat": round(lat, 4),
            "lon": round(lon, 4),
            "alt": round(alt) if math.isfinite(alt) and alt > -50 else None,
            "ny": len(valid_years),
            "y0": valid_years[0],
            "y1": valid_years[-1],
            "long": is_long,
            "tm": round(tm_all, 1),
            "tx": round(tx_all, 1),
            "tn": round(tn_all, 1),
            "t81": t_normal,
            "ttr": ttr,
            "tpv": tpv,
            "h32": round(h32_all, 1),
            "h32e": h32_early,
            "h32r": h32_recent,
            "h35": round(h35_all, 1),
            "amp": amp,
            "diu": diu,
            "ts": ts,
            "mtm": mtm,
            "mtx": mtx,
            "mtn": mtn,
            "yrs": valid_years,
            "ytm": [round(v, 2) for v in yr_tm],
            "yh32": [int(round(v)) for v in yr_h32],
        })

    stations.sort(key=lambda s: (-(s["ts"] if s["ts"] is not None else -1.0), -s["ny"]))
    return stations


def link_municipalities_to_stations(
    muns: list[dict[str, Any]], stations: list[dict[str, Any]]
) -> None:
    s_lats = np.array([s["lat"] for s in stations], dtype=np.float64)
    s_lons = np.array([s["lon"] for s in stations], dtype=np.float64)

    for m in muns:
        dists = haversine_km(m["lat"], m["lon"], s_lats, s_lons)
        # Collect up to 5 stations within 28 km (strictly closest first, preferring same-UF
        # and having recent 2011-2025 data when tied at same spot), or nearest within 100 km.
        near_idx = np.where(dists <= 28.0)[0]
        if len(near_idx) > 0:
            same_uf_first = sorted(
                near_idx.tolist(),
                key=lambda i: (
                    0 if stations[i]["uf"] == m["uf"] else 1,
                    round(float(dists[i]) / 4.0),  # 4 km bands so downtown beats hilltops 10 km away
                    0 if stations[i]["long"] else (1 if stations[i]["h32r"] is not None else 2),
                    float(dists[i]),
                ),
            )[:5]
            m["stns"] = [{"id": stations[i]["id"], "dk": round(float(dists[i]), 1)} for i in same_uf_first]
        else:
            k = int(np.argmin(dists))
            if float(dists[k]) <= 100.0:
                m["stns"] = [{"id": stations[k]["id"], "dk": round(float(dists[k]), 1)}]
            else:
                m["stns"] = []


def main() -> None:
    print("1/4 Loading IBGE municipalities with official seat coordinates...", flush=True)
    muns = load_municipalities_with_seats()

    print("2/4 Extracting CHIRPS v3.0 (1981-2025) at municipal seats...", flush=True)
    mun_rows, by_uf = extract_chirps_at_seats(muns)

    print("3/4 Processing real observed Brazilian thermometer network (Tmax.npz / Tmin.npz)...", flush=True)
    stations = build_observed_stations(mun_rows)
    n_long = sum(1 for s in stations if s["long"])
    n_rec = sum(1 for s in stations if s["h32r"] is not None)
    print(f"    Stations kept (>=6 strict complete yrs): {len(stations)} | recent (2011-25): {n_rec} | long-record trends: {n_long}", flush=True)

    link_municipalities_to_stations(mun_rows, stations)
    within_35 = sum(1 for m in mun_rows if m["stns"] and m["stns"][0]["dk"] <= 35.0)
    within_100 = sum(1 for m in mun_rows if m["stns"])
    print(f"    Municipalities within 35 km of a real station: {within_35}/5570 | within 100 km: {within_100}/5570", flush=True)

    print("4/4 Writing Option 1 data payloads...", flush=True)
    (OUT_PUBLIC / "municipios_chirps.json").write_text(
        json.dumps(
            {
                "meta": {
                    "precip_source": "CHIRPS v3.0 Monthly (0.05 deg, 1981-2025, 3x3 mean at IBGE municipal seat)",
                    "thermal_source": "BR-DWGD v3.2.4 Observed Weather Stations (INMET / state networks, 1981-2025)",
                    "n_municipalities": len(mun_rows),
                    "n_stations": len(stations),
                    "n_long_stations": n_long,
                },
                "items": mun_rows,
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

    (OUT_PUBLIC / "stations_obs.json").write_text(
        json.dumps(
            {
                "meta": {
                    "source": "BR-DWGD v3.2.4 Observed Stations (Xavier et al., Int. J. Climatol., 2022; updated 1961-2025)",
                    "period": "1981-2025",
                    "completeness_rule": ">=320 valid days/yr and >=20 valid days in each of the 12 months",
                    "trend_rule": ">=18 complete yrs spanning >=24 yrs, with >=5 yrs in 1981-2000 and >=5 yrs in 2011-2025",
                    "n_stations": len(stations),
                    "n_long_stations": n_long,
                },
                "items": stations,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    # QA Spot Check
    st_by_id = {s["id"]: s for s in stations}
    m_by_id = {m["id"]: m for m in mun_rows}
    print("\n--- QA SPOT CHECK (REAL BRAZILIAN THERMOMETERS) ---")
    for cid in ["3304557", "3550308", "3509700", "4106902", "4216503", "5300108", "2611606", "2606002", "2305100", "1302603", "5103403"]:
        m = m_by_id[cid]
        print(f"  {m['n']} ({m['uf']}) [CHIRPS {m['pa']} mm, {m['tr']:+.1f}%/dec]:")
        for ref in m["stns"][:4]:
            s = st_by_id[ref["id"]]
            tr_s = f"{s['ttr']:+.2f}°C/dec (p={s['tpv']:.3f}, ts={s['ts']})" if s["long"] else "short record"
            print(
                f"    -> {s['id']:6s} ({s['nm']}, {s['alt']}m, {ref['dk']}km, {s['ny']}y {s['y0']}-{s['y1']}): "
                f"T={s['tm']}°C | d>=32C all={s['h32']} rec={s['h32r']} | {tr_s}"
            )

    print("\n--- TOP 10 LONG-RECORD STATIONS BY OBSERVED THERMAL REGULARITY ---")
    for s in [x for x in stations if x["long"]][:10]:
        print(
            f"  {s['nm']} ({s['uf']}, {s['id']}, {s['alt']}m, {s['ny']}y): "
            f"ts={s['ts']} | T={s['tm']}°C ({s['ttr']:+.2f}°C/dec, p={s['tpv']:.3f}) | d>=32C {s['h32e']}->{s['h32r']}"
        )
    print("DONE.")


if __name__ == "__main__":
    main()
