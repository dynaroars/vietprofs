// Print the visible text of a web page rendered in headless Chromium.
//
// Usage: npm run read-page -- <url> [--chars=20000]
//
// Fallback for scheduled runs when WebFetch or curl gets a 403, an empty JavaScript shell, or
// a bot wall: a real browser often gets through. Needs `npx playwright install chromium` (the
// cloud environment's setup script installs it). Exit code 2 means the page still failed.
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { chars: { type: 'string' } },
});
const url = positionals[0];
const parsedChars = values.chars !== undefined ? Number(values.chars) : 20000;
const maxChars = Number.isFinite(parsedChars) && parsedChars > 0 ? parsedChars : 20000;

if (!url) {
  console.error('Usage: npm run read-page -- <url> [--chars=20000]');
  process.exit(1);
}

async function launchChromium() {
  try {
    return await chromium.launch();
  } catch (error) {
    const fallbacks = [
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      '/opt/pw-browsers/chromium',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
    ].filter((p): p is string => Boolean(p) && fs.existsSync(p as string));
    for (const executablePath of fallbacks) {
      try {
        return await chromium.launch({ executablePath });
      } catch {
        // try next fallback
      }
    }
    throw error;
  }
}

const browser = await launchChromium();
try {
  const page = await browser.newPage({
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  });
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  const status = response?.status() ?? 0;
  const text = (
    await page
      .locator('body')
      // biome-ignore lint/performance/useDomNodeTextContent: innerText excludes script/style tags and returns rendered page text
      .innerText()
      .catch(() => '')
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  console.log(`HTTP ${status} ${page.url()}`);
  console.log(`Title: ${await page.title()}`);
  console.log('');
  console.log(text.slice(0, maxChars));
  if (status >= 400 || text.length < 200) process.exitCode = 2;
} catch (error) {
  console.error(`Failed: ${(error as Error).message}`);
  process.exitCode = 2;
} finally {
  await browser.close();
}
