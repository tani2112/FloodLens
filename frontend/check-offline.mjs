import { preview } from 'vite';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const server = await preview({ preview: { host: '127.0.0.1', port: 5299, strictPort: true } });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:5299/');
  await page.evaluate(async () => {
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(Error('Offline install timed out')), 20000)),
    ]);
  });
  await page.context().setOffline(true);
  await page.reload();
  await page.locator('.title-btn').waitFor();
  assert.match(await page.locator('main').innerText(), /Bhote Koshi/);
  await page.goto('http://127.0.0.1:5299/simulations/new/study-area');
  await page.getByText('Choose a study area').waitFor();
  assert.equal(await page.evaluate(async () => (await fetch('/terrain/NP.bin')).ok), true);
  console.log('Offline dashboard, deep link and DEM passed.');
} finally {
  await browser.close();
  server.httpServer.close();
}
