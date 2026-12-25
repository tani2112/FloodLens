"""Experimental Cartesian shallow water solver with hydrostatic reconstruction.

Normal and transverse momenta are conserved at each interface on flat beds.
Reflective domain edges, operator-split Manning friction and zero-momentum
injection. The driver samples diagnostics at the requested outer step.
"""

import numpy as np
from simulation.level1_diffusive import Level1DiffusiveModel

G = 9.81
DRY = 1e-7


def velocity(q, h):
    return np.divide(q, h, out=np.zeros_like(h), where=h > DRY)


def flux(h, u, v, z, axis):
    """Rusanov flux with separate left and right bed pressure corrections."""
    pad = [(0, 0), (0, 0)]
    pad[axis] = (1, 1)

    def faces(a, reflect=False):
        x = np.pad(a, pad, mode="edge")
        if reflect:
            np.swapaxes(x, 0, axis)[[0, -1]] *= -1
        left, right = [slice(None)] * 2, [slice(None)] * 2
        left[axis], right[axis] = slice(None, -1), slice(1, None)
        return x[tuple(left)], x[tuple(right)]

    l, r = faces(h)
    a, b = faces(z)
    ul, ur = faces(u, True)
    vl, vr = faces(v)
    hl = np.maximum(0, l - np.maximum(b - a, 0))
    hr = np.maximum(0, r - np.maximum(a - b, 0))
    speed = np.maximum(abs(ul) + np.sqrt(G * hl), abs(ur) + np.sqrt(G * hr))
    pos, neg = hl * (ul + speed) / 2, hr * (ur - speed) / 2
    normal = pos * ul + neg * ur + G * (hl**2 + hr**2) / 4

    def divergence(outgoing, incoming):
        return np.swapaxes(
            np.swapaxes(outgoing, 0, axis)[1:] - np.swapaxes(incoming, 0, axis)[:-1], 0, axis
        )

    return (
        np.diff(pos + neg, axis=axis),
        divergence(normal + G * (l * l - hl * hl) / 2, normal + G * (r * r - hr * hr) / 2),
        np.diff(pos * vl + neg * vr, axis=axis),
    )


class Level2ShallowWaterModel(Level1DiffusiveModel):
    def __init__(self):
        self.solver_name = "Level2_SWE_Rusanov"
        self.solver_level = "level2"

    def advance(self, h, z, qx, qy, dx, duration, friction):
        remaining = duration
        h = h.copy()
        for _ in range(500):
            u, v = velocity(qx, h), velocity(qy, h)
            wave = np.sqrt(G * h)
            speed = np.max(np.maximum(abs(u), abs(v)) + wave)
            dt = min(remaining, 0.4 * dx / max(speed, 1e-8))
            fx, xx, xy = flux(h, u, v, z, 1)
            fy, yy, yx = flux(h, v, u, z, 0)
            h -= (fx + fy) * (dt / dx)
            if not np.isfinite(h).all() or h.min() < -1e-8:
                raise ValueError("Unstable SWE step. Reduce the time step or inflow.")
            h = np.maximum(h, 0)
            qx -= (xx + yx) * (dt / dx)
            qy -= (xy + yy) * (dt / dx)
            drag = 1 + dt * G * friction**2 * np.hypot(qx, qy) / np.maximum(h, DRY) ** (7 / 3)
            qx[:] = np.where(h > DRY, qx / drag, 0)
            qy[:] = np.where(h > DRY, qy / drag, 0)
            remaining -= dt
            if remaining < 1e-10:
                return h, velocity(np.hypot(qx, qy), h)
        raise ValueError("Exceeded SWE substep budget")
