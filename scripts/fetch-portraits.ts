import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { stripDiacritics } from '../src/utils.ts';
import {
  type Candidate,
  type Confidence,
  type Page,
  type Person,
  type SourceType,
  cleanUrl,
  confidence,
  hasNameEvidence,
  hasWordEvidence,
  imageCandidates,
  nonPortraitUrl,
  rankedCandidates,
} from './lib/portrait-candidates.ts';
import {
  formatPortraitQueue,
  mergePortraitQueue,
  PORTRAIT_QUEUE_FILE,
  type PortraitQueueItem as QueueItem,
} from './maintenance-logs.ts';
import { findSnapshot } from './wayback.ts';

type Outcome = 'found' | 'not_found' | 'protected' | 'needs_review';
type ProvenanceEntry = {
  name: string;
  outcome: Outcome;
  pageUrl?: string;
  imageUrl?: string;
  sourceType?: SourceType;
  confidence?: Confidence;
  identitySignals: string[];
  retrievedAt: string;
  note?: string;
};
type ProvenanceLedger = { version: 1; entries: Record<string, ProvenanceEntry> };
type AuditFixture = {
  version: 1;
  knownGood: string[];
  missing: string[];
  knownBad: string[];
  blocked: string[];
  commonNames: string[];
};
const execFileAsync = promisify(execFile);
const root = resolve('.');
const dataPath = join(root, 'public/data.json');
const queuePath = join(root, PORTRAIT_QUEUE_FILE);
const provenancePath = join(root, 'maintenance/portrait-provenance.json');
const fixturePath = join(root, 'maintenance/portrait-audit-sample.json');
const portraitsDir = join(root, 'public/portraits');
const userAgent = 'VietProfs portrait maintenance (https://vietprofs.roars.dev)';
const browserUserAgent = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36 ${userAgent}`;
const args = new Set(process.argv.slice(2));
const requestedBatch = Number(process.argv.find((arg) => /^\d+$/.test(arg)) ?? '1');
const applying = args.has('--apply');
const replaceExisting = args.has('--replace');
const retry = args.has('--retry');
const nextArgument = process.argv.find((arg) => arg.startsWith('--next='));
const nextCount = nextArgument ? Number(nextArgument.slice('--next='.length)) : 0;
const refusedArgument = process.argv.find((arg) => arg.startsWith('--refused='));
const refusedCount = refusedArgument ? Number(refusedArgument.slice('--refused='.length)) : 0;
// Attempts whose image was found but refused by the size/aspect gate (before 2026-11-05 the
// minimum aspect was 0.70, which rejected ordinary 2:3 headshots). A retry rewrites the note, so
// each entry leaves this set after one more attempt.
const REFUSED_NOTE = /portrait-aspect|aspect.*minimum|failed --store checks/i;
const explicitIdsArgument = process.argv.find((arg) => arg.startsWith('--ids='));
const explicitIds = explicitIdsArgument
  ? new Set(
      explicitIdsArgument
        .slice('--ids='.length)
        .split(',')
        .filter((id) => /^vp-\d{4,}$/.test(id)),
    )
  : null;

async function curl(url: string, maxTime: number): Promise<Buffer> {
  const { stdout } = await execFileAsync(
    'curl',
    [
      '-L',
      '--fail',
      '--silent',
      '--show-error',
      '--max-time',
      String(maxTime),
      '-A',
      userAgent,
      url,
    ],
    { encoding: 'buffer', maxBuffer: 20_000_000 },
  );
  return stdout as Buffer;
}
function sourcePages(person: Person): Page[] {
  const sources: Array<[string | undefined, SourceType]> = [
    [person.profileUrl, 'official_faculty'],
    [person.websiteUrl, 'personal_homepage'],
  ];
  const seen = new Set<string>();
  return sources.flatMap(([url, sourceType]) => {
    if (!url || seen.has(url)) return [];
    seen.add(url);
    return [{ url, sourceType, stored: true }];
  });
}
// The photo a scholar uploaded to the Google Scholar profile the roster stores. Fetched once,
// anonymously, with a pause between requests; never rendered, retried, or read from Wayback. The
// profile can supply a name independently of its opaque photo URL. Without a name match,
// confidence() keeps the candidate at MEDIUM for manual review.
let lastScholarFetch = 0;
async function scholarCandidate(person: Person): Promise<Candidate | null> {
  const user = person.scholarUrl?.match(/[?&]user=([\w-]{12})/)?.[1];
  if (!user || args.has('--no-scholar')) return null;
  const wait = lastScholarFetch + 5_000 - Date.now();
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
  lastScholarFetch = Date.now();
  const pageUrl = `https://scholar.google.com/citations?user=${user}&hl=en`;
  let html: string;
  try {
    html = (await curl(pageUrl, 20)).toString('utf8');
  } catch {
    return null;
  }
  // A profile without an uploaded photo shows avatar_scholar_*.png and has no view_photo URL.
  const photo = html.match(
    /https:\/\/scholar\.googleusercontent\.com\/citations\?view_op=medium_photo&amp;user=[\w-]{12}&amp;citpid=\d+/,
  )?.[0];
  if (!photo || !photo.includes(`user=${user}`)) return null;
  const profileName = html.match(/<div id="gsc_prf_in">([^<]+)</)?.[1] ?? '';
  const identitySignals = ['stored_roster_url', 'scholar_profile'];
  if (hasNameEvidence(person.name, profileName)) identitySignals.unshift('name');
  if (hasWordEvidence(person.university, html.slice(0, 200_000), 2))
    identitySignals.push('institution');
  return {
    imageUrl: cleanUrl(photo),
    page: { url: pageUrl, sourceType: 'scholar_profile', stored: true },
    identitySignals,
    urlHasNameEvidence: false,
    score: 0,
  };
}
async function discoveryPages(person: Person): Promise<Page[]> {
  const query = new URLSearchParams({
    q: `"${person.name}" "${person.university}" faculty portrait OR photo`,
  });
  let html: string;
  try {
    html = (await curl(`https://html.duckduckgo.com/html/?${query}`, 10)).toString('utf8');
  } catch {
    return [];
  }
  const urls = [
    ...html.matchAll(/result__a" href="\/\/duckduckgo\.com\/l\/\?uddg=([^&"]+)/gi),
  ].flatMap((match) => {
    try {
      return [decodeURIComponent(match[1]).replace(/&amp;/g, '&')];
    } catch {
      return [];
    }
  });
  return [...new Set(urls)]
    .filter(
      (url) =>
        /^https?:\/\//.test(url) &&
        !/linkedin|facebook|instagram|scholar\.google|wikipedia/i.test(new URL(url).hostname),
    )
    .slice(0, 5)
    .map((url) => ({ url, sourceType: 'authoritative_academic' as const, stored: false }));
}
// Many official profile pages build the photo with JavaScript, so curl sees no <img>. When a stored
// page exposes no candidate, render it in headless Chromium (Playwright, already a dev dependency)
// and parse the rendered HTML. One browser is reused for the run; if Chromium isn't installed
// (`npx playwright install chromium`), the fallback is skipped and the run continues without it.
type RenderBrowser = {
  newPage: (options: { userAgent: string }) => Promise<{
    goto: (url: string, options: object) => Promise<unknown>;
    waitForTimeout: (ms: number) => Promise<void>;
    content: () => Promise<string>;
    close: () => Promise<void>;
  }>;
  close: () => Promise<void>;
};
let renderBrowser: RenderBrowser | null | undefined;
let renderedPages = 0;
async function startBrowser(): Promise<boolean> {
  if (args.has('--no-render')) return false;
  if (renderBrowser === undefined) {
    try {
      const { chromium } = await import('playwright');
      try {
        renderBrowser = (await chromium.launch()) as unknown as RenderBrowser;
      } catch (launchError) {
        const fallbacks = [
          process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
          '/opt/pw-browsers/chromium',
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
        ].filter((p): p is string => Boolean(p) && existsSync(p as string));
        for (const executablePath of fallbacks) {
          try {
            renderBrowser = (await chromium.launch({ executablePath })) as unknown as RenderBrowser;
            break;
          } catch {
            // try next fallback
          }
        }
        if (renderBrowser === undefined) throw launchError;
      }
    } catch (error) {
      console.error(`headless fallback unavailable: ${String(error).split('\n')[0]}`);
      renderBrowser = null;
    }
  }
  return renderBrowser !== null;
}
async function renderedHtml(url: string): Promise<string | null> {
  if (!(await startBrowser())) return null;
  const page = await (renderBrowser as RenderBrowser).newPage({ userAgent: browserUserAgent });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForTimeout(4_000);
    renderedPages += 1;
    return await page.content();
  } catch {
    return null;
  } finally {
    await page.close().catch(() => undefined);
  }
}
async function renderedImage(url: string): Promise<Buffer | null> {
  if (!(await startBrowser())) return null;
  const page = await (renderBrowser as RenderBrowser).newPage({ userAgent: browserUserAgent });
  try {
    const response = (await page.goto(url, { waitUntil: 'load', timeout: 30_000 })) as {
      ok: () => boolean;
      headers: () => Record<string, string>;
      body: () => Promise<Buffer>;
    } | null;
    return response?.ok() && /^image\//.test(response.headers()['content-type'] ?? '')
      ? await response.body()
      : null;
  } catch {
    return null;
  } finally {
    await page.close().catch(() => undefined);
  }
}
function slug(value: string): string {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100);
}
async function fetchImage(url: string): Promise<Buffer | null> {
  if (nonPortraitUrl(url)) return null;
  const usable = (bytes: Buffer | null) =>
    bytes && bytes.length >= 1000 && bytes.length <= 15_000_000 ? bytes : null;
  try {
    const bytes = usable(await curl(url, 20));
    if (bytes) return bytes;
  } catch {
    /* CDNs that block curl often serve a browser */
  }
  const rendered = usable(await renderedImage(url));
  if (rendered) return rendered;
  // Last resort: the archived copy of the same image URL, so the stored bytes still match
  // `portraitSource`. Only reached for a reviewed candidate or after the live host failed.
  if (args.has('--no-wayback')) return null;
  const snapshot = await findSnapshot(url);
  if (!snapshot) return null;
  try {
    return usable(await curl(snapshot.rawUrl, 30));
  } catch {
    return null;
  }
}
async function archivedPageHtml(url: string): Promise<{ html: string; date: string } | null> {
  if (args.has('--no-wayback')) return null;
  const snapshot = await findSnapshot(url);
  if (!snapshot) return null;
  try {
    return { html: (await curl(snapshot.rawUrl, 30)).toString('utf8'), date: snapshot.date };
  } catch {
    return null;
  }
}
async function archiveImage(bytes: Buffer, output: string): Promise<void> {
  const input = `${output}.source${extname(output) || '.bin'}`;
  await writeFile(input, bytes);
  const args = [input, '-auto-orient', '-strip', '-resize', '1200x1200>', '-quality', '86', output];
  // ImageMagick 6 (cloud sandbox) has `convert` but no `magick`.
  try {
    await execFileAsync('magick', args).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return execFileAsync('convert', args);
    });
  } finally {
    await unlink(input).catch(() => undefined);
  }
}
// Exactly one dominant face (scripts/portrait_faces.py). Aspect and skin-tone checks cannot tell a
// headshot from a lab group photo, a building, or a logo; this can. Needs opencv-python-headless.
const faceCheckPython = process.env.PORTRAIT_PYTHON ?? 'python3';
async function faceCheckAvailable(): Promise<boolean> {
  try {
    await execFileAsync(faceCheckPython, ['-c', 'import cv2, numpy, PIL']);
    return true;
  } catch {
    return false;
  }
}
async function faceVerdict(
  file: string,
): Promise<{ verdict: string; faces: number; error?: string }> {
  try {
    const { stdout } = await execFileAsync(faceCheckPython, [
      join(root, 'scripts/portrait_faces.py'),
      file,
    ]);
    return JSON.parse(stdout.trim().split('\n')[0]);
  } catch (error) {
    return { verdict: 'error', faces: 0, error: String(error).slice(0, 120) };
  }
}
async function isPortraitLike(output: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync('identify', ['-format', '%w %h', output]);
    const [width, height] = stdout.trim().split(/\s+/).map(Number);
    return width >= 120 && height >= 120 && width / height >= 0.6 && width / height <= 1.55;
  } catch {
    return false;
  }
}
async function loadLedger(): Promise<ProvenanceLedger> {
  try {
    return JSON.parse(await readFile(provenancePath, 'utf8')) as ProvenanceLedger;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return { version: 1, entries: {} };
  }
}
async function loadQueue(people: Person[]): Promise<QueueItem[]> {
  try {
    return JSON.parse(await readFile(queuePath, 'utf8')) as QueueItem[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return people
      .filter((person) => !person.portrait)
      .map((person, index) => ({
        id: person.id,
        batch: Math.floor(index / 20) + 1,
        status: 'pending',
      }));
  }
}
// Keep the queue aligned with the roster: entries that gained a portrait are marked fetched (and
// leave the file on write), entries no longer in the roster are dropped, and anyone else missing a
// portrait is enqueued: as unresolved when the ledger shows an earlier attempt (e.g. a portrait a
// reviewer rejected and marked not_found), so --next doesn't fetch the same image again.
function syncQueue(queue: QueueItem[], people: Person[], ledger: ProvenanceLedger): QueueItem[] {
  const byId = new Map(people.map((person) => [person.id, person]));
  const synced = queue.filter((item) => byId.has(item.id)).map((item) => ({ ...item }));
  for (const item of synced) {
    const person = byId.get(item.id) as Person;
    if (person.portrait && item.status !== 'fetched') {
      item.status = 'fetched';
    } else if (!person.portrait && item.status === 'fetched') {
      item.status = 'pending';
      item.note = 'portrait no longer in roster';
    }
  }
  const queued = new Set(synced.map((item) => item.id));
  const added = people
    .filter((person) => !person.portrait && !queued.has(person.id))
    .sort((a, b) => b.id.localeCompare(a.id));
  // One missing batch used to turn the next batch into NaN, written as null.
  // Preserve valid assignments and recover older rows before adding new ones.
  const valid = (item: QueueItem) => Number.isSafeInteger(item.batch) && item.batch > 0;
  const firstFree = Math.max(0, ...synced.filter(valid).map((item) => item.batch)) + 1;
  const unassigned = synced.filter((item) => !valid(item));
  unassigned.sort((a, b) => a.id.localeCompare(b.id));
  unassigned.forEach((item, index) => {
    item.batch = firstFree + Math.floor(index / 10);
  });
  const nextBatch = firstFree + Math.ceil(unassigned.length / 10);
  added.forEach((person, index) =>
    synced.push({
      id: person.id,
      batch: nextBatch + Math.floor(index / 10),
      status: ledger.entries[person.id] ? 'unresolved' : 'pending',
    }),
  );
  return synced;
}
// --next=N: never-attempted entries first, newest roster id first (fresh profile URLs, just
// verified). Only when none remain, and with --retry, unresolved entries least recently attempted.
function nextIds(queue: QueueItem[], ledger: ProvenanceLedger, count: number): Set<string> {
  const pending = queue
    .filter((item) => item.status === 'pending')
    .sort((a, b) => b.id.localeCompare(a.id));
  if (pending.length || !retry) return new Set(pending.slice(0, count).map((item) => item.id));
  const attempted = (item: QueueItem) => ledger.entries[item.id]?.retrievedAt ?? '';
  const unresolved = queue
    .filter((item) => item.status === 'unresolved')
    .sort((a, b) => attempted(a).localeCompare(attempted(b)) || b.id.localeCompare(a.id));
  return new Set(unresolved.slice(0, count).map((item) => item.id));
}
async function auditIds(): Promise<Set<string>> {
  const fixture = JSON.parse(await readFile(fixturePath, 'utf8')) as AuditFixture;
  return new Set([
    ...fixture.knownGood,
    ...fixture.missing,
    ...fixture.knownBad,
    ...fixture.blocked,
    ...fixture.commonNames,
  ]);
}

const people = JSON.parse(await readFile(dataPath, 'utf8')) as Person[];
async function writeRosters() {
  await writeFile(dataPath, `${JSON.stringify(people, null, 2)}\n`);
}
const ledger = await loadLedger();
const originalQueue = await loadQueue(people);
const queue = syncQueue(originalQueue, people, ledger);
async function writeQueue(selected?: ReadonlySet<string>) {
  const rows = selected ? mergePortraitQueue(originalQueue, queue, selected) : queue;
  await writeFile(queuePath, formatPortraitQueue(rows));
}
if (args.has('--status')) {
  if (args.has('--sync')) await writeQueue();
  const newestPending = queue
    .filter((item) => item.status === 'pending')
    .map((item) => item.id)
    .sort()
    .reverse()
    .slice(0, 10);
  console.log(
    JSON.stringify(
      {
        queue: queue.reduce<Record<string, number>>((counts, item) => {
          counts[item.status] = (counts[item.status] ?? 0) + 1;
          return counts;
        }, {}),
        provenance: Object.keys(ledger.entries).length,
        newestPending,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}
// --store=vp-0001,vp-0002: store each entry's ledger candidate (a `needs_review` imageUrl) after a
// person has looked at it next to the page. The size, aspect, and face checks still apply.
const storeArgument = process.argv.find((arg) => arg.startsWith('--store='));
if (storeArgument) {
  if (!(await faceCheckAvailable()))
    throw new Error(
      `face check unavailable: run 'python3 -m pip install opencv-python-headless numpy && python3 -m pip install --force-reinstall --ignore-installed pillow' (or set PORTRAIT_PYTHON)`,
    );
  const results: Array<Record<string, unknown>> = [];
  const stored = new Set<string>();
  for (const id of storeArgument
    .slice('--store='.length)
    .split(',')
    .filter((value) => /^vp-\d{4,}$/.test(value))) {
    const person = people.find((candidate) => candidate.id === id);
    const entry = ledger.entries[id];
    if (!person || !entry?.imageUrl) {
      results.push({ id, result: 'skipped: no ledger candidate' });
      continue;
    }
    if (
      person.portrait ||
      person.directFields?.includes('portrait') ||
      person.directFields?.includes('portraitSource')
    ) {
      results.push({ id, result: 'skipped: has or protects a portrait' });
      continue;
    }
    if (nonPortraitUrl(entry.imageUrl)) {
      results.push({ id, result: 'skipped: not a portrait URL' });
      continue;
    }
    const bytes = await fetchImage(entry.imageUrl);
    if (!bytes) {
      results.push({ id, result: 'failed: image could not be downloaded' });
      continue;
    }
    const portrait = join('portraits', `${person.id}-${slug(person.name)}.webp`);
    const output = join(root, 'public', portrait);
    const temporary = `${output}.candidate.webp`;
    try {
      await archiveImage(bytes, temporary);
    } catch {
      results.push({ id, result: 'failed: could not convert' });
      continue;
    }
    if (!(await isPortraitLike(temporary))) {
      await unlink(temporary).catch(() => undefined);
      results.push({ id, result: 'failed: 120x120 or portrait-aspect validation' });
      continue;
    }
    const face = await faceVerdict(temporary);
    if (face.verdict !== 'ok') {
      await unlink(temporary).catch(() => undefined);
      results.push({ id, result: `failed: face check ${face.verdict} (${face.faces} faces)` });
      continue;
    }
    await rename(temporary, output);
    person.portrait = portrait;
    person.portraitSource = entry.imageUrl;
    ledger.entries[id] = {
      ...entry,
      outcome: 'found',
      retrievedAt: new Date().toISOString(),
      note: 'Candidate stored after visual review',
    };
    const item = queue.find((queued) => queued.id === id);
    if (item) item.status = 'fetched';
    stored.add(id);
    results.push({ id, result: 'stored', portrait });
  }
  await renderBrowser?.close().catch(() => undefined);
  if (stored.size) {
    await writeFile(provenancePath, `${JSON.stringify(ledger, null, 2)}\n`);
    await writeRosters();
    await writeQueue(stored);
  }
  console.log(JSON.stringify({ mode: 'store', results }, null, 2));
  process.exit(0);
}
// --review: list `needs_review` candidates for entries still missing a portrait, oldest first.
if (args.has('--review')) {
  const missing = new Set(people.filter((person) => !person.portrait).map((person) => person.id));
  const pending = Object.entries(ledger.entries)
    .filter(
      ([id, entry]) =>
        missing.has(id) &&
        entry.outcome === 'needs_review' &&
        entry.imageUrl &&
        !nonPortraitUrl(entry.imageUrl),
    )
    .sort(([, a], [, b]) => a.retrievedAt.localeCompare(b.retrievedAt));
  console.log(
    JSON.stringify(
      pending.map(([id, entry]) => ({
        id,
        name: entry.name,
        pageUrl: entry.pageUrl,
        imageUrl: entry.imageUrl,
      })),
      null,
      2,
    ),
  );
  process.exit(0);
}
const audit = args.has('--sample');
if (explicitIds) {
  for (const person of people.filter((candidate) => explicitIds.has(candidate.id))) {
    if (!queue.some((item) => item.id === person.id))
      queue.push({ id: person.id, batch: requestedBatch, status: 'pending' });
  }
}
const refusedIds =
  refusedCount > 0
    ? new Set(
        people
          .filter(
            (person) =>
              !person.portrait && REFUSED_NOTE.test(String(ledger.entries[person.id]?.note ?? '')),
          )
          .slice(0, refusedCount)
          .map((person) => person.id),
      )
    : null;
if (refusedIds) {
  for (const id of refusedIds) {
    if (!queue.some((item) => item.id === id))
      queue.push({ id, batch: requestedBatch, status: 'pending' });
  }
}
const selectedIds = audit
  ? await auditIds()
  : (explicitIds ??
    refusedIds ??
    (nextCount > 0 ? nextIds(queue, ledger, nextCount) : null) ??
    new Set(
      queue
        .filter(
          (item) =>
            item.batch === requestedBatch &&
            (item.status === 'pending' || (retry && item.status === 'unresolved')),
        )
        .map((item) => item.id),
    ));
const selected = people.filter(
  (person) => selectedIds.has(person.id) && (!person.portrait || replaceExisting || audit),
);
await mkdir(portraitsDir, { recursive: true });
if (applying && !(await faceCheckAvailable()))
  throw new Error(
    `face check unavailable: run 'python3 -m pip install opencv-python-headless numpy && python3 -m pip install --force-reinstall --ignore-installed pillow' (or set PORTRAIT_PYTHON to a Python that has them); refusing to store portraits unchecked`,
  );
const report: Array<Record<string, unknown>> = [];
try {
  for (const person of selected) {
    const protectedPortrait =
      person.directFields?.includes('portrait') || person.directFields?.includes('portraitSource');
    const now = new Date().toISOString();
    if (protectedPortrait) {
      ledger.entries[person.id] = {
        name: person.name,
        outcome: 'protected',
        identitySignals: [],
        retrievedAt: now,
        note: 'portrait or portraitSource is protected by directFields',
      };
      report.push({ id: person.id, name: person.name, result: 'protected' });
      continue;
    }
    const candidates: Candidate[] = [];
    for (const page of sourcePages(person)) {
      let found: Candidate[] = [];
      try {
        found = imageCandidates((await curl(page.url, 20)).toString('utf8'), page, person);
      } catch {
        /* blocked or a challenge page: try rendering */
      }
      if (found.length === 0) {
        const html = await renderedHtml(page.url);
        if (html) found = imageCandidates(html, page, person);
      }
      if (found.length === 0) {
        // Down, under maintenance, or refusing us: read the Wayback copy, never get around a block.
        const archived = await archivedPageHtml(page.url);
        if (archived)
          found = imageCandidates(archived.html, { ...page, archivedAt: archived.date }, person);
      }
      candidates.push(...found);
    }
    if (candidates.length === 0) {
      const scholar = await scholarCandidate(person);
      if (scholar) candidates.push(scholar);
    }
    // Search is a fallback discovery route, never an image source on its own. Avoid it when a
    // stored page already exposed an identity-resolved candidate.
    if (candidates.length === 0)
      for (const page of await discoveryPages(person))
        try {
          candidates.push(
            ...imageCandidates((await curl(page.url, 20)).toString('utf8'), page, person),
          );
        } catch {
          /* use another discovery route */
        }
    const candidate = rankedCandidates(candidates)[0];
    if (!candidate) {
      ledger.entries[person.id] = {
        name: person.name,
        outcome: 'not_found',
        identitySignals: [],
        retrievedAt: now,
        note: 'no identity-verified candidate exposed by inspected pages',
      };
      const item = queue.find((queued) => queued.id === person.id);
      if (item) item.status = 'unresolved';
      report.push({ id: person.id, name: person.name, result: 'not_found' });
      continue;
    }
    const level = confidence(candidate);
    const entry: ProvenanceEntry = {
      name: person.name,
      outcome: level === 'HIGH' ? 'found' : 'needs_review',
      pageUrl: candidate.page.url,
      imageUrl: candidate.imageUrl,
      sourceType: candidate.page.sourceType,
      confidence: level,
      identitySignals: candidate.identitySignals,
      retrievedAt: now,
    };
    if (!applying || level !== 'HIGH' || (person.portrait && !replaceExisting)) {
      ledger.entries[person.id] = {
        ...entry,
        outcome: level === 'HIGH' ? 'needs_review' : entry.outcome,
        note:
          (applying
            ? 'candidate requires visual review before acceptance'
            : 'dry run; rerun with --apply after review') +
          (candidate.page.archivedAt
            ? `; found on the ${candidate.page.archivedAt} Wayback copy of the page, so check the live page or a newer source for a current photo`
            : ''),
      };
      if (applying) {
        const item = queue.find((queued) => queued.id === person.id);
        if (item) item.status = 'unresolved';
      }
      report.push({
        id: person.id,
        name: person.name,
        result: ledger.entries[person.id].outcome,
        source: candidate.page.sourceType,
        confidence: level,
      });
      continue;
    }
    const bytes = await fetchImage(candidate.imageUrl);
    // Every not_found outcome marks the queue item attempted, so --next moves on to other entries.
    const markUnresolved = () => {
      const queued = queue.find((item) => item.id === person.id);
      if (queued) queued.status = 'unresolved';
    };
    if (!bytes) {
      ledger.entries[person.id] = {
        ...entry,
        outcome: 'not_found',
        note: 'candidate image could not be downloaded',
      };
      markUnresolved();
      report.push({
        id: person.id,
        name: person.name,
        result: 'not_found',
        source: candidate.page.sourceType,
        confidence: level,
      });
      continue;
    }
    const portrait = join('portraits', `${person.id}-${slug(person.name)}.webp`);
    const output = join(root, 'public', portrait);
    const temporary = `${output}.candidate.webp`;
    try {
      await archiveImage(bytes, temporary);
    } catch {
      ledger.entries[person.id] = {
        ...entry,
        outcome: 'not_found',
        note: 'candidate could not be converted to a local image',
      };
      markUnresolved();
      report.push({
        id: person.id,
        name: person.name,
        result: 'not_found',
        source: candidate.page.sourceType,
        confidence: level,
      });
      continue;
    }
    if (!(await isPortraitLike(temporary))) {
      await unlink(temporary).catch(() => undefined);
      ledger.entries[person.id] = {
        ...entry,
        outcome: 'not_found',
        note: 'candidate failed 120x120 or portrait-aspect validation',
      };
      markUnresolved();
      report.push({
        id: person.id,
        name: person.name,
        result: 'not_found',
        source: candidate.page.sourceType,
        confidence: level,
      });
      continue;
    }
    const face = await faceVerdict(temporary);
    if (face.verdict !== 'ok') {
      await unlink(temporary).catch(() => undefined);
      ledger.entries[person.id] = {
        ...entry,
        outcome: 'not_found',
        note: `candidate failed face check: ${face.verdict} (${face.faces} faces)${face.error ? ` ${face.error}` : ''}`,
      };
      markUnresolved();
      report.push({
        id: person.id,
        name: person.name,
        result: 'not_found',
        source: candidate.page.sourceType,
        confidence: level,
        faceCheck: face.verdict,
      });
      continue;
    }
    await rename(temporary, output);
    person.portrait = portrait;
    person.portraitSource = candidate.imageUrl;
    ledger.entries[person.id] = entry;
    const item = queue.find((queued) => queued.id === person.id);
    if (item) item.status = 'fetched';
    report.push({
      id: person.id,
      name: person.name,
      result: 'correct portrait found',
      source: candidate.page.sourceType,
      confidence: level,
    });
  }
} finally {
  await renderBrowser?.close().catch(() => undefined);
}
if (renderedPages) console.error(`rendered ${renderedPages} page(s) in headless Chromium`);
await writeFile(provenancePath, `${JSON.stringify(ledger, null, 2)}\n`);
if (applying) {
  await writeRosters();
  await writeQueue(explicitIds || refusedIds ? new Set(selected.map(({ id }) => id)) : undefined);
}
console.log(
  JSON.stringify(
    {
      mode: audit
        ? 'sample'
        : explicitIds
          ? `explicit-${explicitIds.size}`
          : nextCount > 0
            ? `next-${nextCount}`
            : `batch-${requestedBatch}`,
      applying,
      results: report,
    },
    null,
    2,
  ),
);
