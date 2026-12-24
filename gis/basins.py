"""Shared scenario catalog for the web client and Level 1 engine."""

import hashlib
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
BASINS = json.loads((ROOT / "frontend/src/data/basins.json").read_text(encoding="utf-8"))
AREAS = {a["id"]: a for a in BASINS.values()}
for alias in ("scen-nepal-glof", "nepal-bhotekoshi"):
    AREAS[alias] = BASINS["NP"]


def grid_config(basin):
    path = ROOT / "frontend/public/terrain" / (basin["key"] + ".bin")
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != basin["sha256"]:
        raise ValueError("Basin elevation checksum mismatch")
    elevation = np.frombuffer(raw, dtype="<i2").reshape(basin["rows"], basin["cols"]).astype(np.float32)
    west, south, east, north = basin["bounds"]
    x, y = basin["route"][0]
    if not all(
        west <= a < east and south < b <= north
        for a, b in [basin["route"][0], *(v["coords"] for v in basin["places"])]
    ):
        raise ValueError("Basin source or settlement is outside DEM coverage")
    rows, cols = elevation.shape
    return {
        "elevation_grid": elevation,
        "cell_size": basin["cell"],
        "bounds": basin["bounds"],
        "dataset": {
            "id": basin["id"],
            "sha256": basin["sha256"],
            "source": "Mapzen Terrain Tiles",
            "rows": rows,
            "cols": cols,
            "acquisitionDate": None,
        },
        "source_row": int((north - y) / (north - south) * rows),
        "source_col": int((x - west) / (east - west) * cols),
    }


def exposure_layers(basin):
    villages = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"name": site["name"], "id": f"{basin['key']}-{idx}"},
                "geometry": {"type": "Point", "coordinates": site["coords"]},
            }
            for idx, site in enumerate(basin["places"])
        ],
    }
    # Only the Idukki sample has a matching road vector in this repository.
    roads = "data/processed/roads.geojson" if basin["key"] == "IN" else {"features": []}
    return villages, roads
