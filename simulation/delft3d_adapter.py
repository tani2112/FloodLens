"""Offline Delft3D FM map import for complete, regular projected face meshes."""

import numpy as np
from simulation.engine import BaseSimulationEngine
from simulation.external import imported


class Delft3DAdapter(BaseSimulationEngine):
    def run(self, scenario_config, netcdf_path):
        import netCDF4

        config = scenario_config
        with netCDF4.Dataset(netcdf_path) as ds:

            def read(key):
                a = ds.variables[key][:]
                if np.ma.is_masked(a):
                    raise ValueError("Missing FM values. Export a complete mesh.")
                return np.asarray(a, dtype=float)

            t = ds.variables["time"]
            if not getattr(t, "units", "").startswith("seconds"):
                raise ValueError("Time must be in seconds")
            seconds = read("time")
            x, y = read("mesh2d_face_x"), read("mesh2d_face_y")
            rows, cols = config["rows"], config["cols"]
            cell = config["cell_size"]
            order = np.lexsort((x, -y))

            def grid(a):
                return a[..., order].reshape(*a.shape[:-1], rows, cols)

            if (
                x.shape != (rows * cols,)
                or y.shape != x.shape
                or not np.allclose(
                    grid(x), config["west"] + (np.arange(cols) + 0.5) * cell, rtol=0, atol=0.001
                )
                or not np.allclose(
                    grid(y),
                    config["north"] - (np.arange(rows)[:, None] + 0.5) * cell,
                    rtol=0,
                    atol=0.001,
                )
            ):
                raise ValueError("Face centres do not match the projected grid")
            depth = grid(read("mesh2d_waterdepth"))
            u, v = grid(read("mesh2d_ucx")), grid(read("mesh2d_ucy"))
            return imported(config, seconds - seconds[0], depth, np.hypot(u, v), "delft3d_adapter")
