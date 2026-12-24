"""Common definitions for the Python engine, GIS exports and browser solver."""

import json
from pathlib import Path

import numpy as np

METHOD = json.loads(
    (Path(__file__).resolve().parents[1] / "frontend/src/data/method.json").read_text(encoding="utf8")
)
EXTENT = METHOD["extentThresholdM"]
ARRIVAL = METHOD["arrivalThresholdM"]


def wet_metrics(depth, velocity, cell_size):
    """Instantaneous statistics over the same set of cells as the map."""
    wet = depth >= EXTENT
    count = int(wet.sum())
    return {
        "depth": float(depth.max()) if count else 0.0,
        "velocity": float(velocity[wet].max()) if count and velocity is not None else 0.0,
        "area": count * cell_size**2 / 1e6,
    }


class Recorder:
    """Keep the regular frames and the first occurrence of each global maximum.

    Store only the active window until we know which peak frames survived.
    Both cumulative coverage and site maxima include *every* integration step.
    """

    def __init__(self, shape, cell_size, duration, interval):
        self.shape = shape
        self.cell_size = cell_size
        self.duration = duration
        self.interval = interval
        self.next_output = interval
        self.frames = {0.0: (np.s_[:0, :0], 0.0, 0.0, 0.0)}
        self.peaks = {}
        self.values = dict.fromkeys(("area", "depth", "velocity", "discharge"), 0.0)
        self.max_depth = np.zeros(shape)
        self.max_velocity = np.zeros(shape)
        self.first_wet = np.full(shape, np.nan)
        self.depth_peak_min = np.full(shape, np.nan)

    def observe(self, seconds, window, depth, velocity, discharge):
        local = self.max_depth[window]
        self.depth_peak_min[window][depth > local] = seconds / 60
        first = self.first_wet[window]
        wet = depth >= EXTENT
        first[wet & np.isnan(first)] = seconds / 60
        np.maximum(local, depth, out=local)
        speed = self.max_velocity[window]
        np.maximum(speed, velocity, where=wet, out=speed)
        metrics = wet_metrics(depth, velocity, self.cell_size)
        metrics["discharge"] = discharge
        improved = [k for k, v in metrics.items() if v > self.values[k]]
        save = seconds >= self.next_output - 1e-8 or seconds >= self.duration
        if save or improved:
            frame = (window, depth.copy(), velocity.copy(), float(discharge))
            for k in improved:
                self.peaks[k] = (seconds, frame)
                self.values[k] = metrics[k]
            if save:
                self.frames[seconds] = frame
                self.next_output += self.interval

    def finish(self):
        for seconds, frame in self.peaks.values():
            self.frames[seconds] = frame
        times = sorted(self.frames)
        depths = np.zeros((len(times), *self.shape))
        speeds = np.zeros_like(depths)
        inflow = []
        for i, seconds in enumerate(times):
            window, d, v, q = self.frames[seconds]
            depths[i][window] = d
            speeds[i][window] = v
            inflow.append(q)
        return [t / 60 for t in times], depths, speeds, inflow

    def summary(self):
        return {
            "peaks": self.values,
            "peakMinutes": {k: self.peaks[k][0] / 60 if k in self.peaks else None for k in self.values},
            "cumulativeAreaKm2": int(np.count_nonzero(self.max_depth >= EXTENT))
            * self.cell_size**2
            / 1e6,
        }
