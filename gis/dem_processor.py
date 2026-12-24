"""Read metre-based north-up height fields. Synthetic generation is for tests only."""

import os
from typing import Any, Dict, List, Tuple

import numpy as np
import rasterio
from pyproj import CRS
from rasterio.transform import from_origin
from rasterio.warp import transform_bounds


def validate_aoi_bbox(bbox: List[float]) -> Tuple[bool, str]:
    """Validate bounding box coordinates [min_lon, min_lat, max_lon, max_lat]."""
    if len(bbox) != 4:
        return (
            False,
            "Bounding box must contain exactly 4 coordinates: [min_lon, min_lat, max_lon, max_lat]",
        )
    min_lon, min_lat, max_lon, max_lat = bbox
    if not (-180.0 <= min_lon < max_lon <= 180.0):
        return (
            False,
            f"Invalid longitude bounds: min_lon ({min_lon}) must be less than max_lon ({max_lon}) and within [-180, 180]",
        )
    if not (-90.0 <= min_lat < max_lat <= 90.0):
        return (
            False,
            f"Invalid latitude bounds: min_lat ({min_lat}) must be less than max_lat ({max_lat}) and within [-90, 90]",
        )
    return True, "Valid AOI bounding box"


def generate_canonical_dem_raster(
    output_path: str,
    bbox: List[float],
    crs_epsg: str = "EPSG:32643",
    resolution_m: float = 30.0,
    nodata_value: float = -9999.0,
) -> Dict[str, Any]:
    """
    Generates a spatial 30m DEM GeoTIFF raster for the canonical AOI (Idukki Dam basin).
    Creates a realistic steep elevation gradient dropping from reservoir head (700m)
    downstream along the river gorge (100m).
    """
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)

    width = 1100  # 1100 columns * 30m = 33,000m
    height = 1300  # 1300 rows * 30m = 39,000m

    origin_x, _, _, origin_y = transform_bounds("EPSG:4326", crs_epsg, *bbox)

    cols, rows = np.meshgrid(np.arange(width), np.arange(height))

    # Sloping from East (700m) to West (120m)
    elevation = 700.0 - (cols / width) * 550.0

    # River valley incision channel
    valley_center = height * 0.45 + (cols / width) * (height * 0.1)
    dist_to_valley = np.abs(rows - valley_center)
    valley_depth = 150.0 * np.exp(-((dist_to_valley / 40.0) ** 2))
    elevation -= valley_depth
    elevation = np.maximum(elevation, 50.0)

    metadata = {
        "driver": "GTiff",
        "height": height,
        "width": width,
        "count": 1,
        "dtype": "float32",
        "crs": crs_epsg,
        "transform": [resolution_m, 0.0, origin_x, 0.0, -resolution_m, origin_y],
        "nodata": nodata_value,
        "bbox_wgs84": bbox,
        "min_elevation_m": float(np.min(elevation)),
        "max_elevation_m": float(np.max(elevation)),
    }

    metadata["source"] = "synthetic test fixture"
    with rasterio.open(
        output_path,
        "w",
        driver="GTiff",
        height=height,
        width=width,
        count=1,
        dtype="float32",
        crs=crs_epsg,
        nodata=nodata_value,
        transform=from_origin(origin_x, origin_y, resolution_m, resolution_m),
    ) as dst:
        dst.write(elevation.astype("float32"), 1)
        dst.set_band_unit(1, "m")
        dst.update_tags(source=metadata["source"])
    return metadata


def read_dem(path, *, max_cells=4_000_000):
    """Reject ambiguous spatial inputs before allocating the solver's time stack."""
    with rasterio.open(path, driver="GTiff") as src:
        if src.count != 1 or src.width * src.height > max_cells:
            raise ValueError("Provide a single elevation band within the grid size limit")
        if not src.crs or not src.crs.is_projected:
            raise ValueError("DEM needs a projected CRS in metres")
        if any(a.unit_conversion_factor != 1 for a in CRS.from_user_input(src.crs).axis_info[:2]):
            raise ValueError("Projected horizontal units must be metres")
        if src.units[0] and src.units[0].lower() not in ("m", "metre", "meter", "metres", "meters"):
            raise ValueError("Vertical units must be metres")
        t = src.transform
        if not np.isfinite(t).all() or t.a <= 0 or t.b or t.d or not np.isclose(t.a, -t.e):
            raise ValueError("North-up square DEM cells are required")
        z = src.read(1, masked=True)
        if z.mask.any() or not np.isfinite(z.data).all():
            raise ValueError("DEM contains missing or non-finite elevations")
        z = z.data.astype(np.float64) * src.scales[0] + src.offsets[0]
        if not np.isfinite(z).all():
            raise ValueError("Non-finite transformed elevations")
        return z, {
            "width": src.width,
            "height": src.height,
            "transform": list(t)[:6],
            "crs": src.crs.to_string(),
            "nodata": None if src.nodata is None or not np.isfinite(src.nodata) else src.nodata,
            "source": src.tags().get("source", "user-supplied"),
            "verticalUnit": src.units[0],
            "boundsWgs84": list(transform_bounds(src.crs, "EPSG:4326", *src.bounds)),
        }


def validate_dem_raster(raster_path):
    try:
        _, meta = read_dem(raster_path)
        return True, "DEM validated", {**meta, "size_bytes": os.path.getsize(raster_path)}
    except (OSError, TypeError, ValueError, rasterio.errors.RasterioError) as exc:
        return False, str(exc), {}
