"""Prepare an aligned water mask from a local GeoTIFF or a specified Sentinel-1 scene."""

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from gis.basins import BASINS, grid_config


def timestamp(text):
    value = datetime.fromisoformat(text.replace("Z", "+00:00"))
    if not value.tzinfo:
        raise ValueError("Specify a timestamp including UTC offset.")
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def local_mask(path, basin):
    """Nearest-neighbour categorical reproject. Read only the study grid at output resolution."""
    with rasterio.open(path, driver="GTiff") as src:
        if not src.crs or src.count != 1:
            raise ValueError("A georeferenced single-band mask is required.")
        if src.nodata in (0, 1):
            raise ValueError("NoData must be distinct from 0 and 1.")
        width, height = basin["cols"], basin["rows"]
        with WarpedVRT(
            src,
            crs="EPSG:4326",
            width=width,
            height=height,
            transform=from_bounds(*basin["bounds"], width, height),
            dtype="float32",
            nodata=-1,
            warp_mem_limit=64,
        ) as vrt:
            values = vrt.read(1, masked=True).filled(-1)
        if not np.isin(values, [-1, 0, 1]).all():
            raise ValueError("Mask must use classes 0, 1 and NoData.")
        return values.astype(int), {"crs": str(src.crs), "resolution": src.res, "filename": path.name}


def radar_mask(project, scene, threshold, b):
    """Optional, manually reviewed historical acquisition. Requires Earth Engine credentials."""
    import ee

    ee.Initialize(project=project)
    if not scene.startswith("COPERNICUS/S1_GRD/") or not np.isfinite(threshold):
        raise ValueError("Specify a Sentinel-1 GRD scene ID and a finite VV threshold in dB.")
    image = ee.Image(scene)
    if "VV" not in image.bandNames().getInfo():
        raise ValueError("No VV polarisation.")
    date = image.date().format("YYYY-MM-dd'T'HH:mm:ss'Z'", "UTC").getInfo()
    # Classify low VV backscatter as a candidate. Avoid converting no coverage to dry cells.
    candidate = image.select("VV").lt(threshold).toInt16().rename("water").unmask(-1, False)
    t = from_bounds(*b["bounds"], b["cols"], b["rows"])
    grid = {
        "dimensions": {"width": b["cols"], "height": b["rows"]},
        "crsCode": "EPSG:4326",
        "affineTransform": dict(
            scaleX=t.a, shearX=0, translateX=t.c, shearY=0, scaleY=t.e, translateY=t.f
        ),
    }
    result = ee.data.computePixels(
        {"expression": candidate, "fileFormat": "NUMPY_NDARRAY", "grid": grid}
    )
    return (
        result["water"],
        date,
        dict(
            scene=scene,
            thresholdDb=threshold,
            method="Candidate water via VV threshold. Review shadow, layover, wind, vegetation and permanent water.",
        ),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--basin", choices=BASINS, required=True)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--mask", type=Path)
    source.add_argument("--scene")
    parser.add_argument("--observed-at")
    parser.add_argument("--project")
    parser.add_argument("--vv-db", type=float)
    parser.add_argument("--scenario-start", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    b = BASINS[args.basin]
    grid_config(b)
    if args.mask:
        if not args.observed_at:
            parser.error("--observed-at is required with --mask")
        mask, meta = local_mask(args.mask, b)
        observed = timestamp(args.observed_at)
        label = args.mask.name
    else:
        if not args.project or args.vv_db is None:
            parser.error("Provide --project and --vv-db for Earth Engine.")
        mask, observed, meta = radar_mask(args.project, args.scene, args.vv_db, b)
        label = f"Candidate water · {args.scene} · VV < {args.vv_db} dB"
    if mask.shape != (b["rows"], b["cols"]) or not (mask >= 0).any():
        raise ValueError("No aligned observations in the selected basin.")
    record = dict(
        datasetId=b["id"],
        gridSha256=b["sha256"],
        bounds=b["bounds"],
        crs="EPSG:4326",
        scenarioStart=timestamp(args.scenario_start),
        observedAt=observed,
        source=label,
        metadata=meta,
        mask=mask.tolist(),
    )
    with args.output.open("x", encoding="utf8") as f:
        json.dump(record, f, allow_nan=False)


if __name__ == "__main__":
    main()
