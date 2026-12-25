import { useState, useEffect, useRef } from 'react';
import { clock, fmt, type Run } from '../../data/model';
import { frameData } from '../map/geometry';
import { msg } from './ui';
import { download } from './ExportModal';
type Mask = {
  metadata?: unknown;
  datasetId: string;
  gridSha256: string;
  source: string;
  observedAt: string;
  scenarioStart: string;
  mask: number[][];
};
async function score(run: Run, index: number, file: File) {
  if (file.size > 4_000_000) throw Error('Use a JSON mask smaller than 4 MB.');
  const obs: Mask = JSON.parse(await file.text());
  const {
    bounds: [w, s, e, n],
    rows,
    cols,
    id,
    sha256,
  } = run.basin;
  if (run.analysis?.dataset?.sha256 !== sha256) throw Error('Run uses a different DEM version.');
  if (
    obs.datasetId !== id ||
    obs.gridSha256 !== sha256 ||
    !Array.isArray(obs.mask) ||
    obs.mask.length !== rows
  )
    throw Error('Observation grid does not match this DEM.');
  const minute = run.frames[index].minute;
  const times = [obs.observedAt, obs.scenarioStart];
  if (
    typeof obs.source !== 'string' ||
    !obs.source.trim() ||
    times.some((t) => typeof t !== 'string' || !t.endsWith('Z') || !Number.isFinite(Date.parse(t))) ||
    Math.abs(Date.parse(times[0]) - Date.parse(times[1]) - minute * 60000) > 500
  )
    throw Error('Supply the observation source and UTC timestamps matching the selected elapsed time.');
  const wet = new Uint8Array(rows * cols);
  for (const f of (await frameData(run, index)).features) {
    const [[x, y], , [x2, y2]] = f.geometry.coordinates[0];
    const r = Math.floor((rows * (n - (y + y2) / 2)) / (n - s)),
      c = Math.floor((cols * ((x + x2) / 2 - w)) / (e - w));
    if (r < 0 || c < 0 || r >= rows || c >= cols) throw Error('Extent exceeds DEM coverage.');
    wet[r * cols + c] = 1;
  }
  let tp = 0,
    tn = 0,
    fp = 0,
    fn = 0;
  const difference = obs.mask.map((line, r) => {
    if (!Array.isArray(line) || line.length !== cols) throw Error('Wrong number of columns.');
    return line.map((value, c) => {
      if (value === -1) return -1;
      if (value !== 0 && value !== 1) throw Error('Mask must contain only 0, 1 and -1.');
      const model = wet[r * cols + c];
      if (model && value) {
        tp++;
        return 1;
      }
      if (model) {
        fp++;
        return 2;
      }
      if (value) {
        fn++;
        return 3;
      }
      tn++;
      return 0;
    });
  });
  if (!tp && !tn && !fp && !fn) throw Error('No valid observation cells.');
  const ratio = (a: number, b: number) => (b ? a / b : null);
  return {
    runId: run.id,
    minute,
    datasetId: id,
    gridSha256: sha256,
    source: obs.source,
    observedAt: obs.observedAt,
    scenarioStart: obs.scenarioStart,
    metadata: obs.metadata,
    tp,
    tn,
    fp,
    fn,
    iou: ratio(tp, tp + fp + fn),
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn),
    difference,
    legend: ['both dry', 'both wet', 'model only', 'observation only'],
  };
}
function Coverage({ cells }: { cells: number[][] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    cells.forEach((line, r) =>
      line.forEach((v, c) => {
        ctx.fillStyle = ['#c4ccd7', '#f0f5fa', '#047865', '#e29935', '#753ed3'][v + 1];
        ctx.fillRect(c, r, 1, 1);
      })
    );
  }, [cells]);
  return (
    <>
      <canvas
        aria-label="Observed and modelled water comparison"
        ref={canvas}
        width={cells[0].length}
        height={cells.length}
        style={{ width: '100%', imageRendering: 'pixelated' }}
      />
      <small>
        North up · Green both wet · Orange model only · Purple observation only · Gray unknown · White dry
      </small>
    </>
  );
}
export function Observation({ run, index, set }: { run: Run; index: number; set: (i: number) => void }) {
  const [result, save] = useState<Awaited<ReturnType<typeof score>>>();
  const [error, fail] = useState('');
  const [waiting, wait] = useState(false);
  if (!run.analysis)
    return (
      <p>
        Validation requires a computed run with a verified grid. Examples and legacy replays cannot be
        scored.
      </p>
    );
  const frame = run.frames[index];
  return (
    <>
      <p>
        Compare the selected frame with an independent water mask. Only cells with valid observations
        count. Files stay in this browser.
      </p>
      <label>
        Elapsed time{' '}
        <select
          disabled={waiting}
          aria-label="Observation frame"
          value={index}
          onChange={(e) => {
            set(+e.target.value);
            save(undefined);
            fail('');
          }}
        >
          {run.frames.map((f, i) => (
            <option key={i} value={i}>
              {clock(f.minute)}
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary>Required mask format</summary>
        <p>
          JSON · {run.basin.rows} rows north to south, {run.basin.cols} columns west to east. Water 1, dry
          0, unknown −1. Include source and UTC observation and scenario start times ending in Z, exactly{' '}
          {Math.round(frame.minute * 60)} seconds apart. Verify the acquisition and alignment
          independently.
        </p>
        <button
          className="link"
          onClick={() =>
            download(
              'observation-template.json',
              JSON.stringify({
                datasetId: run.basin.id,
                gridSha256: run.basin.sha256,
                source: '',
                observedAt: '',
                scenarioStart: '',
                mask: Array.from({ length: run.basin.rows }, () => Array(run.basin.cols).fill(-1)),
              }),
              'application/json'
            )
          }
        >
          Download blank grid
        </button>
      </details>
      <label>
        Observation JSON
        <input
          type="file"
          accept=".json"
          disabled={waiting}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            e.target.value = '';
            save(undefined);
            fail('');
            wait(true);
            try {
              save(await score(run, index, f));
            } catch (err) {
              fail(msg(err));
            } finally {
              wait(false);
            }
          }}
        />
      </label>
      {waiting && <p>Comparing cells…</p>}
      {error && <p role="alert">{error}</p>}
      {result && result.minute === frame.minute && (
        <>
          <h3>User-supplied observation</h3>
          <Coverage cells={result.difference} />
          <small>
            {result.source} · {result.observedAt}
          </small>
          <dl>
            {(['iou', 'precision', 'recall', 'f1'] as const).map((k) => (
              <div className="pair" key={k}>
                <dt>{k === 'iou' ? 'IoU' : k === 'f1' ? 'F1' : k}</dt>
                <dd>{fmt(result[k], 3)}</dd>
              </div>
            ))}
            <dt>Both wet / dry</dt>
            <dd>
              {result.tp} / {result.tn}
            </dd>
            <dt>Model / observed only</dt>
            <dd>
              {result.fp} / {result.fn}
            </dd>
          </dl>
          <button
            className="btn"
            onClick={() =>
              download(
                run.id + '-validation.json',
                JSON.stringify({ ...result, bounds: run.basin.bounds, crs: 'EPSG:4326' }),
                'application/json'
              )
            }
          >
            Save scores & difference grid
          </button>
        </>
      )}
    </>
  );
}
