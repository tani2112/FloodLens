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
  await expect(page.locator('main')).toContainText('75.50 m');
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
