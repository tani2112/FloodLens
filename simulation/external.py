"""Local, complete, aligned grid imports. Never infer a dry cell from absent data."""

import numpy as np
from simulation.engine import StandardGridResult, GridMetadata
from simulation.metrics import ARRIVAL, EXTENT


def imported(config, seconds, depth, speed, model):
    seconds = np.asarray(seconds, dtype=float)
    if (
        seconds.ndim != 1
        or len(seconds) < 2
        or seconds[0] != 0
        or not np.isfinite(seconds).all()
        or not np.all(np.diff(seconds) > 0)
    ):
        raise ValueError("Supply increasing elapsed seconds starting at zero")
    if (
        depth.ndim != 3
        or depth.shape[0] != len(seconds)
        or depth.shape != speed.shape
        or any(not np.isfinite(a).all() or np.any(a < 0) for a in [depth, speed])
    ):
        raise ValueError("Expected complete finite nonnegative time x row x column arrays")
    rows, cols = depth.shape[1:]
    cell = float(config["cell_size"])
    if not np.isfinite(cell) or cell <= 0:
        raise ValueError("Invalid cell size")
    meta = GridMetadata(
        width=cols,
        height=rows,
        cell_size=cell,
        crs=config["crs"],
        origin_x=config["west"],
        origin_y=config["north"],
        transform=[cell, 0, config["west"], 0, -cell, config["north"]],
        timesteps=(seconds / 60).tolist(),
    )

    def first(limit):
        over = depth >= limit
        return np.where(over.any(axis=0), seconds[over.argmax(axis=0)] / 60, np.nan)

    return StandardGridResult(
        simulation_id=config["simulation_id"],
        grid_meta=meta,
        solver_level=model,
        solver_name=model + "_offline",
        depth_array=depth,
        velocity_array=speed,
        peak_depth=depth.max(axis=0),
        peak_velocity=np.where(depth >= EXTENT, speed, 0).max(axis=0),
        depth_peak_min=seconds[depth.argmax(axis=0)] / 60,
        arrival_time_array=first(ARRIVAL),
        first_exposure_min=first(EXTENT),
    )
