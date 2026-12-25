import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first();

test('playback, layers, map selection, measurements and downloads', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  const sites = page.locator('.site-label');
  await expect(sites).toHaveCount(7);
  for (const label of ['Velocity', 'Arrival time', 'Depth']) {
    await button(page, label).click();
    await expect(button(page, label)).toHaveAttribute('aria-pressed', 'true');
  }
  await button(page, 'Layers').click();
  await page.getByLabel('Settlements', { exact: true }).uncheck();
  await expect(sites).toHaveCount(1);
  await page.getByLabel('Settlements', { exact: true }).check();
  await button(page, 'Layers').click();
  await button(page, 'Full screen').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.fullscreen')).toHaveCount(0);
  await button(page, 'Restart').click();
  await button(page, 'Play').click();
  await expect(page.locator('.scrub')).toHaveValue('1');
  await button(page, 'Pause').click();
  await button(page, 'Next frame').click();
  await button(page, 'Measure or inspect').click();
  await button(page, 'Distance').click();
  for (const x of [140, 210]) await page.locator('.map-wrap').click({ position: { x, y: 145 } });
  await expect(page.locator('.map-message')).toContainText('km');
  await button(page, 'Clear').click();
  await page.locator('.risk-row').nth(1).click();
  await expect(page.locator('.map-message')).toContainText('Rasuwagadhi');
  await button(page, 'Export').click();
  for (const [i, key] of ['features', 'timesteps', 'settlements', 'Settlement', '<kml'].entries()) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.export-list button').nth(i).click(),
    ]);
    const content = await readFile(await download.path(), 'utf8');
    if (i >= 3) expect(content).toContain(key);
    else expect(JSON.parse(content)[key].length).toBeGreaterThan(0);
  }
  expect(errors).toEqual([]);
});
test('local run survives reload, matches the Level 1 reference and compares with a replay', async ({
  page,
}) => {
  await page.goto('/simulations/new/study-area');
  await button(page, 'Continue').click();
  const duration = page.locator('[name=simulationDurationHr]');
  await duration.fill('0');
  await button(page, 'Continue').click();
  await expect(page).toHaveURL(/scenario$/);
  await duration.fill('0.5');
  await button(page, 'Continue').click();
  await button(page, 'Continue').click();
  await button(page, 'Run simulation').click();
  await button(page, 'Confirm and run').click();
  await expect(page).toHaveURL(/local-.+\/overview/);
  await page.reload();
  await expect(page.locator('main')).toContainText('75.59 m');
  await expect(page.locator('main')).toContainText('0.750 km²');
  await page.locator('.compare-link').click();
  await button(page, 'Compare').click();
  await expect(page.locator('table')).toContainText('0.75');
  await expect(page.locator('.compact')).toHaveCount(2);
});
test('phone navigation and all examples without WebGL', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    const context = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      if (type.includes('webgl')) return null;
      return Reflect.apply(context, this, [type, ...rest]);
    } as typeof context;
  });
  await page.goto('/');
  await expect(page.locator('.leaflet-container')).toBeVisible();
  for (let i = 0; i < 5; i++) {
    await page.locator('.title-btn').click();
    await page.locator('.run-picker a').nth(i).click();
    await expect(page.locator('.leaflet-container')).toBeVisible();
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375);
  }
  await button(page, 'Menu').click();
  await page.getByRole('link', { name: 'Simulations', exact: true }).click();
  await expect(page.locator('.registry-row')).toHaveCount(5);
  await page.getByRole('searchbox').fill('Rishi');
  await expect(page.locator('.registry-row')).toHaveCount(1);
});

test('appearance follows the system, persists overrides and works on mobile', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await button(page, 'Appearance').click();
  await button(page, 'Light').click();
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await button(page, 'Collapse sidebar').click();
  await expect(button(page, 'Expand sidebar')).toBeVisible();
  await button(page, 'Hide risk').click();
  await expect(page.locator('.risks')).toHaveCount(0);
  await button(page, 'Show risk').click();
  await button(page, 'Layers').click();
  await page.getByLabel('Flood opacity').fill('40');
  await expect(page.getByLabel('Flood opacity')).toHaveValue('40');
  await button(page, 'Layers').click();
  await page.setViewportSize({ width: 375, height: 812 });
  await button(page, 'Appearance').click();
  await button(page, 'Dark').click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await button(page, 'Export').click();
  await expect(page.locator('dialog')).toBeVisible();
  await button(page, 'Close').click();
  await button(page, 'Appearance').click();
  await button(page, 'System').click();
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375);
});

test('3D terrain stays lazy and playback returns to the same frame in 2D', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.site-label')).toHaveCount(7, { timeout: 20000 });
  expect(
    await page.evaluate(() =>
      performance.getEntriesByType('resource').some((r) => r.name.includes('twin/Scene'))
    )
  ).toBe(false);
  await page.getByRole('link', { name: '3D view' }).click();
  await expect(page.locator('.scene canvas')).toBeVisible({ timeout: 25000 });
  await button(page, 'Source').click();
  const timeline = page.getByLabel('Simulation time');
  await timeline.fill('3');
  await expect(timeline).toHaveValue('3');
  // A software renderer may advance several frames between Playwright polls.
  // Record changes in the page to check the first step and the actual paused frame.
  await timeline.evaluate((input) => {
    const observer = new MutationObserver(() => {
      input.dataset.firstStep = (input as HTMLInputElement).value;
      observer.disconnect();
    });
    observer.observe(input, { attributes: true, attributeFilter: ['value'] });
  });
  await button(page, 'Play').click();
  await expect(timeline).toHaveAttribute('data-first-step', '4', { timeout: 10000 });
  await button(page, 'Pause').click();
  await expect(button(page, 'Play')).toBeVisible();
  const paused = await timeline.inputValue();
  expect(Number(paused)).toBeGreaterThan(3);
  await page.getByRole('link', { name: '2D', exact: true }).click();
  await expect(page.locator('.scrub')).toHaveValue(paused);
  expect(errors).toEqual([]);
});

test('uploaded release and facilities feed the model, maps and report', async ({ page }) => {
  await page.goto('/simulations/new/study-area');
  await button(page, 'Continue').click();
  await page.locator('[name=simulationDurationHr]').fill('0.05');
  const csv = page.getByLabel('Release hydrograph', { exact: true });
  const sites = page.getByLabel('Infrastructure GeoJSON', { exact: true });
  const source = {
    type: 'Feature',
    properties: { name: 'QA point', category: 'test fixture' },
    geometry: { type: 'Point', coordinates: [85.41267, 28.312] },
  };
  await csv.setInputFiles({
    name: 'short.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('time_s,discharge_m3s\n0,1\n5,2'),
  });
  await expect(page.getByRole('alert')).toContainText('ends before');
  await csv.setInputFiles({
    name: 'input.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('time_s,discharge_m3s\n0,100\n90,300\n180,100'),
  });
  await sites.setInputFiles({
    name: 'points.geojson',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: [source] })),
  });
  await expect(page.getByText('1 infrastructure point')).toBeVisible();
  await button(page, 'Continue').click();
  await button(page, 'Continue').click();
  await button(page, 'Run simulation').click();
  await button(page, 'Confirm and run').click();
  await expect(page).toHaveURL(/overview$/);
  await expect(page.locator('.site-label.facility')).toHaveCount(1);
  await page.locator('.tabs').getByText('Impact').click();
  await button(page, 'Infrastructure').click();
  await page.getByRole('button', { name: 'QA point' }).click();
  await expect(page.locator('.map-message')).toContainText('QA point');
  await button(page, 'Export').click();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.export-list button').nth(1).click(),
  ]);
  const { analysis } = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(analysis.peaks.discharge).toBeCloseTo(300 - 500 / 90);
  expect(analysis.injectedM3).toBeCloseTo(36000);
  const [zip] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.export-list button').nth(5).click(),
  ]);
  const { unzipSync } = await import('fflate');
  const parts = unzipSync(await readFile(await zip.path()));
  expect(Object.keys(parts)).toEqual(
    expect.arrayContaining(['extent.shp', 'extent.shx', 'extent.dbf', 'extent.prj', 'metadata.json'])
  );
});

test('short CSV pulse survives the five-second step, sensitivity, linked comparison and PDF', async ({
  page,
}) => {
  await page.goto('/simulations/new/study-area');
  await button(page, 'Continue').click();
  await page.locator('[name=simulationDurationHr]').fill('0.05');
  await page.getByLabel('Release hydrograph', { exact: true }).setInputFiles({
    name: 'pulse.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('time_s,discharge_m3s\n0,0\n2,1000\n4,0\n180,0'),
  });
  await expect(page.getByText(/2,000 m³ released/)).toBeVisible();
  await button(page, 'Continue').click();
  await button(page, 'Continue').click();
  await button(page, 'Run simulation').click();
  await button(page, 'Confirm and run').click();
  await expect(page).toHaveURL(/overview$/);
  await button(page, 'Export').click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.export-list button').nth(1).click(),
  ]);
  const { analysis } = JSON.parse(await readFile(await dl.path(), 'utf8'));
  expect(analysis.injectedM3).toBeCloseTo(2000);
  expect(analysis.peaks.discharge).toBe(400);
  if (process.env.PYTHON) {
    const { execFileSync } = await import('node:child_process');
    const python = JSON.parse(
      execFileSync(
        process.env.PYTHON,
        [
          '-c',
          `
import json
from simulation.engine import HydrodynamicEngineConfig,HydrodynamicSimulationEngine
from gis.basins import BASINS
c=HydrodynamicEngineConfig(aoi_id=BASINS['NP']['id'],simulation_duration_hr=.05,time_step_s=5,
release={"points":[[0,0],[2,1000],[4,0],[180,0]]})
print(json.dumps(HydrodynamicSimulationEngine(c).run_simulation().analysis))
`,
        ],
        { cwd: '..', encoding: 'utf8' }
      )
    );
    for (const k in python.peaks) expect(analysis.peaks[k]).toBeCloseTo(python.peaks[k], 6);
  }
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    page.getByText('Scenario report · PDF').click(),
  ]);
  expect((await readFile(await pdf.path())).subarray(0, 4).toString()).toBe('%PDF');
  await page.keyboard.press('Escape');
  await button(page, 'Run sensitivity analysis').click();
  await page.getByText('Compare lower and upper runs').click();
  await page.getByLabel('Comparison mode').selectOption('Difference');
  await expect(page.locator('.aligned-grid canvas')).toBeVisible();
  await page.getByLabel('Comparison mode').selectOption('Swipe');
  await page.getByLabel('Swipe across runs').fill('25');
  await button(page, 'Play both').click();
  await expect(page.getByLabel('Linked time')).toHaveValue('1');
});

test('custom study area accepts a local geographic DEM', async ({ page }) => {
  const { writeArrayBuffer } = await import('geotiff');
  const data = writeArrayBuffer(new Uint16Array(10000).fill(120), {
    width: 100,
    height: 100,
    ModelPixelScale: [0.0002, 0.0002, 0],
    ModelTiepoint: [0, 0, 0, 85.3, 28.2, 0],
    GeographicTypeGeoKey: 4326,
    GTModelTypeGeoKey: 2,
    GTRasterTypeGeoKey: 1,
  });
  await page.goto('/simulations/new/study-area');
  await button(page, 'Draw area or upload DEM').click();
  await page
    .getByLabel('Elevation GeoTIFF')
    .setInputFiles({ name: 'basin.tif', mimeType: 'image/tiff', buffer: Buffer.from(data) });
  await expect(page.getByText('Click the breach location')).toBeVisible();
  await page.getByLabel('Draw the study region').click();
  await button(page, 'Use custom terrain').click();
  await expect(page.getByText(/Selected ·/)).toBeVisible();
  await button(page, 'Continue').click();
  await page.locator('[name=simulationDurationHr]').fill('0.05');
  await button(page, 'Continue').click();
  await button(page, 'Continue').click();
  await button(page, 'Run simulation').click();
  await button(page, 'Confirm and run').click();
  await expect(page).toHaveURL(/overview$/);
  await page.reload();
  await expect(page.locator('main')).toContainText('Custom terrain');
  await expect(page.locator('.leaflet-container')).toBeVisible();
});

test('settlement detail and 3D footprints work without online tiles', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('.speed-key').first()).toContainText('0.5');
  const tile = page.waitForResponse((r) => r.url().includes('12074-6858.pbf') && r.ok());
  await page.locator('.risk-row').filter({ hasText: 'Dhunche' }).click();
  await tile;
  await page.getByRole('link', { name: '3D view' }).click();
  await page.getByLabel('Focus on buildings').selectOption({ label: 'Dhunche' });
  await expect(page.getByText(/nearby footprints/)).toBeVisible({ timeout: 20000 });
});
