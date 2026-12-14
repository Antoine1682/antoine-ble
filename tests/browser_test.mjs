// Headless check: type Lukas, download the zip, screenshot the page.
const pw = process.env.PLAYWRIGHT_CORE || 'playwright-core';
const pwMod = await import(pw);
const chromium = pwMod.chromium || pwMod.default.chromium;
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 8765;
const shot = '/opt/cursor/artifacts/name-eingeben.png';
const zipPath = '/tmp/js-zips/Lukas-browser.zip';
mkdirSync('/tmp/js-zips', { recursive: true });
mkdirSync('/opt/cursor/artifacts', { recursive: true });

const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
});

function waitForServer() {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = async () => {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/index.html`);
        if (res.ok) return resolve();
      } catch { /* retry */ }
      if (Date.now() - start > 10000) return reject(new Error('server did not start'));
      setTimeout(tick, 150);
    };
    tick();
  });
}

try {
  await waitForServer();
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
  await page.click('#accept-disclaimer');
  await page.fill('#name', 'Lukas');
  await page.screenshot({ path: shot, fullPage: true });

  await page.fill('#name', '!!!');
  await page.click('#go');
  const bad = (await page.textContent('#err')).trim();
  if (!bad.includes('Nur 1 bis 12 Zeichen')) throw new Error('missing invalid-name error: ' + bad);

  await page.fill('#name', 'Lukas');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 120000 }),
    page.click('#go'),
  ]);
  await download.saveAs(zipPath);
  await page.screenshot({ path: '/opt/cursor/artifacts/name-eingeben-lukas.png', fullPage: true });
  await browser.close();
  console.log('downloaded', zipPath);
  console.log('screenshot', shot);
} finally {
  server.kill('SIGTERM');
}
