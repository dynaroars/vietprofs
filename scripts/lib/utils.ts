import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Remove markup before decoding any character references in the remaining text. */
export function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
}

/** Strip HTML tags, scripts, styles, and common entities down to plain text. */
export function stripHtml(html: string): string {
  return stripTags(html)
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Run an async worker function over `items` with bounded concurrency. */
export async function runPool<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
  onProgress?: (done: number, total: number) => void,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  let done = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const i = nextIndex++;
      results[i] = await fn(items[i], i);
      done += 1;
      onProgress?.(done, items.length);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

/** Resolve an OpenAlex API key from CLI flag, environment, or standard local config files. */
export function resolveOpenAlexApiKey(explicitKey?: string): string {
  if (explicitKey?.trim()) return explicitKey.trim();
  if (process.env.OPENALEX_API_KEY?.trim()) return process.env.OPENALEX_API_KEY.trim();
  const home = homedir();
  for (const path of [
    join(home, '.config', 'openalex', 'api_key'),
    join(home, '.config', 'cspicks', 'openalex-api.key'),
    join(home, '.openalex_api_key'),
    join(home, '.config', 'vietprofs', 'openalex_api_key'),
    'maintenance/.openalex-api-key',
  ]) {
    if (existsSync(path)) {
      const key = readFileSync(path, 'utf8').trim();
      if (key) return key;
    }
  }
  return '';
}

/** Fetch JSON from the OpenAlex API using native fetch + AbortSignal.timeout with 429 retry. */
export async function openAlexFetch<T = unknown>(
  pathAndQuery: string,
  apiKey = resolveOpenAlexApiKey(),
  timeoutMs = 15_000,
): Promise<T | null> {
  const url = new URL(pathAndQuery, 'https://api.openalex.org');
  if (apiKey) url.searchParams.set('api_key', apiKey);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'User-Agent': 'VietProfs/1.0 (https://vietprofs.org; mailto:root@roars.dev)',
          Accept: 'application/json',
        },
      });
      if (res.status === 429) {
        await res.body?.cancel().catch(() => {});
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        return null;
      }
      return (await res.json()) as T;
    } catch {
      if (attempt < 2) await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  return null;
}
