// Select comparison groups from the earlier snapshot alone. Roster changes
// measure recorded coverage, not verified outcomes or the cause of a change.
import { createHash } from 'node:crypto';
import { fieldOf, sectorOf, type Roster, type RosterEntry } from '../../src/data.ts';
import { identityKey, nameTokens } from '../../src/identity.ts';
import { active } from './discovery.ts';

export function inSampleOrder(rows: Roster): Roster {
  return rows
    .map((row) => ({ row, key: createHash('sha256').update(row.id).digest('hex') }))
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(({ row }) => row);
}

function hasLinkedIn(p: RosterEntry) {
  return Boolean(p.linkedinUrl || identityKey(p.profileUrl ?? '').startsWith('linkedin:'));
}

type Pair = [RosterEntry, RosterEntry];

export function missingAdvisorsWithWebsiteAndPhd(p: RosterEntry) {
  return Boolean(p.websiteUrl && p.phdInstitution && p.phdYear && !p.phdAdvisors?.length);
}

// A numeric page is a lead for manual review. A person-specific URL can
// carry the same parameter for a list of publications or a return link.
export function paginatedProfile(p: RosterEntry) {
  if (!p.profileUrl || !URL.canParse(p.profileUrl)) return false;
  for (const [key, value] of new URL(p.profileUrl).searchParams) {
    if (/^(?:page|paged|offset|start|pageno|_page)$/i.test(key) && /^\d+$/.test(value)) return true;
  }
  return false;
}

// Look for active, confirmed records whose primary link might only document
// identity or a past grant. Employer teams can also use public hosting.
export function profileSourceReview(p: RosterEntry) {
  if (!active(p) || p.confirmed === false || !p.profileUrl || !URL.canParse(p.profileUrl))
    return false;
  const key = identityKey(p.profileUrl);
  if (/^(?:linkedin|scholar):/.test(key)) return true;
  const url = new URL(p.profileUrl);
  const host = url.hostname.replace(/^www\./, '');
  if (/(^|\.)(?:github\.io|sites\.google\.com|orcid\.org|wordpress\.com|blogspot\.com)$/.test(host))
    return true;
  if (host === 'nsf.gov' && /^\/awardsearch\//i.test(url.pathname)) return true;
  if (host === 'ideas.repec.org' && url.pathname.startsWith('/e/')) return true;
  const labels = host.split('.');
  const tokens = nameTokens(p.name);
  if (labels.length !== 2 || tokens.length < 2) return false;
  const domain = labels[0].replaceAll('-', '');
  return domain === tokens.join('') || domain === tokens[0] + tokens.at(-1);
}

function unconfirmedIndustry(p: RosterEntry) {
  return sectorOf(p) === 'industry' && p.confirmed === false;
}

function matchIndustry(rows: Roster) {
  const employers = new Map<string, { linked: Roster; other: Roster }>();
  for (const p of rows) {
    if (!unconfirmedIndustry(p)) continue;
    const group = employers.get(p.university) ?? { linked: [], other: [] };
    (hasLinkedIn(p) ? group.linked : group.other).push(p);
    employers.set(p.university, group);
  }
  const pairs: Pair[] = [];
  for (const group of employers.values()) {
    for (let i = 0; i < Math.min(group.linked.length, group.other.length); i++)
      pairs.push([group.linked[i], group.other[i]]);
  }
  // Retain the hash order of linked profiles even when one employer
  // has several matches and only a subset of all pairs will be used.
  const order = new Map(rows.map((p, index) => [p.id, index]));
  return pairs.sort(([a], [b]) => Number(order.get(a.id)) - Number(order.get(b.id)));
}

function matchAdvisors(rows: Roster) {
  const eligible = rows.filter((p) => p.phdInstitution && p.phdYear && !p.phdAdvisors?.length);
  const key = (p: RosterEntry) =>
    JSON.stringify([
      p.phdInstitution,
      sectorOf(p),
      fieldOf(p.department, p.university, p.researchAreas),
    ]);
  const controls = new Map<string, Roster>();
  for (const p of eligible) {
    if (
      p.websiteUrl ||
      p.scholarUrl ||
      hasLinkedIn(p) ||
      identityKey(p.profileUrl ?? '').startsWith('scholar:')
    )
      continue;
    const group = key(p);
    const bucket = controls.get(group) ?? [];
    bucket.push(p);
    controls.set(group, bucket);
  }
  const pairs: Pair[] = [];
  for (const p of eligible) {
    if (!p.websiteUrl || identityKey(p.websiteUrl) === identityKey(p.profileUrl ?? '')) continue;
    const pool = controls.get(key(p));
    if (!pool?.length) continue;
    // Greedy nearest year within five years. Keep hash order for ties.
    let best = -1;
    let distance = 6;
    for (const [index, candidate] of pool.entries()) {
      const gap = Math.abs(Number(p.phdYear) - Number(candidate.phdYear));
      if (gap < distance) {
        best = index;
        distance = gap;
      }
    }
    if (best >= 0) pairs.push([p, pool.splice(best, 1)[0]]);
  }
  return pairs;
}

function outcomes(rows: Roster, current: Map<string, RosterEntry>) {
  const absent: string[] = [];
  const confirmationFlagCleared: string[] = [];
  const confirmationFlagAdded: string[] = [];
  const employerChanged: string[] = [];
  const profileChanged: string[] = [];
  const advisorListAdded: string[] = [];
  const degreeFactsAdded: string[] = [];
  const degreeKeys = [
    'undergradInstitution',
    'undergradYear',
    'msInstitution',
    'mdInstitution',
    'phdInstitution',
    'phdYear',
  ] as const;
  for (const before of rows) {
    const { id } = before;
    const after = current.get(id);
    if (!after) {
      absent.push(id);
      continue;
    }
    if (before.confirmed === false && after.confirmed !== false) confirmationFlagCleared.push(id);
    if (before.confirmed !== false && after.confirmed === false) confirmationFlagAdded.push(id);
    if (before.university !== after.university) employerChanged.push(id);
    if (before.profileUrl !== after.profileUrl) profileChanged.push(id);
    if (!before.phdAdvisors?.length && after.phdAdvisors?.length) advisorListAdded.push(id);
    if (degreeKeys.some((k) => !before[k] && after[k])) degreeFactsAdded.push(id);
  }
  return {
    count: rows.length,
    absent,
    confirmationFlagCleared,
    confirmationFlagAdded,
    employerChanged,
    profileChanged,
    advisorListAdded,
    degreeFactsAdded,
  };
}

export function compareCoverage(baseline: Roster, current: Roster) {
  for (const roster of [baseline, current]) {
    if (roster.some((p) => !p.id) || new Set(roster.map((p) => p.id)).size !== roster.length)
      throw new Error('Comparison requires unique roster IDs in both snapshots');
  }
  const byId = new Map(current.map((p) => [p.id, p]));
  const ordered = inSampleOrder(baseline);
  const pool = ordered.filter(active);
  const compare = (all: Pair[], limit: number) => {
    const pairs = all.slice(0, limit);
    return {
      available: all.length,
      pairs: pairs.map(([a, b]) => [a.id, b.id]),
      withLink: outcomes(
        pairs.map(([a]) => a),
        byId,
      ),
      withoutLink: outcomes(
        pairs.map(([, b]) => b),
        byId,
      ),
    };
  };
  return {
    // Preserve the original denominators even if a site, PhD year, or
    // employer is later removed. Leaving a queue need not fill a gap.
    queues: {
      unconfirmedIndustry: outcomes(ordered.filter(unconfirmedIndustry), byId),
      missingAdvisorsWithWebsiteAndPhd: outcomes(
        ordered.filter(missingAdvisorsWithWebsiteAndPhd),
        byId,
      ),
      paginatedProfile: outcomes(ordered.filter(paginatedProfile), byId),
      profileSourceReview: outcomes(ordered.filter(profileSourceReview), byId),
    },
    industryLinkedIn: compare(matchIndustry(pool), 15),
    advisorWebsite: compare(matchAdvisors(pool), 20),
  };
}
