// Print the visible text of a web page rendered in headless Chromium.
//
// Usage: npm run read-page -- <url> [--chars=20000]
//
// Fallback for scheduled runs when WebFetch or curl gets a 403, an empty JavaScript shell, or
// a bot wall: a real browser often gets through. Needs `npx playwright install chromium` (the
// cloud environment's setup script installs it). Exit code 2 means the page still failed.
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const url = args.find((a) => !a.startsWith('--'));
const charsArg = args.find((a) => a.startsWith('--chars='));
const maxChars = charsArg ? Number(charsArg.slice('--chars='.length)) : 20000;

if (!url) {
  console.error('Usage: npm run read-page -- <url> [--chars=20000]');
  process.exit(1);
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  });
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  const status = response?.status() ?? 0;
  const text = (await page.innerText('body').catch(() => '')).replace(/\n{3,}/g, '\n\n').trim();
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
