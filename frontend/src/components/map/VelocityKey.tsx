import { palette, speedBands } from '../../data/model';
export function VelocityKey() {
  return (
    <div className="speed-key" aria-label="Velocity bands in metres per second">
      {palette.velocity.map((color, i) => (
        <span key={color}>
          <i style={{ background: color }} />
          {speedBands[i]}
          {i === speedBands.length - 1 ? '+' : ''}
        </span>
      ))}
    </div>
  );
}
