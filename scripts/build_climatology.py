#!/usr/bin/env python3
"""Build 1981-2025 Brazil municipal precipitation climatology (CHIRPS v3.0)
and IBGE geographic assets for ClimasBR.

Data sources:
- CHIRPS v3.0 Monthly (0.05 deg, 1981-2025 complete years) via centralized Data Hub symlink.
- IBGE Malhas Municipais & Estaduais (official API cached in data/processed/).
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import netCDF4 as nc
import numpy as np
from scipy.stats import kendalltau, theilslopes

ROOT = Path(__file__).resolve().parents[1]
RAW_CHIRPS = ROOT / "data" / "raw" / "chirps_v3_monthly"
PROC = ROOT / "data" / "processed"
OUT_PUBLIC = ROOT / "web" / "public" / "data"

YEARS = list(range(1981, 2026))  # 45 complete calendar years (2026 has 10 months)
BBOX_LAT = (-34.2, 5.6)
BBOX_LON = (-74.4, -32.0)


def decode_topojson_arcs(topo: dict[str, Any]) -> list[np.ndarray]:
    sx, sy = topo["transform"]["scale"]
    tx, ty = topo["transform"]["translate"]
    decoded: list[np.ndarray] = []
    for arc in topo["arcs"]:
        arr = np.asarray(arc, dtype=np.float64)
        coords = np.cumsum(arr, axis=0)
        coords[:, 0] = coords[:, 0] * sx + tx
        coords[:, 1] = coords[:, 1] * sy + ty
        decoded.append(coords)
    return decoded


def ring_coords(arc_indices: list[int], arcs: list[np.ndarray]) -> np.ndarray:
    parts = []
    for idx in arc_indices:
        pts = arcs[idx] if idx >= 0 else arcs[~idx][::-1]
        if parts:
            parts.append(pts[1:])
        else:
            parts.append(pts)
    return np.vstack(parts) if parts else np.empty((0, 2))


def polygon_area_centroid(ring: np.ndarray) -> tuple[float, float, float]:
    """Signed shoelace area and centroid for a 2D closed ring."""
    if len(ring) < 3:
        m = ring.mean(axis=0) if len(ring) else np.array([0.0, 0.0])
        return 0.0, float(m[0]), float(m[1])
    x = ring[:, 0]
    y = ring[:, 1]
    if x[0] != x[-1] or y[0] != y[-1]:
        x = np.append(x, x[0])
        y = np.append(y, y[0])
    cross = x[:-1] * y[1:] - x[1:] * y[:-1]
    area2 = cross.sum()
    if abs(area2) < 1e-12:
        return 0.0, float(x[:-1].mean()), float(y[:-1].mean())
    cx = ((x[:-1] + x[1:]) * cross).sum() / (3.0 * area2)
    cy = ((y[:-1] + y[1:]) * cross).sum() / (3.0 * area2)
    return abs(area2) * 0.5, float(cx), float(cy)


def geometry_centroid(geom: dict[str, Any], arcs: list[np.ndarray]) -> tuple[float, float]:
    """Return (lon, lat) centroid of the largest exterior ring."""
    gtype = geom["type"]
    polys = [geom["arcs"]] if gtype == "Polygon" else geom["arcs"]
    best_area = -1.0
    best_xy = (0.0, 0.0)
    for poly in polys:
        if not poly:
            continue
        ext = ring_coords(poly[0], arcs)
        area, cx, cy = polygon_area_centroid(ext)
        if area > best_area:
            best_area = area
            best_xy = (cx, cy)
    return best_xy


def load_municipalities() -> list[dict[str, Any]]:
    ibge_raw = json.loads((PROC / "ibge_municipios.json").read_text(encoding="utf-8"))
    meta_by_id: dict[str, dict[str, str]] = {}
    for row in ibge_raw:
        cid = str(row["id"])
        micro = row.get("microrregiao")
        if micro and micro.get("mesorregiao"):
            uf = micro["mesorregiao"]["UF"]
        else:
            uf = row["regiao-imediata"]["regiao-intermediaria"]["UF"]
        meta_by_id[cid] = {
            "n": row["nome"],
            "uf": uf["sigla"],
            "rg": uf["regiao"]["sigla"],
        }

    topo = json.loads((PROC / "br_municipios_topo.json").read_text(encoding="utf-8"))
    arcs = decode_topojson_arcs(topo)
    obj_key = next(iter(topo["objects"].keys()))
    geoms = topo["objects"][obj_key]["geometries"]

    muns: list[dict[str, Any]] = []
    for g in geoms:
        cid = str(g["properties"]["codarea"])
        if cid not in meta_by_id:
            continue
        lon, lat = geometry_centroid(g, arcs)
        m = meta_by_id[cid]
        muns.append({
            "id": cid,
            "n": m["n"],
            "uf": m["uf"],
            "rg": m["rg"],
            "lat": round(lat, 4),
            "lon": round(lon, 4),
        })
    muns.sort(key=lambda r: (r["uf"], r["n"]))
    return muns


def extract_chirps_brazil(muns: list[dict[str, Any]]) -> tuple[np.ndarray, dict[str, int]]:
    """Extract (N_mun, 45, 12) monthly CHIRPS v3.0 precipitation (mm/month)."""
    first_nc = nc.Dataset(RAW_CHIRPS / f"chirps-v3.0.{YEARS[0]}.monthly.nc")
    lats_all = np.asarray(first_nc.variables["latitude"][:], dtype=np.float64)
    lons_all = np.asarray(first_nc.variables["longitude"][:], dtype=np.float64)
    lat_mask = np.where((lats_all >= BBOX_LAT[0]) & (lats_all <= BBOX_LAT[1]))[0]
    lon_mask = np.where((lons_all >= BBOX_LON[0]) & (lons_all <= BBOX_LON[1]))[0]
    i0, i1 = int(lat_mask[0]), int(lat_mask[-1]) + 1
    j0, j1 = int(lon_mask[0]), int(lon_mask[-1]) + 1
    lats = lats_all[i0:i1]
    lons = lons_all[j0:j1]

    # Build validity mask from first year's mean (CHIRPS ocean = NaN / fill_value < 0)
    sample = np.asarray(first_nc.variables["precip"][:, i0:i1, j0:j1], dtype=np.float32)
    first_nc.close()
    valid_land = np.isfinite(sample[0]) & (sample[0] >= 0.0) & (sample[0] < 10000.0)
    ny, nx = valid_land.shape

    # Precompute pixel indices (3x3 valid kernel, or nearest valid pixel within 0.3 deg)
    valid_ij = np.argwhere(valid_land)
    valid_lats = lats[valid_ij[:, 0]]
    valid_lons = lons[valid_ij[:, 1]]

    mun_pixels: list[tuple[np.ndarray, np.ndarray]] = []
    snapped_count = 0
    for m in muns:
        ci = int(np.argmin(np.abs(lats - m["lat"])))
        cj = int(np.argmin(np.abs(lons - m["lon"])))
        r0, r1 = max(0, ci - 1), min(ny, ci + 2)
        c0, c1 = max(0, cj - 1), min(nx, cj + 2)
        sub_valid = np.argwhere(valid_land[r0:r1, c0:c1])
        if len(sub_valid) > 0:
            ri = r0 + sub_valid[:, 0]
            cj_arr = c0 + sub_valid[:, 1]
            mun_pixels.append((ri, cj_arr))
        else:
            d2 = (valid_lats - m["lat"]) ** 2 + (valid_lons - m["lon"]) ** 2
            k = int(np.argmin(d2))
            mun_pixels.append((np.array([valid_ij[k, 0]]), np.array([valid_ij[k, 1]])))
            snapped_count += 1

    # Flatten gather indices for fast vectorized extraction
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
        # arr[:, flat_r, flat_c] -> shape (12, total_pts)
        gathered = arr[:, flat_r, flat_c]
        # Replace any residual NaN with 0 in sum and count valid entries
        valid_g = np.isfinite(gathered)
        g_zero = np.where(valid_g, gathered, 0.0)
        summed = np.add.reduceat(g_zero, offsets, axis=1)
        n_ok = np.add.reduceat(valid_g.astype(np.int32), offsets, axis=1)
        means = np.divide(summed, np.maximum(n_ok, 1))
        cube[:, yi, :] = means.T  # (N_mun, 12)

    return cube, {"snapped_coastal": snapped_count, "n_years": len(YEARS)}


def compute_metrics(muns: list[dict[str, Any]], cube: np.ndarray) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    years_arr = np.asarray(YEARS, dtype=np.float64)
    summary_rows: list[dict[str, Any]] = []
    by_uf_series: dict[str, dict[str, Any]] = {}

    for idx, m in enumerate(muns):
        monthly = cube[idx].astype(np.float64)  # (45, 12)
        annual = monthly.sum(axis=1)  # (45,)
        clim_12 = monthly.mean(axis=0)  # (12,)

        pa = float(annual.mean())
        std_a = float(annual.std(ddof=1))
        cv = (100.0 * std_a / pa) if pa > 0 else 0.0
        dry_months = int(np.sum(clim_12 < 60.0))
        # Walsh & Lawler (1981) Seasonality Index
        si = float(np.sum(np.abs(clim_12 - pa / 12.0)) / pa) if pa > 0 else 0.0

        # 1981-2010 WMO normal vs 2011-2025 recent 15-year mean
        p_81_10 = float(annual[:30].mean())
        p_11_25 = float(annual[30:].mean())
        dp_pct = (100.0 * (p_11_25 - p_81_10) / p_81_10) if p_81_10 > 0 else 0.0

        # Theil-Sen slope & Mann-Kendall p-value
        slope_yr, intercept, _, _ = theilslopes(annual, years_arr)
        tr_mm_dec = float(slope_yr * 10.0)
        tr_pct_dec = (100.0 * tr_mm_dec / pa) if pa > 0 else 0.0
        _, pval = kendalltau(years_arr, annual)
        pval = float(pval) if math.isfinite(pval) else 1.0

        # Transparent Precipitation Regularity / Subtlety Index (0-100):
        # 40% interannual stability (CV: 8% -> 1, >=40% -> 0)
        # 35% low 45-yr trend drift (|%/dec|: 0 -> 1, >=12% -> 0)
        # 25% gentle seasonality (Walsh-Lawler SI: 0 -> 1, >=1.0 -> 0)
        c_cv = 1.0 - min(max((cv - 8.0) / 32.0, 0.0), 1.0)
        c_tr = 1.0 - min(max(abs(tr_pct_dec) / 12.0, 0.0), 1.0)
        c_si = 1.0 - min(max(si / 1.0, 0.0), 1.0)
        stab = round(100.0 * (0.40 * c_cv + 0.35 * c_tr + 0.25 * c_si), 1)

        summary_rows.append({
            "id": m["id"],
            "n": m["n"],
            "uf": m["uf"],
            "rg": m["rg"],
            "lat": m["lat"],
            "lon": m["lon"],
            "pa": round(pa),
            "cv": round(cv, 1),
            "dry": dry_months,
            "si": round(si, 2),
            "tr": round(tr_pct_dec, 1),
            "trm": round(tr_mm_dec, 1),
            "pv": round(pval, 4),
            "p81": round(p_81_10),
            "p11": round(p_11_25),
            "dp": round(dp_pct, 1),
            "st": stab,
        })

        uf = m["uf"]
        if uf not in by_uf_series:
            by_uf_series[uf] = {}
        by_uf_series[uf][m["id"]] = {
            "m": [round(float(v), 1) for v in clim_12],
            "y": [round(float(v)) for v in annual],
        }

    return summary_rows, by_uf_series


def main() -> None:
    OUT_PUBLIC.mkdir(parents=True, exist_ok=True)
    (OUT_PUBLIC / "series").mkdir(parents=True, exist_ok=True)

    print("1/4 Loading IBGE municipalities & TopoJSON centroids...")
    muns = load_municipalities()
    print(f"    Loaded {len(muns)} municipalities.")

    print("2/4 Extracting CHIRPS v3.0 monthly (1981-2025, 45 complete years)...")
    cube, info = extract_chirps_brazil(muns)
    print(f"    Extraction complete: shape={cube.shape}, coastal_snapped={info['snapped_coastal']}")

    # Sanity assertions
    assert np.isfinite(cube).all(), "NaN values found in extracted CHIRPS cube"
    assert float(cube.min()) >= 0.0, "Negative precipitation found"

    print("3/4 Computing climatology, Theil-Sen slopes, Mann-Kendall p-values...")
    summary, by_uf = compute_metrics(muns, cube)

    # Write compact outputs
    (OUT_PUBLIC / "municipios_chirps.json").write_text(
        json.dumps(
            {
                "meta": {
                    "source": "CHIRPS v3.0 Monthly (0.05 deg, UC Santa Barbara CHC)",
                    "period": "1981-2025",
                    "n_years": 45,
                    "baseline_normal": "1981-2010",
                    "recent_period": "2011-2025",
                    "spatial_aggregation": "3x3 valid-land pixel mean (~15 km) centered on IBGE municipal centroid",
                    "n_municipalities": len(summary),
                },
                "items": summary,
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

    # Copy official IBGE geometries into public/data/
    (OUT_PUBLIC / "br_ufs.geojson").write_bytes((PROC / "br_ufs.geojson").read_bytes())
    (OUT_PUBLIC / "br_municipios_topo.json").write_bytes((PROC / "br_municipios_topo.json").read_bytes())

    # Print scientific QA summary for key cities
    by_id = {r["id"]: r for r in summary}
    print("4/4 QA Spot Check (1981-2025 CHIRPS v3.0):")
    for cid in ["4106902", "3550308", "2611606", "1302603", "5300108", "2606002", "3303906", "3151800"]:
        if cid in by_id:
            r = by_id[cid]
            print(
                f"    {r['n']} ({r['uf']}): {r['pa']} mm/yr | CV={r['cv']}% | "
                f"dry={r['dry']}m | SI={r['si']} | trend={r['tr']:+.1f}%/dec (p={r['pv']:.4f}) | "
                f"1981-2010={r['p81']} -> 2011-2025={r['p11']} ({r['dp']:+.1f}%) | stab={r['st']}"
            )
    print("DONE.")


if __name__ == "__main__":
    main()
