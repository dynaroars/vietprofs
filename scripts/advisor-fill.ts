// Fill `phdAdvisors` (every doctoral advisor, on the roster or not) for entries that lack it.
//
//   node scripts/advisor-fill.ts --next=40            # print the next queue slice as JSON
//   node scripts/advisor-fill.ts --apply=results.json [--dry]
//
// The queue is entries with a PhD institution and no phdAdvisors, CS and STEM first (they usually
// have a website or CV), skipping ids checked recently in maintenance/advisor-fill.json.
// --apply takes the researcher's findings, [{id, name, found, advisors, source, quote, note}],
// re-fetches each source, and writes an advisor only when the quote has an advisor cue word,
// most of the quote is on the live page, and every advisor's surname is on it. Everything else
// is recorded as held or not-found so later runs don't repeat it too soon.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { type RosterEntry, fieldOf } from '../src/data.ts';
import { stripDiacritics } from '../src/utils.ts';
import { stripHtml } from './lib/utils.ts';

const LOG = 'maintenance/advisor-fill.json';
const RETRY_DAYS = { held: 60, 'not-found': 365, applied: Number.POSITIVE_INFINITY };
const FIELD_ORDER = [
  'Computer & Information Sciences',
  'Statistics & Data Science',
  'Mathematics',
  'Engineering',
  'Physics & Astronomy',
  'Chemistry',
  'Earth & Environmental Sciences',
  'Biological & Biomedical Sciences',
  'Agricultural & Natural Resource Sciences',
  'Business & Economics',
  'Health Sciences',
  'Social & Behavioral Sciences',
  'Education',
  'Law & Public Affairs',
  'Humanities',
  'Arts & Design',
  'Others',
];
const CUE =
  /advis|studied under|d\.? under|under (professor|prof|dr)|supervis|mentor|directed by|director|under the (guidance|direction)|promotor|betreu|directeur|direction de|encadr|chair/i;

type Outcome = 'applied' | 'held' | 'not-found';
interface LogRecord {
  checkedAt: string;
  outcome: Outcome;
  advisors?: string[];
  source?: string;
  note?: string;
}
interface Result {
  id: string;
  name?: string;
  found?: boolean;
  advisors?: string[];
  source?: string;
  quote?: string;
  note?: string;
}

const { values: cli } = parseArgs({
  options: {
    next: { type: 'string' },
    apply: { type: 'string' },
    dry: { type: 'boolean', default: false },
  },
});
const arg = (name: 'next' | 'apply') => cli[name];
const roster: RosterEntry[] = JSON.parse(await readFile('public/data.json', 'utf8'));
const log: { people: Record<string, LogRecord> } = JSON.parse(
  await readFile(LOG, 'utf8').catch(() => '{"people":{}}'),
);
const today = new Date().toISOString().slice(0, 10);

const norm = (s: string) =>
  stripDiacritics(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function due(id: string): boolean {
  const rec = log.people[id];
  if (!rec) return true;
  const age = (Date.now() - Date.parse(rec.checkedAt)) / 86_400_000;
  return age >= RETRY_DAYS[rec.outcome];
}

async function pageText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0' },
    redirect: 'follow',
    signal: AbortSignal.timeout(40_000),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.subarray(0, 4).toString() === '%PDF') {
    return execFileSync('pdftotext', ['-', '-'], { input: buf, maxBuffer: 64 << 20 }).toString();
  }
  return stripHtml(buf.toString('utf8'));
}

async function check(r: Result): Promise<string | null> {
  if (!CUE.test(r.quote ?? '')) return 'quote has no advisor cue';
  if (!r.source) return 'no source';
  let page: string;
  try {
    page = norm(await pageText(r.source));
  } catch (e) {
    return `source not readable (${(e as Error).message})`;
  }
  const words = norm(r.quote ?? '')
    .split(' ')
    .filter((w) => w.length > 3)
    .slice(0, 12);
  const hit = words.filter((w) => page.includes(w)).length;
  if (words.length && hit < 0.7 * words.length) return `quote not on page (${hit}/${words.length})`;
  const missing = (r.advisors ?? []).filter((a) => !page.includes(norm(a).split(' ').at(-1) ?? ''));
  if (missing.length) return `advisor not on page: ${missing.join(', ')}`;
  return null;
}

const next = arg('next');
const applyPath = arg('apply');
if (next) {
  const rank = (e: RosterEntry) => {
    const i = FIELD_ORDER.indexOf(fieldOf(e.department, e.university, e.researchAreas));
    return (i < 0 ? FIELD_ORDER.length : i) * 2 + (e.websiteUrl ? 0 : 1);
  };
  const queue = roster
    .filter((e) => e.phdInstitution && !e.phdAdvisors?.length && due(e.id))
    .sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))
    .slice(0, Number(next))
    .map((e) => ({
      id: e.id,
      name: e.name,
      university: e.university,
      field: fieldOf(e.department, e.university, e.researchAreas),
      phdInstitution: e.phdInstitution,
      phdYear: e.phdYear,
      websiteUrl: e.websiteUrl,
      profileUrl: e.profileUrl,
      lastCheck: log.people[e.id],
    }));
  console.log(JSON.stringify(queue, null, 1));
} else if (applyPath) {
  const dry = cli.dry;
  const results: Result[] = JSON.parse(await readFile(applyPath, 'utf8'));
  const byId = new Map(roster.map((e) => [e.id, e]));
  const counts = { applied: 0, held: 0, 'not-found': 0 };
  for (const r of results) {
    const entry = byId.get(r.id);
    if (!entry) {
      console.log(`? ${r.id} unknown id, skipped`);
      continue;
    }
    if (entry.phdAdvisors?.length) {
      console.log(`= ${r.id} ${entry.name} already has ${entry.phdAdvisors.join(', ')}`);
      continue;
    }
    const advisors = (r.advisors ?? []).map((a) => a.trim()).filter(Boolean);
    let rec: LogRecord;
    if (!r.found || !advisors.length) {
      rec = { checkedAt: today, outcome: 'not-found', note: r.note };
    } else {
      const why = await check({ ...r, advisors });
      rec = why
        ? { checkedAt: today, outcome: 'held', advisors, source: r.source, note: why }
        : { checkedAt: today, outcome: 'applied', advisors, source: r.source };
      if (!why) entry.phdAdvisors = advisors;
    }
    counts[rec.outcome]++;
    const mark = { applied: '+', held: '?', 'not-found': '-' }[rec.outcome];
    console.log(
      `${mark} ${r.id} ${entry.name} ${advisors.join('; ')} ${rec.note ?? r.source ?? ''}`,
    );
    log.people[r.id] = rec;
  }
  console.log(`applied ${counts.applied}, held ${counts.held}, not found ${counts['not-found']}`);
  if (!dry) {
    await writeFile('public/data.json', `${JSON.stringify(roster, null, 2)}\n`);
    const sorted = Object.fromEntries(
      Object.entries(log.people).sort(([a], [b]) => a.localeCompare(b)),
    );
    await writeFile(LOG, `${JSON.stringify({ people: sorted }, null, 2)}\n`);
  }
} else {
  console.error('usage: advisor-fill.ts --next=N | --apply=results.json [--dry]');
  process.exit(1);
}
