"""Import SPH gauge postprocessing on a complete grid, not raw particle velocities."""

import csv
import numpy as np
from simulation.engine import BaseSimulationEngine
from simulation.external import imported


class SPHAdapter(BaseSimulationEngine):
    def run(self, scenario_config, domain_config):
        frames = {}
        shape = (2, scenario_config["rows"], scenario_config["cols"])
        with open(domain_config, encoding="utf8", newline="") as stream:
            reader = csv.DictReader(stream)
            if reader.fieldnames != ["time_s", "row", "col", "depth_m", "u_ms", "v_ms"]:
                raise ValueError("Expected elapsed time, row, column, depth and horizontal components")
            for point in reader:
                t = float(point["time_s"])
                i, j = int(point["row"]), int(point["col"])
                if t not in frames:
                    frames[t] = np.full(shape, np.nan)
                a = frames[t]
                if not (0 <= i < shape[1] and 0 <= j < shape[2]) or not np.isnan(a[0, i, j]):
                    raise ValueError("Duplicate or out-of-bounds cell")
                a[:, i, j] = (
                    float(point["depth_m"]),
                    np.hypot(float(point["u_ms"]), float(point["v_ms"])),
                )
        times = sorted(frames)
        values = np.stack([frames[t] for t in times])
        return imported(scenario_config, times, values[:, 0], values[:, 1], "sph_adapter")
