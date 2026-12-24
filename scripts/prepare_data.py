"""Export the selected screening grid with matching reference layers. No synthetic inputs."""

import argparse
import json
import sys
from pathlib import Path

import rasterio
from rasterio.transform import from_bounds

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from gis.basins import BASINS, ROOT, exposure_layers, grid_config


def prepare(key, output_dir):
    basin = BASINS[key]
    grid = grid_config(basin)
    folder = Path(output_dir) / key
    folder.mkdir(parents=True, exist_ok=True)
    z = grid["elevation_grid"]
    with rasterio.open(
        folder / "dem.tif",
        "w",
        driver="GTiff",
        count=1,
        width=basin["cols"],
        height=basin["rows"],
        crs="EPSG:4326",
        dtype="float32",
        transform=from_bounds(*basin["bounds"], basin["cols"], basin["rows"]),
    ) as dst:
        dst.set_band_unit(1, "m")
        dst.write(z, 1)
        dst.update_tags(source="Mapzen Terrain Tiles, conditioned screening grid")
    sites, roads = exposure_layers(basin)
    if isinstance(roads, str):
        roads = json.loads((ROOT / roads).read_text())
    for name, data in [("settlements", sites), ("roads", roads)]:
        (folder / f"{name}.geojson").write_text(json.dumps({"type": "FeatureCollection", **data}))
    manifest = {
        **grid["dataset"],
        "bounds": basin["bounds"],
        "crs": "EPSG:4326",
        "nominalCellMetres": basin["cell"],
        "sourcePoint": basin["route"][0],
        "settlements": "illustrative points",
        "roads": "sample corridor" if roads["features"] else "unavailable",
    }
    (folder / "metadata.json").write_text(json.dumps(manifest, indent=2))
    return folder


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--basin", choices=BASINS, default="IN")
    parser.add_argument("--output-dir", default="data/prepared")
    args = parser.parse_args()
    print(prepare(args.basin, args.output_dir))
