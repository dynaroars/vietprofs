#!/usr/bin/env node

/**
 * Checks URLs and portraits in the roster for reachability, redirects, soft 404s, and content validity.
 *
 * Usage:
 *   npm run check-links                         # Check all URLs across the roster
 *   npm run check-links -- --limit 50           # Check first 50 URLs
 *   npm run check-links -- --field profileUrl   # Check only profile URLs
 *   npm run check-links -- --field portraitSource # Check only portrait sources
 *   npm run check-links -- --portraits          # Check portrait source URLs & local portrait files
 *   npm run check-links -- --verify-content     # Inspect HTML for soft 404s and profile names
 *   npm run check-links -- --verify-profiles --report findings.json # Inspect profile HTML only
 *   npm run check-links -- --field profileUrl --render-profiles # Open empty profiles in Chromium
 *   npm run check-links -- --id vp-0020         # Check all URLs for a specific person
 *   npm run check-links -- --no-wayback         # Skip archived-copy lookups for failed URLs
 *
 * Up to 500 eligible failed URLs are looked up in the Wayback Machine by default. The
 * report says whether an archived copy exists and when it was taken. An archived copy helps find
 * where a person moved or what a dead page showed; it never confirms a current appointment.
 */

import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import type { RosterEntry } from '../src/data.ts';
import { inspectHtml, redirectWarning } from './lib/link-content.ts';
import { needsBrowser, renderProfile } from './lib/render-profile.ts';
import { runPool } from './lib/utils.ts';
import { findSnapshot, waybackEligible, type Snapshot } from './wayback.ts';

interface UrlEntry {
  id: string;
  name: string;
  field: string;
  url: string;
}

interface CheckResult extends UrlEntry {
  status: number | 'ERROR';
  ok: boolean;
  redirectUrl?: string;
  warning?: string;
  errorDetail?: string;
  /** The site blocked, rate-limited, or timed out on the checker, so the link's state is unknown. */
  unverifiable?: string;
  /** Most recent Wayback Machine copy of a URL that failed. */
  archived?: Snapshot;
}

// Only these are broken-link candidates. Other failures (403 bot walls, 429
// rate limits, 5xx, timeouts) leave the state of the page unknown.
const DEAD_STATUSES = new Set([404, 410]);
const DEAD_ERROR_CODES = new Set(['ENOTFOUND', 'EAI_NONAME']);

const roster = JSON.parse(await readFile('public/data.json', 'utf8')) as RosterEntry[];

const { values: cli } = parseArgs({
  options: {
    help: { type: 'boolean', short: 'h', default: false },
    limit: { type: 'string' },
    id: { type: 'string' },
    field: { type: 'string' },
    concurrency: { type: 'string' },
    timeout: { type: 'string' },
    'render-profiles': { type: 'boolean', default: false },
    'verify-profiles': { type: 'boolean', default: false },
    report: { type: 'string' },
    'verify-content': { type: 'boolean', default: false },
    'verify-identity': { type: 'boolean', default: false },
    portraits: { type: 'boolean', default: false },
    'no-wayback': { type: 'boolean', default: false },
    'wayback-limit': { type: 'string' },
  },
});

if (cli.help) {
  console.log(`
VietProfs Link & Portrait Integrity Checker

Options:
  --limit <N>           Limit checks to first N URLs (e.g. --limit 50)
  --id <id>             Filter by person ID or name substring (e.g. --id vp-0020)
  --field <field>       Filter by field (e.g. profileUrl, websiteUrl, portraitSource)
  --portraits           Audit portrait images (HTTP image MIME type & local file integrity)
  --verify-content      Inspect HTML for soft 404s and profile name mentions
  --verify-profiles     Inspect profile HTML and recheck broken profiles once
  --render-profiles     Verify profiles and open empty HTTP 200 profiles in Chromium
  --report <file>       Save broken, warning and unverifiable results as JSON
  --concurrency <N>     Number of parallel requests (default: 16)
  --timeout <ms>        Request timeout in milliseconds (default: 12000)
  --no-wayback          Don't look up archived copies of broken or uncheckable URLs
  --wayback-limit <N>   Look up at most N failed URLs in the Wayback Machine (default: 500)
`);
  process.exit(0);
}

const limit = cli.limit ? parseInt(cli.limit, 10) : undefined;
const targetId = cli.id?.toLowerCase();
const targetField = cli.field;
const CONCURRENCY = cli.concurrency ? parseInt(cli.concurrency, 10) : 16;
const TIMEOUT_MS = cli.timeout ? parseInt(cli.timeout, 10) : 12000;
const verifyProfiles = cli['verify-profiles'] || cli['render-profiles'];
const verifyContent = cli['verify-content'] || cli['verify-identity'];
const checkPortraitsOnly = cli.portraits;
const useWayback = !cli['no-wayback'];
const WAYBACK_LIMIT = cli['wayback-limit'] ? parseInt(cli['wayback-limit'], 10) : 500;
// The Internet Archive rate-limits bursts; a couple of lookups at a time stays well inside it.
const WAYBACK_CONCURRENCY = 2;

// Collect URLs
let entries: UrlEntry[] = [];
for (const person of roster) {
  if (
    targetId &&
    !person.id.toLowerCase().includes(targetId) &&
    !person.name.toLowerCase().includes(targetId)
  ) {
    continue;
  }

  const fieldsToCheck = checkPortraitsOnly
    ? ['portraitSource']
    : targetField
      ? [targetField]
      : ['profileUrl', 'websiteUrl', 'scholarUrl', 'linkedinUrl', 'portraitSource'];

  for (const field of fieldsToCheck) {
    const url = (person as unknown as Record<string, unknown>)[field];
    if (typeof url === 'string' && url) {
      entries.push({
        id: person.id,
        name: person.name,
        field,
        url,
      });
    }
  }

  if (!checkPortraitsOnly && (!targetField || targetField === 'honors')) {
    for (const honor of person.honors ?? []) {
      if (honor.source) {
        entries.push({
          id: person.id,
          name: person.name,
          field: `honor "${honor.name}"`,
          url: honor.source,
        });
      }
    }
  }
}

if (limit && limit > 0) {
  entries = entries.slice(0, limit);
}

// Check local portrait files if portrait auditing requested
if (checkPortraitsOnly || !targetField) {
  for (const person of roster) {
    if (
      targetId &&
      !person.id.toLowerCase().includes(targetId) &&
      !person.name.toLowerCase().includes(targetId)
    ) {
      continue;
    }
    if (person.portrait) {
      const localPath = resolve('public', person.portrait);
      if (!existsSync(localPath)) {
        console.error(
          `🚨 [Missing File] ${person.name} (${person.id}): Local portrait not found at public/${person.portrait}`,
        );
      } else {
        const stats = statSync(localPath);
        if (stats.size < 500) {
          console.error(
            `⚠️  [Suspicious File] ${person.name} (${person.id}): Local portrait file is unusually small (${stats.size} bytes)`,
          );
        }
      }
    }
  }
}

// Node's bundled HTTP client (undici) can throw an internal assertion from a socket event when a
// server closes a connection mid-response. It escapes every promise and would abort the whole
// sweep; the affected request still hits its timeout and is reported as ERROR.
process.on('uncaughtException', (error: NodeJS.ErrnoException) => {
  if (error.code === 'ERR_ASSERTION' && String(error.stack).includes('undici')) {
    console.error(`\n⚠️  Ignored internal HTTP client assertion: ${error.message}`);
    return;
  }
  console.error(error);
  process.exit(1);
});

// Use the same project identity as the source verifiers. Some directories
// return a spurious 404 to a stale browser user-agent (e.g. UMKC Medicine).
const USER_AGENT = 'VietProfs/1.0 (https://github.com/dynaroars/vietprofs)';

async function checkOne(entry: UrlEntry): Promise<CheckResult> {
  const inspect = verifyContent || (verifyProfiles && entry.field === 'profileUrl');
  const isGetRequired = inspect || entry.field === 'portraitSource';
  const fetchWith = (method: 'HEAD' | 'GET') =>
    fetch(entry.url, {
      method,
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
    });

  let res: Response | undefined;
  try {
    if (isGetRequired) {
      res = await fetchWith('GET');
    } else {
      try {
        res = await fetchWith('HEAD');
      } catch (err) {
        if (err instanceof Error && err.name === 'TimeoutError') throw err;
      }
      if (!res || [400, 403, 405].includes(res.status) || DEAD_STATUSES.has(res.status)) {
        await res?.body?.cancel().catch(() => {});
        res = await fetchWith('GET');
      }
    }
    const finalUrl = res.url;

    let warning: string | undefined;

    if (!res.ok && !DEAD_STATUSES.has(res.status)) {
      return {
        ...entry,
        status: res.status,
        ok: false,
        unverifiable: `HTTP ${res.status}`,
      };
    }

    if (res.ok) warning = redirectWarning(entry.url, finalUrl, entry.field);

    // Portrait Source MIME Type Validation
    if (entry.field === 'portraitSource' && res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('image/') && !contentType.includes('octet-stream')) {
        warning = `portraitSource returned non-image Content-Type: "${contentType}" (may be a webpage, not direct image)`;
      }
    }

    if (inspect && res.ok) {
      const mime = res.headers.get('content-type')?.toLowerCase() ?? '';
      if (mime.includes('text/html') || mime.includes('application/xhtml+xml')) {
        const check = inspectHtml(
          await res.text(),
          entry.field === 'profileUrl' ? entry.name : undefined,
        );
        if (check.unverifiable)
          return { ...entry, status: res.status, ok: false, unverifiable: check.unverifiable };
        warning ??= check.warning;
      } else if (entry.field === 'profileUrl' && !warning) {
        return {
          ...entry,
          status: res.status,
          ok: false,
          unverifiable: 'Non-HTML profile. Verify manually.',
        };
      }
    }

    return {
      ...entry,
      status: res.status,
      ok: res.ok,
      redirectUrl: finalUrl && finalUrl !== entry.url ? finalUrl.split(/[?#]/)[0] : undefined,
      warning,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    const code = (err as { cause?: { code?: string } })?.cause?.code;
    const errorDetail = errorMsg.includes('aborted')
      ? 'Request timeout'
      : code || errorMsg || 'Request failed';
    return {
      ...entry,
      status: 'ERROR',
      ok: false,
      errorDetail,
      unverifiable: code && DEAD_ERROR_CODES.has(code) ? undefined : errorDetail,
    };
  } finally {
    if (res && !res.bodyUsed) await res.body?.cancel().catch(() => {});
  }
}

function isBroken(result: CheckResult) {
  return !result.ok && !result.unverifiable;
}

// Several people can share a staff page via different fragments. Count
// distinct requested pages, keeping person query keys and omitting fragments.
// Only host names and counts are exposed in this summary.
function groupProfileFailures(results: CheckResult[]) {
  const hosts = new Map<string, { pages: Set<string>; failures: Set<string> }>();
  for (const result of results) {
    if (result.field !== 'profileUrl' || !URL.canParse(result.url)) continue;
    const page = new URL(result.url);
    page.hash = '';
    const host = page.hostname;
    if (!host) continue;
    const group = hosts.get(host) ?? { pages: new Set<string>(), failures: new Set<string>() };
    group.pages.add(page.href);
    if (isBroken(result)) group.failures.add(page.href);
    hosts.set(host, group);
  }
  return [...hosts]
    .filter(([, group]) => group.failures.size > 1)
    .map(([host, group]) => ({ host, broken: group.failures.size, checked: group.pages.size }))
    .sort((a, b) => b.broken - a.broken || a.host.localeCompare(b.host));
}

console.log(
  `🔍 Checking ${entries.length} URLs (concurrency ${CONCURRENCY}, timeout ${TIMEOUT_MS}ms)...`,
);
const results = await runPool(entries, CONCURRENCY, checkOne, (done, total) => {
  if (done % 50 === 0 || done === total) {
    process.stdout.write(`\r  Progress: ${done}/${total} checked...`);
  }
});
console.log('\n');

// Profile inspection starts with GET. Recheck a 404, 410 or DNS failure
// once after the main pass, at low concurrency. Never retry a block, timeout,
// challenge or rate limit. Use the original input to avoid stale error fields.
const retryIndices: number[] = [];
if (verifyContent || verifyProfiles) {
  for (const [index, result] of results.entries()) {
    if (result.field === 'profileUrl' && isBroken(result)) retryIndices.push(index);
  }
}
const profileRetries = await runPool(retryIndices, Math.min(2, CONCURRENCY), async (index) => {
  const first = results[index];
  const next = await checkOne(entries[index]);
  results[index] = next;
  return {
    id: first.id,
    initial: first.errorDetail ?? first.status,
    final: next.status === 'ERROR' && isBroken(next) ? next.errorDetail : next.status,
  };
});
// A browser is optional. Never use it to retry a block, challenge or timeout.
// Run serially, with a fresh browsing context for each profile.
const renderedProfiles: { id: string; outcome: string }[] = [];
if (cli['render-profiles'] && results.some(needsBrowser)) {
  const total = results.filter(needsBrowser).length;
  console.log(`Rendering ${total} profiles that had no static text...`);
  const { launchChromium } = await import('./lib/chromium.ts');
  const browser = await launchChromium();
  try {
    for (const result of results) {
      if (!needsBrowser(result)) continue;
      const check = await renderProfile(browser, result.url, result.name, TIMEOUT_MS);
      result.unverifiable = check.unverifiable;
      result.warning = check.warning;
      result.ok = !check.unverifiable;
      const outcome = check.unverifiable ? 'unverifiable' : check.warning ? 'warning' : 'reachable';
      renderedProfiles.push({ id: result.id, outcome });
      if (renderedProfiles.length % 25 === 0)
        console.log(`  Rendered ${renderedProfiles.length}/${total}`);
    }
  } finally {
    await browser.close();
  }
}

const brokenProfileHosts = groupProfileFailures(results);
const broken = results.filter(isBroken);
const unverifiable = results.filter((r) => r.unverifiable);

const failed = [...broken, ...unverifiable].filter((r) => waybackEligible(r.url));
const toLookUp = useWayback ? failed.slice(0, Math.max(0, WAYBACK_LIMIT)) : [];
if (toLookUp.length > 0) {
  console.log(`🗄️  Looking up ${toLookUp.length} failed URLs in the Wayback Machine...`);
  await runPool(toLookUp, WAYBACK_CONCURRENCY, async (result) => {
    result.archived = (await findSnapshot(result.url)) ?? undefined;
  });
}
const archived = results.filter((r) => r.archived);
const archivedLine = (r: CheckResult) =>
  r.archived ? `\n    Archived ${r.archived.date}: ${r.archived.viewUrl}` : '';
const warnings = results.filter((r) => r.warning);
if (cli.report) {
  await writeFile(
    cli.report,
    `${JSON.stringify({ checked: results.length, broken, warnings, unverifiable, profileRetries, brokenProfileHosts, renderedProfiles }, null, 2)}\n`,
  );
}
const successful = results.filter((r) => r.ok && !r.warning);

console.log(`📊 Link & Content Verification Summary:`);
console.log(`   ✅ Reachable without warnings:   ${successful.length}`);
console.log(`   ⚠️  Warnings:  ${warnings.length}`);
console.log(`   🚨 Broken:    ${broken.length}`);
console.log(`   🔒 Could not verify (access, timeout or content): ${unverifiable.length}`);
console.log(
  `   🗄️  Archived copy found: ${archived.length}` +
    (useWayback
      ? ` of ${toLookUp.length} looked up` +
        (failed.length > toLookUp.length
          ? ` (${failed.length - toLookUp.length} skipped by --wayback-limit)`
          : '')
      : ' (lookups off)') +
    '\n',
);

if (renderedProfiles.length) {
  console.log(
    `Checked ${renderedProfiles.length} empty profile pages in Chromium. Counts above include the results.`,
  );
}
if (profileRetries.length) {
  console.log(
    `Rechecked ${profileRetries.length} profile failures. Counts above use the last response.`,
  );
}
if (brokenProfileHosts.length) {
  console.log(
    'Multiple broken profile pages on the same host. Check for a directory move or outage first.',
  );
  for (const { host, broken, checked } of brokenProfileHosts)
    console.log(`  - ${host} — ${broken} of ${checked} distinct pages checked`);
  console.log();
}

if (broken.length > 0) {
  console.log(`🚨 BROKEN LINKS (${broken.length}):`);
  for (const b of broken) {
    console.log(
      `  - [${b.id}] ${b.name} (${b.field}): Status ${b.status} ${b.errorDetail ? `(${b.errorDetail})` : ''}\n    ${b.url}${archivedLine(b)}`,
    );
  }
  console.log();
}

if (warnings.length > 0) {
  console.log(`⚠️  WARNINGS & SOFT 404s (${warnings.length}):`);
  for (const w of warnings) {
    console.log(
      `  - [${w.id}] ${w.name} (${w.field}): ${w.warning}\n    URL: ${w.url}${w.redirectUrl ? `\n    Redirected To: ${w.redirectUrl}` : ''}`,
    );
  }
  console.log();
}

if (unverifiable.length > 0) {
  const byHost = new Map<string, number>();
  for (const u of unverifiable) {
    let host = u.url;
    try {
      host = new URL(u.url).host;
    } catch {}
    byHost.set(host, (byHost.get(host) ?? 0) + 1);
  }
  const top = [...byHost.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
  console.log(
    `🔒 COULD NOT CHECK (${unverifiable.length}; not evidence of a dead link). Top hosts:`,
  );
  for (const [host, count] of top) console.log(`  - ${host}: ${count}`);
  console.log();

  const archivedUncheckable = unverifiable.filter((u) => u.archived);
  if (archivedUncheckable.length > 0) {
    console.log(
      `🗄️  COULD NOT CHECK, BUT ARCHIVED (${archivedUncheckable.length}; the snapshot shows what the page held, not that it is current):`,
    );
    for (const u of archivedUncheckable) {
      console.log(
        `  - [${u.id}] ${u.name} (${u.field}): ${u.unverifiable}\n    ${u.url}${archivedLine(u)}`,
      );
    }
    console.log();
  }
}

if (broken.length > 0) {
  process.exitCode = 1;
}
