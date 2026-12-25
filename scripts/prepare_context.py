"""Refresh the small ODbL tile subset around the catalogued sites."""

import json
import math
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "frontend"
INDEX = "https://tiles.openfreemap.org/planet"


def tile(point):
    x, y = point
    return int((x + 180) / 360 * 16384), int(
        (1 - math.asinh(math.tan(math.radians(y))) / math.pi) * 8192
    )


def read(url):
    return subprocess.check_output(
        [
            "curl",
            "--fail",
            "--silent",
            "--show-error",
            "--max-time",
            "25",
            "--retry",
            "2",
            "--compressed",
            url,
        ]
    )


def main():
    import gzip

    areas = json.loads((ROOT / "src/data/basins.json").read_text())
    url = json.loads(read(INDEX))["tiles"][0]
    target = ROOT / "public/context"
    target.mkdir(exist_ok=True)
    tiles = set()
    for area in areas.values():
        tiles.add(tile(area["route"][0]))
        tiles.update(tile(p["coords"]) for p in area["places"])
        for place in area["places"]:
            if place["name"] in {"Dhunche", "Syabrubesi"}:
                x, y = tile(place["coords"])
                tiles.update((x + i, y + j) for i in (-1, 0, 1) for j in (-1, 0, 1))
    manifest = ROOT / "src/data/context.json"
    old = json.loads(manifest.read_text()) if manifest.exists() else {}
    files = []
    for x, y in sorted(tiles):
        name = f"{x}-{y}.pbf"
        if url == old.get("source") and name in old["tiles"] and (target / name).exists():
            files.append(name)
            continue
        data = read(url.format(z=14, x=x, y=y))
        if data[:2] == b"\x1f\x8b":
            data = gzip.decompress(data)
        if data:
            (target / name).write_bytes(data)
            files.append(name)
    (ROOT / "src/data/context.json").write_text(
        json.dumps(dict(source=url, tiles=files), indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
