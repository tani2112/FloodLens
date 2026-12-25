import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import rasterio
from rasterio.transform import from_bounds

from gis.basins import BASINS
from scripts.observation import local_mask, timestamp


class ObservationTests(unittest.TestCase):
    def test_mask_orientation_coverage_and_invalid_values(self):
        b = BASINS["IN"]
        with TemporaryDirectory() as d:
            path = Path(d) / "mask.tif"
            for code in [1, 9]:
                with rasterio.open(
                    path,
                    "w",
                    driver="GTiff",
                    width=2,
                    height=2,
                    count=1,
                    dtype="int16",
                    crs="EPSG:4326",
                    transform=from_bounds(*b["bounds"], 2, 2),
                    nodata=-99,
                ) as out:
                    out.write(np.array([[-99, 0], [code, 0]], dtype=np.int16), 1)
                if code == 1:
                    data, _ = local_mask(path, b)
                    self.assertEqual(data.shape, (b["rows"], b["cols"]))
                    self.assertEqual(data[0, 0], -1)
                    self.assertEqual(data[-1, 0], 1)
                    self.assertEqual(data[-1, -1], 0)
                else:
                    with self.assertRaises(ValueError):
                        local_mask(path, b)
        self.assertEqual(timestamp("2024-01-01T05:30:00+05:30"), "2024-01-01T00:00:00Z")

    def test_vv_change_excludes_baseline_water(self):
        from scripts.observation import change_mask

        b = dict(bounds=[0, 0, 2, 2], rows=2, cols=2)
        with TemporaryDirectory() as d:
            paths = [Path(d) / name for name in ["pre.tif", "post.tif"]]
            for path, values in zip(paths, [[[-9, -22], [-8, -99]], [[-19, -25], [-9, -20]]]):
                with rasterio.open(
                    path,
                    "w",
                    driver="GTiff",
                    width=2,
                    height=2,
                    count=1,
                    dtype="float32",
                    crs="EPSG:4326",
                    transform=from_bounds(*b["bounds"], 2, 2),
                    nodata=-99,
                ) as ds:
                    ds.write(np.array(values, dtype="float32"), 1)
            mask, _ = change_mask(*paths, b, -16, 3)
            np.testing.assert_array_equal(mask, [[1, -1], [0, -1]])
