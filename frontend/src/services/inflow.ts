import { discharge, type Draft } from '../data/model';

// Integrate each linear segment, splitting at every CSV knot inside this step.
export function inflowCurve(draft: Draft) {
  const p = draft.parameters,
    q = discharge(draft.type, p),
    peak = p.breachFormationTimeMin * 60;
  const points = draft.release?.points;
  let pointer = 1,
    remaining = p.reservoirVolumeMm3 * 1e6;
  return (time: number, dt: number) => {
    let volume = 0;
    if (points) {
      let start = time;
      while (start < time + dt) {
        while (pointer < points.length - 1 && points[pointer][0] <= start) pointer++;
        const [a, u] = points[pointer - 1],
          [b, v] = points[pointer];
        const stop = pointer === points.length - 1 ? time + dt : Math.min(b, time + dt);
        volume += (stop - start) * (u + ((v - u) * ((start + stop) / 2 - a)) / (b - a));
        start = stop;
      }
    } else if (draft.type === 'water_release') {
      // Immediate peak, exponential drawdown with integral equal to reservoir volume.
      const tau = (p.reservoirVolumeMm3 * 1e6) / q;
      volume = p.reservoirVolumeMm3 * 1e6 * Math.exp(-time / tau) * -Math.expm1(-dt / tau);
    } else if (time <= 2 * peak)
      volume = q * dt * (time <= peak ? time / peak : Math.exp(1 - time / peak));
    volume = Math.max(0, Math.min(volume, remaining));
    remaining -= volume;
    return volume / dt;
  };
}
