import fs from 'node:fs';
import { chromium } from 'playwright';

export async function launchChromium() {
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
