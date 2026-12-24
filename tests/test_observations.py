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
