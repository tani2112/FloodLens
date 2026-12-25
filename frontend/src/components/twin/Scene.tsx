import { Buildings } from './Buildings';
import { Gradients } from './Gradients';
import { useMemo, useEffect, useState, useRef } from 'react';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import { DoubleSide, TextureLoader, SRGBColorSpace, Texture, Vector3 } from 'three';
import { surface, waterGeometry, type Surface } from './surface';
import { colors, fmt, risk, type Run, type Flood, type Variable } from '../../data/model';

type Props = {
  run: Run;
  data: Flood;
  z: Int16Array;
  variable: Variable;
  exaggeration: number;
  options: {
    Infrastructure: boolean;
    Water: boolean;
    Buildings: boolean;
    River: boolean;
    Gradients: boolean;
    Settlements: boolean;
    Source: boolean;
  };
  opacity: number;
  preset: { name: string; coords?: number[] };
  coverage: (s: string) => void;
  inspect: (info: string) => void;
};

function Terrain({ grid, run, inspect }: { grid: Surface; run: Run; inspect: Props['inspect'] }) {
  const geometry = useMemo(() => grid.terrain(), [grid]);
  const [texture, set] = useState<Texture>();
  useEffect(() => {
    let active = true;
    const image = new TextureLoader().load(
      run.basin.custom?.image ?? '/terrain/' + run.basin.key + '.webp',
      (t) => {
        if (active) {
          t.colorSpace = SRGBColorSpace;
          t.anisotropy = 4;
          set(t);
        }
      }
    );
    return () => {
      active = false;
      image.dispose();
    };
  }, [run]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh
      geometry={geometry}
      onClick={(e) => {
        if (e.delta > 4) return;
        const { lon, lat, elevation } = grid.inspect(e.point.x, e.point.z);
        inspect(lat.toFixed(4) + '° N · ' + lon.toFixed(4) + '° E · terrain ' + fmt(elevation, 0) + ' m');
      }}
    >
      <meshStandardMaterial
        key={texture?.uuid ?? 'loading'}
        map={texture ?? null}
        color={texture ? '#ffffff' : '#96ae9e'}
        roughness={1}
        side={DoubleSide}
      />
    </mesh>
  );
}
function Water({ grid, run, data, opacity, variable, inspect }: Props & { grid: Surface }) {
  const geometry = useMemo(() => waterGeometry(grid, run, data, variable), [grid, run, data, variable]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  function read(e: ThreeEvent<MouseEvent>) {
    e.stopPropagation();
    if (e.delta > 4) return;
    const p = data.features[geometry.userData.owners[e.faceIndex ?? 0]].properties;
    const { lon, lat } = grid.inspect(e.point.x, e.point.z);
    inspect(
      lat.toFixed(4) +
        '° N · ' +
        lon.toFixed(4) +
        '° E · ' +
        fmt(p.depth, 2) +
        ' m · ' +
        fmt(p.velocity, 2) +
        ' m/s · arrival ' +
        fmt(p.arrival, 2) +
        ' min'
    );
  }
  return (
    <mesh geometry={geometry} renderOrder={2} onClick={read}>
      <meshStandardMaterial
        roughness={0.22}
        metalness={0.08}
        vertexColors
        side={DoubleSide}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
        transparent
        opacity={opacity}
        depthWrite={false}
      />
    </mesh>
  );
}
function River({ grid, run }: { grid: Surface; run: Run }) {
  const points = useMemo(() => {
    const result: Vector3[] = [];
    const route = run.basin.route;
    for (let i = 1; i < route.length; i++) {
      const [x, y] = route[i - 1],
        [lon, lat] = route[i];
      const n = Math.ceil(
        grid.point(x, y).distanceTo(grid.point(lon, lat)) / (grid.scale * run.basin.cell * 0.5)
      );
      for (let j = 0; j < n; j++)
        result.push(grid.point(x + ((lon - x) * j) / n, y + ((lat - y) * j) / n, 4));
    }
    return result;
  }, [grid, run]);
  return <Line points={points} color="#299adb" lineWidth={1.8} />;
}
function Sites({ grid, run, inspect, options, exaggeration }: Props & { grid: Surface }) {
  const sites = [
    { name: run.basin.origin, coords: run.basin.route[0] },
    ...run.places,
    ...(run.facilities ?? []),
  ];
  return (
    <>
      {sites.map(({ name, coords: [x, y] }, i) => {
        if (i > run.places.length ? !options.Infrastructure : i ? !options.Settlements : !options.Source)
          return null;
        const p = grid.point(x, y);
        const place = run.places[i - 1] ?? run.facilities?.[i - 1 - run.places.length];
        return (
          <group
            key={name}
            position={[p.x, p.y * exaggeration, p.z]}
            onClick={(e) => {
              e.stopPropagation();
              if (e.delta < 5)
                inspect(
                  name +
                    ' · ' +
                    y.toFixed(4) +
                    '° N · ' +
                    x.toFixed(4) +
                    '° E' +
                    (place ? ' · peak ' + fmt(place.depth, 2) + ' m · ' + risk(place) : ' · source')
                );
            }}
          >
            <mesh position-y={0.12}>
              <cylinderGeometry args={[0.009, 0.009, 0.24, 6]} />
              <meshBasicMaterial color="#172c45" />
            </mesh>
            <mesh position-y={0.25}>
              <sphereGeometry args={[i ? 0.045 : 0.058, 16, 12]} />
              <meshBasicMaterial color={place ? colors[risk(place)] : '#182d47'} />
            </mesh>
            <mesh position-y={0.25}>
              <sphereGeometry args={[i ? 0.055 : 0.069, 16, 12]} />
              <meshBasicMaterial side={1} color="white" />
            </mesh>
          </group>
        );
      })}
    </>
  );
}
function Camera({ grid, preset, run, exaggeration }: Props & { grid: Surface }) {
  const control = useRef<React.ElementRef<typeof OrbitControls>>(null);
  const { camera, size, invalidate } = useThree();
  const scale = useRef(exaggeration);
  scale.current = exaggeration;
  useEffect(() => {
    const controls = control.current;
    if (!controls) return;
    const [lon, lat] = preset.coords ?? run.basin.route[0];
    const focus = preset.name === 'Source' || !!preset.coords;
    const target = focus
      ? grid.point(lon, lat)
      : grid.point(
          (run.basin.bounds[0] + run.basin.bounds[2]) / 2,
          (run.basin.bounds[1] + run.basin.bounds[3]) / 2
        );
    target.y *= scale.current;
    const distance = preset.coords
      ? grid.scale * Math.min(590, run.basin.cell * run.basin.cols * 0.65)
      : focus
        ? 1.5
        : Math.max(9.8, ((grid.width * size.height) / size.width) * 1.18);
    const direction = focus
      ? preset.coords
        ? new Vector3(0.2, 0.87, 0.77)
        : new Vector3(0.14, 1.18, 0.57)
      : preset.name === 'Overhead'
        ? new Vector3(0, 1, 0.001)
        : new Vector3(0.24, 0.82, 0.92);
    if (preset.name === 'Overhead' && !focus) direction.multiplyScalar(1.55);
    camera.position.copy(target).addScaledVector(direction, distance);
    controls.target.copy(target);
    controls.update();
    invalidate();
  }, [grid, preset, run, camera, size.width, size.height, invalidate]);
  return (
    <OrbitControls
      ref={control}
      makeDefault
      minDistance={Math.min(0.09, grid.scale * 85)}
      maxDistance={55}
      maxPolarAngle={Math.PI * 0.485}
      enableDamping={false}
    />
  );
}
export default function Scene(props: Props) {
  const { run, z, options, exaggeration, inspect } = props;
  const grid = useMemo(() => surface(run.basin, z), [run, z]);
  return (
    <>
      <ambientLight intensity={1.6} />
      <directionalLight position={[-6, 12, 5]} intensity={1.8} />
      <group scale={[1, exaggeration, 1]}>
        <Terrain grid={grid} run={run} inspect={inspect} />
        {options.Buildings && props.preset.coords && (
          <Buildings z={z} run={run} grid={grid} center={props.preset.coords} report={props.coverage} />
        )}
        {options.River && !run.basin.custom && <River grid={grid} run={run} />}
        {options.Gradients && options.Water && run.analysis && (
          <Gradients grid={grid} run={run} z={z} data={props.data} />
        )}
        {options.Water && props.data.features.length > 0 && <Water {...props} grid={grid} />}
      </group>
      {!props.preset.coords && <Sites {...props} grid={grid} />}
      <Camera {...props} grid={grid} />
    </>
  );
}
