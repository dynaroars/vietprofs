// Fill `phdAdvisors` (every doctoral advisor, on the roster or not) for entries that lack it.
//
//   node scripts/advisor-fill.ts --next=40            # print the next queue slice as JSON
//   node scripts/advisor-fill.ts --apply=results.json [--dry]
//   node scripts/advisor-fill.ts --apply=complete-lists.json --complete [--dry]
//   node scripts/advisor-fill.ts --apply=better-sources.json --refresh-source [--dry]
//
// The queue is entries with a PhD institution and no phdAdvisors, CS and STEM first (they usually
// have a website or CV), skipping ids checked recently in maintenance/advisor-fill.json.
//
// --apply takes the researcher's findings, [{id, name, found, advisors, source, quote, note}],
// re-fetches each source, and writes an advisor only when the quote has an advisor cue word,
// the passage occurs on the live page and names every proposed advisor. For nearby CV blocks,
// quote can instead be an array, one complete doctoral role per name in document order, e.g.
// ["Ann Smith (PhD supervisor)", "Joe Tran (PhD co-supervisor)"]. Confirm the identity and
// doctoral role manually before submitting a finding. --complete allows a sourced superset of an
// existing list, retaining every existing advisor and their spelling.
// For a formal ANU supervisory panel, quote the complete list starting at
// "supervisory panel" and use the ANU thesis PDF or its repository text file.
// Verify each role and compare any other sources for omissions before applying.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { type RosterEntry, fieldOf } from '../src/data.ts';
import {
  advisorPageText,
  checkAdvisorPassage,
  checkANUPanel,
  checkThesesFrRecord,
  completeAdvisorList,
} from './lib/advisor-evidence.ts';
import {
  checkCornellApproval,
  checkDSpaceRecord,
  checkEPFLRecord,
  checkHarvardDissertation,
} from './lib/dspace-advisors.ts';
import {
  checkIrvineAlumniRecord,
  checkUCRecord,
  isUCItem,
  loadUCItems,
} from './lib/escholarship-advisors.ts';
import { checkFigshareRecord } from './lib/figshare-advisors.ts';
import { checkVaasaDissertation, readVaasaPage } from './lib/vaasa-advisors.ts';
import { checkMinnesotaRegister } from './lib/minnesota-register.ts';
import { checkSupervisorCV } from './lib/supervisor-cv.ts';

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
type Outcome = 'applied' | 'held' | 'not-found';
interface LogRecord {
  checkedAt: string;
  outcome: Outcome;
  advisors?: string[];
  source?: string;
  titlePage?: string;
  degreeSource?: string;
  supervisorCV?: boolean;
  note?: string;
}
interface Result {
  id: string;
  name?: string;
  found?: boolean;
  advisors?: string[];
  source?: string;
  titlePage?: string;
  degreeSource?: string;
  degreeQuote?: string;
  quote?: string | string[];
  supervisorCV?: boolean;
  note?: string;
}

const { values: cli } = parseArgs({
  options: {
    next: { type: 'string' },
    apply: { type: 'string' },
    complete: { type: 'boolean', default: false },
    'refresh-source': { type: 'boolean', default: false },
    dry: { type: 'boolean', default: false },
  },
});
const arg = (name: 'next' | 'apply') => cli[name];
const roster: RosterEntry[] = JSON.parse(await readFile('public/data.json', 'utf8'));
const log: { people: Record<string, LogRecord> } = JSON.parse(
  await readFile(LOG, 'utf8').catch(() => '{"people":{}}'),
);
const today = new Date().toISOString().slice(0, 10);

function due(id: string): boolean {
  const rec = log.people[id];
  if (!rec) return true;
  const age = (Date.now() - Date.parse(rec.checkedAt)) / 86_400_000;
  return age >= RETRY_DAYS[rec.outcome];
}

async function download(url: string) {
  const res = await fetch(url, {
    // Identify the checker to university repositories, including Figshare PDF downloads.
    headers: { 'user-agent': 'VietProfs/1.0 (https://github.com/dynaroars/vietprofs)' },
    redirect: 'follow',
    signal: AbortSignal.timeout(40_000),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  return { buf, res };
}

function documentText(buf: Buffer) {
  if (buf.subarray(0, 4).toString() === '%PDF') {
    return execFileSync('pdftotext', ['-', '-'], {
      input: buf,
      maxBuffer: 64 << 20,
    }).toString();
  }
  return advisorPageText(buf.toString('utf8'));
}

async function checkSource(
  url: string,
  quote: string | string[],
  advisors: string[],
  entry: RosterEntry,
  titlePage?: string,
) {
  const { buf, res } = await download(url);
  if ([url, res.url].some((u) => u && new URL(u).hostname === 'dash.harvard.edu')) {
    if (Array.isArray(quote) || buf.subarray(0, 4).toString() !== '%PDF')
      return 'verify the original Harvard dissertation PDF';
    const page = execFileSync('pdftotext', ['-l', '5', '-', '-'], {
      input: buf,
      timeout: 30_000,
      maxBuffer: 2 << 20,
    }).toString();
    return checkHarvardDissertation({
      url,
      responseUrl: res.url,
      graduate: entry.name,
      institution: entry.phdInstitution,
      year: entry.phdYear,
      page,
      quote,
      advisors,
    });
  }
  if ([url, res.url].some((u) => u && new URL(u).hostname === 'grads.soceco.uci.edu')) {
    return checkIrvineAlumniRecord({
      url,
      responseUrl: res.url,
      html: buf.toString('utf8'),
      graduate: entry.name,
      institution: entry.phdInstitution,
      year: entry.phdYear,
      quote,
      advisors,
    });
  }
  if ([url, res.url].some((u) => u && new URL(u).hostname === 'osuva.uwasa.fi')) {
    if (Array.isArray(quote) || buf.subarray(0, 4).toString() !== '%PDF')
      return 'expected a Vaasa dissertation PDF and the complete supervisor table';
    return checkVaasaDissertation({
      url,
      responseUrl: res.url,
      graduate: entry.name,
      institution: entry.phdInstitution,
      year: entry.phdYear,
      quote,
      advisors,
      readPage: (page) => readVaasaPage(buf, page),
    });
  }
  if (
    [url, res.url].some((u) => u && new URL(u).hostname === 'infoscience.epfl.ch') &&
    buf.subarray(0, 4).toString() !== '%PDF'
  ) {
    if (Array.isArray(quote)) return 'expected all ordered EPFL advisor fields';
    return checkEPFLRecord({
      url,
      responseUrl: res.url,
      html: buf.toString('utf8'),
      graduate: entry.name,
      institution: entry.phdInstitution,
      year: entry.phdYear,
      quote,
      advisors,
    });
  }
  // A search page or redirected item can display an unrelated advisor.
  if (
    [url, res.url].some((u) => u && new URL(u).hostname === 'escholarship.org') &&
    buf.subarray(0, 4).toString() !== '%PDF'
  )
    return 'use a canonical eScholarship item permalink';
  if ([url, res.url].some((u) => u && new URL(u).hostname === 'apps.grad.umn.edu')) {
    if (Array.isArray(quote)) return 'a doctoral register requires a complete row';
    return checkMinnesotaRegister({
      url,
      responseUrl: res.url,
      html: buf.toString('utf8'),
      graduate: entry.name,
      institution: entry.phdInstitution,
      year: entry.phdYear,
      quote,
      advisors,
    });
  }
  if (/^https:\/\/(?:www\.)?theses\.fr\/.*\.rdf/i.test(url)) {
    if (Array.isArray(quote)) return 'a thesis record requires the complete catalog passage';
    return checkThesesFrRecord({
      url,
      responseUrl: res.url,
      xml: buf.toString('utf8'),
      graduate: entry.name,
      year: entry.phdYear,
      quote,
      advisors,
    });
  }
  // Never treat search results or an unrelated part of a metadata export as prose.
  if ([url, res.url].some((u) => u && new URL(u).hostname === 'api.figshare.com')) {
    if (Array.isArray(quote)) return 'a thesis record requires the complete catalog passage';
    return checkFigshareRecord({
      url,
      responseUrl: res.url,
      json: JSON.parse(buf.toString('utf8')),
      graduate: entry.name,
      institution: entry.phdInstitution,
      year: entry.phdYear,
      quote,
      advisors,
    });
  }
  const isCatalog = (u: string) =>
    /^\/server\/api\/(?:core\/items|discover)\//.test(new URL(u).pathname);
  if (
    isCatalog(url) ||
    (res.url && isCatalog(res.url)) ||
    /json/i.test(res.headers.get('content-type') ?? '')
  ) {
    if (Array.isArray(quote)) return 'a thesis record requires the complete catalog passage';
    let cover: string | undefined;
    if (titlePage !== undefined) {
      if (
        !url.startsWith('https://conservancy.umn.edu/server/api/core/items/') ||
        !/^https:\/\/conservancy\.umn\.edu\/server\/api\/core\/bitstreams\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\/content$/.test(
          titlePage,
        )
      )
        return 'expected a Minnesota repository PDF';
      const pdf = await fetch(titlePage, {
        redirect: 'error',
        signal: AbortSignal.timeout(40_000),
      });
      if (!pdf.ok) {
        await pdf.body?.cancel();
        return 'Minnesota title page unavailable';
      }
      const input = Buffer.from(await pdf.arrayBuffer());
      if (input.subarray(0, 4).toString() !== '%PDF') return 'expected a PDF title page';
      cover = execFileSync('pdftotext', ['-f', '1', '-l', '1', '-', '-'], { input }).toString();
    }
    return checkDSpaceRecord({
      url,
      responseUrl: res.url,
      json: JSON.parse(buf.toString('utf8')),
      graduate: entry.name,
      institution: entry.phdInstitution,
      cover,
      quote,
      advisors,
    });
  }
  if (
    entry.phdInstitution === 'Cornell University' &&
    typeof quote === 'string' &&
    /\(Chairperson\)/i.test(quote)
  ) {
    if (buf.subarray(0, 4).toString() !== '%PDF') return 'expected a Cornell dissertation PDF';
    return checkCornellApproval({
      url,
      responseUrl: res.url,
      page: documentText(buf),
      quote,
      advisors,
      graduate: entry.name,
      institution: entry.phdInstitution,
    });
  }
  if (typeof quote === 'string' && /\bsupervisory\s+panel\b/i.test(quote)) {
    return checkANUPanel({
      url,
      responseUrl: res.url,
      page: documentText(buf),
      quote,
      advisors,
      graduate: entry.name,
      institution: entry.phdInstitution,
    });
  }
  return checkAdvisorPassage(documentText(buf), quote, advisors, entry.phdInstitution, entry.name);
}

async function check(
  r: Result,
  entry: RosterEntry,
  uc: Map<string, unknown>,
): Promise<string | null> {
  if (!r.quote || (typeof r.quote === 'string' && !r.quote.trim())) return 'no quote';
  if (!r.source) return 'no source';
  if (
    r.titlePage !== undefined &&
    !r.source.startsWith('https://conservancy.umn.edu/server/api/core/items/')
  )
    return 'title page requires a Minnesota catalog item';
  try {
    if (r.supervisorCV !== undefined) {
      if (
        r.supervisorCV !== true ||
        typeof r.quote !== 'string' ||
        !r.source.startsWith('https://') ||
        r.titlePage !== undefined ||
        r.degreeSource !== undefined ||
        r.degreeQuote !== undefined
      )
        return 'expected one supervisor CV and a complete doctoral student row';
      const { buf, res } = await download(r.source);
      if (res.url !== r.source || buf.subarray(0, 4).toString() !== '%PDF')
        return 'expected the original CV PDF';
      return checkSupervisorCV({
        page: documentText(buf),
        graduate: entry.name,
        institution: entry.phdInstitution,
        year: entry.phdYear,
        advisors: r.advisors ?? [],
        quote: r.quote,
      });
    }
    if (isUCItem(r.source)) {
      if (Array.isArray(r.quote)) return 'a UC record requires the complete catalog passage';
      let degreeText: string | undefined;
      if (r.degreeSource !== undefined) {
        if (!r.degreeSource.startsWith('https://') || isUCItem(r.degreeSource))
          return 'expected an independent doctoral source';
        degreeText = documentText((await download(r.degreeSource)).buf);
      }
      return checkUCRecord({
        url: r.source,
        item: uc.get(r.source),
        graduate: entry.name,
        institution: entry.phdInstitution,
        year: entry.phdYear,
        quote: r.quote,
        advisors: r.advisors ?? [],
        degreeText,
        degreeQuote: r.degreeQuote,
      });
    }
    if (r.degreeSource !== undefined || r.degreeQuote !== undefined)
      return 'degreeSource requires a UC thesis record';
    return await checkSource(r.source, r.quote, r.advisors ?? [], entry, r.titlePage);
  } catch (e) {
    return `source not readable (${(e as Error).message})`;
  }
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
  const refresh = cli['refresh-source'];
  if (refresh && cli.complete) throw new Error('Choose either --complete or --refresh-source');
  const results: Result[] = JSON.parse(await readFile(applyPath, 'utf8'));
  const byId = new Map(roster.map((e) => [e.id, e]));
  // Check the whole file before a fetch or a write. A stale ID/name pair can
  // attach a real quote to the wrong graduate. A malformed hit must never
  // schedule that graduate as a one-year miss.
  const seen = new Set<string>();
  for (const r of results) {
    if (seen.has(r.id)) throw new Error(`Duplicate advisor result for ${r.id}`);
    seen.add(r.id);
    const entry = byId.get(r.id);
    if (entry && r.name !== undefined && r.name !== entry.name) {
      throw new Error(`Roster name mismatch for ${r.id}: expected ${entry.name}`);
    }
    if (
      refresh &&
      (!entry?.phdAdvisors?.length ||
        !r.found ||
        r.name !== entry.name ||
        JSON.stringify(r.advisors) !== JSON.stringify(entry.phdAdvisors))
    ) {
      throw new Error(
        `Source refresh requires the same graduate and exact current advisor list for ${r.id}`,
      );
    }
    const hasNames = r.advisors?.some((name) => name.trim()) ?? false;
    if (typeof r.found !== 'boolean' || r.found !== hasNames) {
      throw new Error(`Inconsistent found/advisors for ${r.id}`);
    }
  }
  const counts = { applied: 0, held: 0, 'not-found': 0 };
  const uc = await loadUCItems(results.flatMap((r) => (r.found && r.source ? [r.source] : [])));
  for (const r of results) {
    const entry = byId.get(r.id);
    if (!entry) {
      console.log(`? ${r.id} unknown id, skipped`);
      continue;
    }
    const current = entry.phdAdvisors ?? [];
    if (current.length && !cli.complete && !refresh) {
      console.log(`= ${r.id} ${entry.name} already has ${current.join(', ')}`);
      continue;
    }
    const proposed = (r.advisors ?? []).map((a) => a.trim()).filter(Boolean);
    const advisors = current.length && !refresh ? completeAdvisorList(current, proposed) : proposed;
    if (!advisors || (current.length && !r.found)) {
      console.log(`= ${r.id} ${entry.name} no unambiguous completion, skipped`);
      continue;
    }
    let rec: LogRecord;
    if (!r.found || !advisors.length) {
      rec = { checkedAt: today, outcome: 'not-found', note: r.note };
    } else {
      const why = await check({ ...r, advisors: proposed }, entry, uc);
      rec = why
        ? { checkedAt: today, outcome: 'held', advisors, source: r.source, note: why }
        : {
            checkedAt: today,
            outcome: 'applied',
            advisors,
            source: r.source,
            titlePage: r.titlePage,
            degreeSource: r.degreeSource,
            supervisorCV: r.supervisorCV,
          };
      if (!why && !refresh) entry.phdAdvisors = advisors;
    }
    counts[rec.outcome]++;
    const mark = { applied: '+', held: '?', 'not-found': '-' }[rec.outcome];
    console.log(
      `${mark} ${r.id} ${entry.name} ${advisors.join('; ')} ${rec.note ?? r.source ?? ''}`,
    );
    // A failed attempt to extend an existing list cannot replace its provenance.
    if (!current.length || rec.outcome === 'applied') log.people[r.id] = rec;
  }
  console.log(`applied ${counts.applied}, held ${counts.held}, not found ${counts['not-found']}`);
  if (!dry) {
    if (!refresh) await writeFile('public/data.json', `${JSON.stringify(roster, null, 2)}\n`);
    const sorted = Object.fromEntries(
      Object.entries(log.people).sort(([a], [b]) => a.localeCompare(b)),
    );
    await writeFile(LOG, `${JSON.stringify({ people: sorted }, null, 2)}\n`);
  }
} else {
  console.error(
    'usage: advisor-fill.ts --next=N | --apply=results.json [--dry] [--complete | --refresh-source]',
  );
  process.exit(1);
}
