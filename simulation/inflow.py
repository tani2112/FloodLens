"""Volume-conserving interpolation of an uploaded discharge series."""

import numpy as np


def mean_flow(times, rates, start, dt):
    stop = start + dt
    i, j = times.searchsorted(start, side="right"), times.searchsorted(stop)
    knots = np.r_[start, times[i:j], stop]
    q = np.interp(knots, times, rates)
    return float(np.dot(np.diff(knots), (q[1:] + q[:-1]) / 2) / dt)
