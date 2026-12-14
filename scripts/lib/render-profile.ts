import type { Browser } from 'playwright';
import { type ContentCheck, emptyProfile, inspectHtml, redirectWarning } from './link-content.ts';

interface PageSnapshot {
  url: string;
  title: string;
  headings: string[];
  body: string;
}

// Only inspect what the visitor sees. Escape literal markup in profile text
// before using the same name, challenge and missing-page checks as static HTML.
function escapeText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function inspectRenderedPage(from: string, name: string, page: PageSnapshot): ContentCheck {
  const html = [
    `<title>${escapeText(page.title)}</title>`,
    ...page.headings.map((heading) => `<h1>${escapeText(heading)}</h1>`),
    escapeText(page.body).replace(/\r?\n/g, '<br>'),
  ].join(' ');
  const check = inspectHtml(html, name);
  if (check.unverifiable) return check;
  const redirect = redirectWarning(from, page.url, 'profileUrl');
  if (redirect) return { warning: redirect };
  if (page.url !== from && /^\/groups\/\d+\/?$/.test(new URL(page.url).pathname))
    return { warning: 'Redirected to a group page. Check the individual profile manually.' };
  return check;
}

export function needsBrowser(result: {
  field: string;
  status: number | 'ERROR';
  unverifiable?: string;
}) {
  return (
    result.field === 'profileUrl' && result.status === 200 && result.unverifiable === emptyProfile
  );
}

export async function renderProfile(
  browser: Browser,
  url: string,
  name: string,
  timeout: number,
): Promise<ContentCheck> {
  const page = await browser.newPage({ acceptDownloads: false });
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
    if (!response?.ok())
      return { unverifiable: `Browser request failed (${response?.status() ?? 'no response'})` };
    if (
      !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers()['content-type'] ?? '')
    )
      return { unverifiable: 'Browser returned non-HTML content' };
    await page
      .waitForLoadState('networkidle', { timeout: Math.min(5000, timeout) })
      .catch(() => {});
    const snapshot = await page.evaluate(() => ({
      url: location.href,
      title: document.title,
      headings: Array.from(document.querySelectorAll<HTMLElement>('h1,h2'))
        .filter((el) => el.checkVisibility({ visibilityProperty: true }))
        // biome-ignore lint/performance/useDomNodeTextContent: ignore hidden heading descendants.
        .map((el) => el.innerText),
      // biome-ignore lint/performance/useDomNodeTextContent: textContent includes hidden and script content.
      body: document.body.innerText,
    }));
    return inspectRenderedPage(url, name, snapshot);
  } catch {
    return { unverifiable: 'Browser could not read the profile' };
  } finally {
    await page.close().catch(() => {});
  }
}
