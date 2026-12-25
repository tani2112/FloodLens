import { jsPDF } from 'jspdf';
import { fmt, peak, clock, risk, type Run } from '../data/model';

export function report(run: Run) {
  const doc = new jsPDF(),
    a = run.analysis;
  const line = (label: string, x: number, y: number, size = 10, color = '#15283b', bold = false) => {
    doc
      .setTextColor(color)
      .setFont('helvetica', bold ? 'bold' : 'normal')
      .setFontSize(size);
    doc.text(label, x, y);
  };
  function heading() {
    doc.setFillColor('#112b49').rect(0, 0, 210, 34, 'F');
    line('FloodLens   /   SCENARIO REPORT', 16, 14, 10, '#80d9e8', true);
    line(run.basin.name, 16, 26, 18, '#ffffff', true);
    line(run.id + '   /   ' + run.created.slice(0, 10), 16, 44, 9);
    line(
      (a?.model ?? 'Illustrative replay') +
        '   /   ' +
        run.source +
        '   /   ' +
        run.basin.cell +
        ' m grid',
      16,
      52
    );
    line('Screening only. Follow official emergency guidance.', 16, 284, 9, '#985215');
    line(String(doc.getNumberOfPages()), 190, 284, 9);
  }
  heading();
  ['Depth (m)', 'Area (km²)', 'Speed (m/s)'].forEach((label, k) => {
    const x = 16 + 61 * k;
    doc.setFillColor('#edf5ff').roundedRect(x, 61, 56, 26, 2, 2, 'F');
    line('Peak ' + label, x + 4, 70, 9);
    line(fmt(peak(run, (['depth', 'area', 'velocity'] as const)[k]), 2), x + 4, 81, 16, '#165fdf', true);
  });
  line('Inundation over time', 16, 101, 13, '#15283b', true);
  const duration = run.frames.at(-1)!.minute,
    max = peak(run, 'area') || 1;
  doc.setDrawColor('#b5c7dd');
  for (let i = 0; i < 4; i++) doc.line(16, 150 - i * 13, 194, 150 - i * 13);
  doc.setDrawColor('#165fdf').setLineWidth(0.7);
  run.frames.slice(1).forEach((f, i) => {
    const prev = run.frames[i];
    doc.line(
      16 + (178 * prev.minute) / duration,
      150 - (39 * prev.area) / max,
      16 + (178 * f.minute) / duration,
      150 - (39 * f.area) / max
    );
  });
  line('0 min', 16, 157, 9);
  line(fmt(duration, 1) + ' min', 170, 157, 9);
  line('Model and coverage', 16, 171, 13, '#15283b', true);
  line('Elevation    ' + (a?.dataset.source ?? 'Illustrative corridor').slice(0, 68), 16, 182);
  line(
    'Step    ' +
      (a?.timeStepSeconds ?? '-') +
      ' s     /     Water balance error    ' +
      fmt(run.balance ?? null, 5) +
      '%',
    16,
    190
  );
  line('Inflow    ' + (run.release?.name ?? run.event).slice(0, 70), 16, 198);
  line('Terrain SHA-256    ' + (a?.dataset.sha256 ?? 'N/A'), 16, 206, 8);
  line('Full-run exposure', 16, 221, 13, '#15283b', true);
  let y = 234;
  const sites = [...run.places, ...(run.facilities ?? [])];
  if (!sites.length) line('No site coverage supplied.', 16, y);
  for (const site of sites) {
    if (y > 265) {
      doc.addPage();
      heading();
      y = 66;
    }
    line(site.name.slice(0, 32), 16, y);
    line(fmt(site.depth, 2) + ' m', 92, y);
    line(site.arrival === null ? 'No arrival' : clock(site.arrival), 122, y);
    line(risk(site), 163, y, 10, '#165fdf', true);
    y += 8;
  }
  doc.save(run.id + '-report.pdf');
}
