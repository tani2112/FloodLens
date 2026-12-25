import tempfile
import unittest
from pathlib import Path
import numpy as np
from simulation import SPHAdapter, Delft3DAdapter

try:
    import netCDF4
except ImportError:
    netCDF4 = None

CONFIG = dict(simulation_id="test", crs="EPSG:32643", west=100, north=200, cell_size=10, rows=1, cols=2)


class External(unittest.TestCase):
    def test_sph_table(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "sph.csv"
            path.write_text("time_s,row,col,depth_m,u_ms,v_ms\n0,0,0,0,0,0\n0,0,1,0,0,0\n60,0,0,1,3,4\n")
            with self.assertRaises(ValueError):
                SPHAdapter().run(CONFIG, path)
            with path.open("a") as stream:
                stream.write("60,0,1,0,0,0\n")
            r = SPHAdapter().run(CONFIG, path)
            self.assertEqual(r.peak_velocity[0, 0], 5)
            self.assertEqual(r.arrival_time_array[0, 0], 1)

    @unittest.skipUnless(netCDF4, "Optional Delft3D import")
    def test_fm_face_order(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "test.nc"
            with netCDF4.Dataset(path, "w") as ds:
                ds.createDimension("time", 2)
                ds.createDimension("face", 2)
                t = ds.createVariable("time", "f8", ("time",))
                t.units = "seconds since 2020-01-01"
                t[:] = [120, 180]
                ds.createVariable("mesh2d_face_x", "f8", ("face",))[:] = [115, 105]
                ds.createVariable("mesh2d_face_y", "f8", ("face",))[:] = [195, 195]
                for name in ["waterdepth", "ucx", "ucy"]:
                    ds.createVariable("mesh2d_" + name, "f8", ("time", "face"))[:] = [[0, 0], [1, 2]]
            r = Delft3DAdapter().run(CONFIG, path)
            np.testing.assert_array_equal(r.peak_depth, [[2, 1]])
            self.assertEqual(r.grid_meta.timesteps, [0, 1])
