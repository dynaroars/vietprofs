// Sweeps public conference Program Committee pages and journal Editorial Boards
// for unlisted Vietnamese-named scholars, deduplicating against public/data.json
// and maintenance/retired-ids.json, with optional ORCID industry/lab enrichment.
//
// Usage:
//   npm run sweep-committees -- --source=aiml --orcid
//   npm run sweep-committees -- --source=finance
//   npm run sweep-committees -- --source=journals
//   npm run sweep-committees -- --cspicks
//   npm run sweep-committees -- --url=https://neurips.cc/Conferences/2026/ProgramCommittee --orcid
//
// Writes JSON output to maintenance/committee-leads.json (gitignored) and prints a summary.
// Every candidate still requires live verification and `npm run find-roster-matches`
// before filing a `New candidate:` GitHub Issue.
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import type { RosterEntry } from '../src/data.ts';
import { namesMatch, nameTokens } from '../src/identity.ts';
import { stripDiacritics } from '../src/utils.ts';
import { hasVietnameseSurnameAndGivenName } from './name-screen.ts';

const UNAMBIGUOUS_VN_SURNAMES = new Set([
  'nguyen',
  'tran',
  'pham',
  'huynh',
  'hoang',
  'phan',
  'vuong',
  'dang',
  'bui',
  'duong',
  'truong',
  'dinh',
  'doan',
  'phung',
  'luong',
  'kieu',
  'nghiem',
  'quach',
  'trinh',
  'trieu',
  'ton-that',
  'thieu',
  'khuat',
]);

function isHighSignalVietnameseName(name: string): boolean {
  const tokens = stripDiacritics(name)
    .toLowerCase()
    .replace(/[^a-z\s-]/g, '')
    .split(/[\s-]+/)
    .filter(Boolean);
  if (tokens.length < 2) return false;
  if (tokens.some((t) => UNAMBIGUOUS_VN_SURNAMES.has(t))) return true;
  return hasVietnameseSurnameAndGivenName(name);
}

const { values: cli } = parseArgs({
  options: {
    source: { type: 'string', default: 'aiml' },
    url: { type: 'string' },
    cspicks: { type: 'boolean', default: false },
    'cspicks-path': { type: 'string', default: '../cspicks/csconfs/data/conferences.json' },
    orcid: { type: 'boolean', default: false },
    'min-confs': { type: 'string', default: '1' },
    out: { type: 'string', default: 'maintenance/committee-leads.json' },
  },
});

const minConfs = Math.max(1, Number(cli['min-confs']) || 1);

type SourceDef = {
  id: string;
  url: string;
  parser: 'virtual-pc' | 'nature-editors' | 'line-text';
};

const PRESETS: Record<string, SourceDef[]> = {
  aiml: [
    {
      id: 'neurips2026',
      url: 'https://neurips.cc/Conferences/2026/ProgramCommittee',
      parser: 'virtual-pc',
    },
    {
      id: 'neurips2025',
      url: 'https://neurips.cc/Conferences/2025/ProgramCommittee',
      parser: 'virtual-pc',
    },
    {
      id: 'icml2026',
      url: 'https://icml.cc/Conferences/2026/ProgramCommittee',
      parser: 'virtual-pc',
    },
    {
      id: 'iclr2026',
      url: 'https://iclr.cc/Conferences/2026/ProgramCommittee',
      parser: 'virtual-pc',
    },
    {
      id: 'cvpr2026',
      url: 'https://cvpr.thecvf.com/Conferences/2026/ProgramCommittee',
      parser: 'virtual-pc',
    },
    {
      id: 'iccv2025',
      url: 'https://iccv.thecvf.com/Conferences/2025/ProgramCommittee',
      parser: 'virtual-pc',
    },
  ],
  finance: [
    {
      id: 'efa2026',
      url: 'https://efa2026.efa-meetings.org/program-committee/',
      parser: 'line-text',
    },
    {
      id: 'efa2025',
      url: 'https://efa2025.efa-meetings.org/program-committee/',
      parser: 'line-text',
    },
  ],
  journals: [
    { id: 'sci_rep', url: 'https://www.nature.com/srep/about/editors', parser: 'nature-editors' },
    {
      id: 'commsbio',
      url: 'https://www.nature.com/commsbio/about/editors',
      parser: 'nature-editors',
    },
    {
      id: 'commsmed',
      url: 'https://www.nature.com/commsmed/about/editors',
      parser: 'nature-editors',
    },
    {
      id: 'commseng',
      url: 'https://www.nature.com/commseng/about/editors',
      parser: 'nature-editors',
    },
    {
      id: 'commschem',
      url: 'https://www.nature.com/commschem/about/editors',
      parser: 'nature-editors',
    },
    {
      id: 'commsmat',
      url: 'https://www.nature.com/commsmat/about/editors',
      parser: 'nature-editors',
    },
    {
      id: 'npjdigitalmed',
      url: 'https://www.nature.com/npjdigitalmed/about/editors',
      parser: 'nature-editors',
    },
    {
      id: 'ieee_tsp',
      url: 'https://signalprocessingsociety.org/publications-resources/ieee-transactions-signal-processing/editorial-board',
      parser: 'line-text',
    },
    {
      id: 'ieee_tifs',
      url: 'https://signalprocessingsociety.org/publications-resources/ieee-transactions-information-forensics-and-security/editorial-board',
      parser: 'line-text',
    },
    {
      id: 'ieee_twc',
      url: 'https://www.comsoc.org/publications/journals/ieee-twc/ieee-transactions-wireless-communications-editorial-board',
      parser: 'line-text',
    },
    {
      id: 'ieee_tcom',
      url: 'https://www.comsoc.org/publications/journals/ieee-tcom/ieee-transactions-communications-editorial-board',
      parser: 'line-text',
    },
    {
      id: 'ieee_tnse',
      url: 'https://www.comsoc.org/publications/journals/ieee-tnse/ieee-transactions-network-science-and-engineering-editorial-board',
      parser: 'line-text',
    },
  ],
};

const LAB_KEYWORDS = [
  'google',
  'deepmind',
  'meta',
  'microsoft',
  'nvidia',
  'amazon',
  'apple',
  'openai',
  'anthropic',
  'ibm',
  'qualcomm',
  'adobe',
  'bytedance',
  'huawei',
  'samsung',
  'bosch',
  'sony',
  'intel',
  'softbank',
  'sb intuitions',
  'salesforce',
  'servicenow',
  'waymo',
  'netflix',
  'dolby',
  'oracle',
  'cnrs',
  'inria',
  'riken',
  'csiro',
  'max planck',
  'dfki',
  'helmholtz',
  'fraunhofer',
  'argonne',
  'lawrence',
  'sandia',
  'oak ridge',
  'los alamos',
  'nist',
  'nasa',
  'nih',
  'mitre',
  'allen institute',
  'broad institute',
  'janelia',
  'a*star',
  'national institute of informatics',
  'jpmorgan',
  'federal reserve',
  'bell labs',
];

type CandidateHit = {
  name: string;
  roles: string[];
  affiliations: string[];
  isSeniorRole: boolean;
  retiredMatch?: string;
  orcidHits?: Array<{ orcid: string; name: string; institution: string }>;
};

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripTags(htmlText: string): string {
  return decodeEntities(htmlText.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanEditorName(raw: string): string {
  return stripTags(raw)
    .replace(/^(?:Prof\.|Dr\.|Assoc\.|Assist\.|A\/Prof\.)\s+/i, '')
    .replace(
      /,?\s*\b(?:PhD|Ph\.D\.|MD|M\.D\.|DPhil|DrPH|PharmD|DVM|DEng|MSc|MA|MBA|MPH|BA|DM|FRCSC|FACS|Dr\.?\s*med\.?|Dr\.?\s*rer\.?\s*nat\.?|Dr\.?\s*ing\.?|Dr\.?\s*phil\.?|Dr\.?\s*Habil\.?)\b.*$/i,
      '',
    )
    .replace(/\bNone\b/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,.\s]+|[,.\s]+$/g, '');
}

function parseVirtualPc(
  htmlText: string,
  sourceId: string,
): Array<{ name: string; role: string; senior: boolean }> {
  const out: Array<{ name: string; role: string; senior: boolean }> = [];
  const tokenRe = /<(h[23])[^>]*>([\s\S]*?)<\/\1>|<div[^>]*reviewer-block[^>]*>([\s\S]*?)<\/div>/gi;
  let section = '';
  for (const m of htmlText.matchAll(tokenRe)) {
    if (m[1]) {
      const h = stripTags(m[2] ?? '');
      if (h) section = h;
    } else if (m[3]) {
      const senior = /area chair|meta reviewer|\bsac\b/i.test(section);
      for (const piece of m[3].split(/<br\s*\/?>/i)) {
        const name = cleanEditorName(piece);
        if (name && name.length <= 60 && isHighSignalVietnameseName(name)) {
          out.push({ name, role: `${sourceId}:${section || 'PC'}`, senior });
        }
      }
    }
  }
  return out;
}

function parseNatureEditors(
  htmlText: string,
  sourceId: string,
): Array<{ name: string; role: string; affiliation: string; senior: boolean }> {
  const out: Array<{ name: string; role: string; affiliation: string; senior: boolean }> = [];
  const re =
    /<h3[^>]*class="[^"]*app-avatar-card__heading[^"]*"[^>]*>([\s\S]*?)<\/h3>\s*<div[^>]*u-line-height-tight[^>]*>([\s\S]*?)<\/div>/gi;
  for (const m of htmlText.matchAll(re)) {
    const name = cleanEditorName(m[1] ?? '');
    const affiliation = stripTags(m[2] ?? '');
    if (!name || !isHighSignalVietnameseName(name)) continue;
    if (/\bVietnam\b/i.test(affiliation)) continue;
    out.push({ name, role: `${sourceId}:Editorial Board`, affiliation, senior: true });
  }
  return out;
}

function parseLineText(
  htmlText: string,
  sourceId: string,
): Array<{ name: string; role: string; affiliation: string; senior: boolean }> {
  const out: Array<{ name: string; role: string; affiliation: string; senior: boolean }> = [];
  const cleaned = htmlText
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/?(?:p|div|li|tr|br|td|h[1-6])[^>]*>/gi, '\n');
  for (const rawLine of cleaned.split('\n')) {
    const line = stripTags(rawLine);
    if (!line || line.length > 220) continue;
    const head = line.split(/[,(|–—-]/)[0]?.trim() ?? '';
    const name = cleanEditorName(head);
    if (!name || name.split(' ').length < 2 || name.split(' ').length > 5) continue;
    if (!isHighSignalVietnameseName(name)) continue;
    if (/\bVietnam\b/i.test(line)) continue;
    out.push({ name, role: `${sourceId}:Committee`, affiliation: line, senior: true });
  }
  return out;
}

async function queryOrcidLabs(
  name: string,
): Promise<Array<{ orcid: string; name: string; institution: string }>> {
  const parts = name.split(/\s+/);
  if (parts.length < 2) return [];
  const given = parts[0];
  const family = parts[parts.length - 1];
  const q = `given-names:"${given}" AND family-name:"${family}"`;
  const url = `https://pub.orcid.org/v3.0/expanded-search/?${new URLSearchParams({ q, rows: '8' })}`;
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'VietProfs/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      'expanded-result'?: Array<{
        'orcid-id'?: string;
        'given-names'?: string;
        'family-names'?: string;
        'institution-name'?: string[];
      }>;
    };
    const hits: Array<{ orcid: string; name: string; institution: string }> = [];
    for (const item of data['expanded-result'] ?? []) {
      for (const inst of item['institution-name'] ?? []) {
        const lower = inst.toLowerCase();
        if (LAB_KEYWORDS.some((kw) => lower.includes(kw))) {
          hits.push({
            orcid: item['orcid-id'] ?? '',
            name: `${item['given-names'] ?? ''} ${item['family-names'] ?? ''}`.trim(),
            institution: inst,
          });
        }
      }
    }
    return hits.slice(0, 3);
  } catch {
    return [];
  }
}

async function loadCspicksSources(filePath: string): Promise<SourceDef[]> {
  const raw = JSON.parse(await readFile(filePath, 'utf8')) as Array<{
    name?: string;
    year?: number;
    link?: string | null;
  }>;
  const currentYear = new Date().getFullYear();
  const seenUrls = new Set<string>();
  const out: SourceDef[] = [];
  for (const conf of raw) {
    if (!conf.name || !conf.year || !conf.link) continue;
    if (conf.year < currentYear - 1 || conf.year > currentYear + 1) continue;
    const match = conf.link.match(/^(https?:\/\/[^/]+\/Conferences\/\d{4})/i);
    if (!match) continue;
    const url = `${match[1]}/ProgramCommittee`;
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    const slug = `${conf.name.toLowerCase().replace(/[^a-z0-9]+/g, '')}${conf.year}`;
    out.push({ id: slug, url, parser: 'virtual-pc' });
  }
  return out;
}

async function main(): Promise<void> {
  const roster = JSON.parse(await readFile('public/data.json', 'utf8')) as RosterEntry[];
  const retiredRaw = JSON.parse(await readFile('maintenance/retired-ids.json', 'utf8')) as
    | { entries?: Array<{ id: string; name: string }> }
    | Array<{ id: string; name: string }>;
  const retired = Array.isArray(retiredRaw) ? retiredRaw : (retiredRaw.entries ?? []);

  const sources: SourceDef[] = cli.url
    ? [
        {
          id: 'custom',
          url: cli.url,
          parser: cli.url.includes('nature.com') ? 'nature-editors' : 'virtual-pc',
        },
      ]
    : cli.cspicks
      ? await loadCspicksSources(cli['cspicks-path'])
      : cli.source === 'all'
        ? [...PRESETS.aiml, ...PRESETS.finance, ...PRESETS.journals]
        : (PRESETS[cli.source] ?? []);

  if (sources.length === 0) {
    console.error(
      `No sources resolved (source=${cli.source}, cspicks=${cli.cspicks}). Use aiml, finance, journals, all, --cspicks, or --url=<url>.`,
    );
    process.exit(1);
  }

  const agg = new Map<string, CandidateHit>();

  for (const src of sources) {
    try {
      const res = await fetch(src.url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) {
        console.warn(`SKIP ${src.id} (${src.url}): HTTP ${res.status}`);
        continue;
      }
      const htmlText = await res.text();
      const rows =
        src.parser === 'virtual-pc'
          ? parseVirtualPc(htmlText, src.id).map((r) => ({ ...r, affiliation: '' }))
          : src.parser === 'nature-editors'
            ? parseNatureEditors(htmlText, src.id)
            : parseLineText(htmlText, src.id);

      console.log(`OK   ${src.id.padEnd(14)} | ${rows.length} Vietnamese-named entries`);
      for (const row of rows) {
        const key = stripDiacritics(row.name).toLowerCase();
        const existing = agg.get(key) ?? {
          name: row.name,
          roles: [],
          affiliations: [],
          isSeniorRole: false,
        };
        if (!existing.roles.includes(row.role)) existing.roles.push(row.role);
        if (row.affiliation && !existing.affiliations.includes(row.affiliation)) {
          existing.affiliations.push(row.affiliation);
        }
        if (row.senior) existing.isSeniorRole = true;
        agg.set(key, existing);
      }
    } catch (err) {
      console.warn(`FAIL ${src.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Deduplicate against public/data.json and flag retired-id matches
  const unlisted: CandidateHit[] = [];
  let alreadyListed = 0;

  for (const cand of agg.values()) {
    const candTokens = nameTokens(cand.name);
    const inRoster = roster.some(
      (r) =>
        namesMatch(candTokens, nameTokens(r.name.split(' - ')[0])) ||
        (r.vietnameseName ? namesMatch(candTokens, nameTokens(r.vietnameseName)) : false),
    );
    if (inRoster) {
      alreadyListed++;
      continue;
    }
    const ret = retired.find((r) => namesMatch(candTokens, nameTokens(r.name)));
    if (ret) cand.retiredMatch = `${ret.id} (${ret.name})`;
    if (cand.isSeniorRole || cand.roles.length >= minConfs) {
      unlisted.push(cand);
    }
  }

  // Optional ORCID enrichment for industry/research-lab affiliations
  if (cli.orcid && unlisted.length > 0) {
    console.log(`Querying ORCID for ${unlisted.length} unlisted candidates...`);
    const CONCURRENCY = 5;
    for (let i = 0; i < unlisted.length; i += CONCURRENCY) {
      const slice = unlisted.slice(i, i + CONCURRENCY);
      const results = await Promise.all(slice.map((c) => queryOrcidLabs(c.name)));
      for (let j = 0; j < slice.length; j++) {
        if (results[j].length > 0) slice[j].orcidHits = results[j];
      }
    }
  }

  unlisted.sort((a, b) => {
    const scoreA = (a.isSeniorRole ? 100 : 0) + (a.orcidHits?.length ? 50 : 0) + a.roles.length;
    const scoreB = (b.isSeniorRole ? 100 : 0) + (b.orcidHits?.length ? 50 : 0) + b.roles.length;
    return scoreB - scoreA || a.name.localeCompare(b.name);
  });

  await writeFile(
    cli.out,
    `${JSON.stringify({ generatedAt: new Date().toISOString(), unlisted }, null, 2)}\n`,
  );
  console.log(
    `\nSummary: ${agg.size} unique VN names (${alreadyListed} already on roster, ${unlisted.length} unlisted written to ${cli.out}).`,
  );
  for (const c of unlisted.slice(0, 25)) {
    const tag = c.retiredMatch
      ? `[RETIRED ${c.retiredMatch}]`
      : c.orcidHits?.length
        ? `[ORCID: ${c.orcidHits[0].institution}]`
        : c.isSeniorRole
          ? '[SENIOR]'
          : `[${c.roles.length} roles]`;
    console.log(`  ${c.name.padEnd(28)} ${tag} | ${c.roles.slice(0, 3).join(', ')}`);
  }
}

await main();
