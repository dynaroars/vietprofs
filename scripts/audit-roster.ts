// Read-only triage. Counts and IDs are leads, never permission to change a roster fact.
// npm run --silent audit-roster [-- --commit 83177ef0]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isVietnameseInstitution } from '../src/alma-mater.ts';
import { fieldOf, SECTORS, sectorOf, type Roster, type RosterEntry } from '../src/data.ts';
import { identityKey } from '../src/identity.ts';
import type { RelationshipDatabase } from '../src/relationships.ts';

const schools = [
  'undergradInstitution',
  'msInstitution',
  'phdInstitution',
  'mdInstitution',
  'postdocInstitution',
] as const;
const active = (p: RosterEntry) => p.track !== 'Emeritus' && p.track !== 'Deceased';
const ids = (rows: Roster) => rows.map((p) => p.id).sort();

function coverage(rows: Roster) {
  const count = (test: (p: RosterEntry) => unknown) => rows.filter(test).length;
  return {
    records: rows.length,
    unconfirmed: count((p) => p.confirmed === false),
    unconfirmedLinkedInProfile: count(
      (p) =>
        p.confirmed === false &&
        p.profileUrl &&
        /(^|\.)linkedin\.com$/i.test(new URL(p.profileUrl).hostname),
    ),
    profile: count((p) => p.profileUrl),
    website: count((p) => p.websiteUrl),
    scholar: count((p) => p.scholarUrl),
    linkedIn: count((p) => p.linkedinUrl),
    portrait: count((p) => p.portrait),
    researchAreas: count((p) => p.researchAreas?.length),
    honors: count((p) => p.honors?.length),
    vietnameseName: count((p) => p.vietnameseName),
    inferredOnly: count((p) => !p.vietnameseName && p.vietnameseNameInferred),
    noEducationInstitution: count((p) => !schools.some((k) => p[k])),
    ...Object.fromEntries(schools.map((k) => [k, count((p) => p[k])])),
    phdYear: count((p) => p.phdYear),
    phdWithYear: count((p) => p.phdInstitution && p.phdYear),
    phdWithAdvisors: count((p) => p.phdInstitution && p.phdAdvisors?.length),
    undergradYear: count((p) => p.undergradYear),
    undergradWithYear: count((p) => p.undergradInstitution && p.undergradYear),
  };
}

// Compare with discover-leads --mode=gaps using its normalization and thresholds.
// People with several degrees at one school count once. Keep the original counts for comparison.
export function feederAudit(rows: Roster) {
  const key = (s: string) =>
    s
      .toLowerCase()
      .replace(/^the\s+/, '')
      .replace(/\s+at\s+/g, ' ')
      .replace(/,/g, '')
      .trim();
  const groups = new Map<
    string,
    { institution: string; mentions: number; people: number; employed: number; active: number }
  >();
  function group(name: string) {
    const k = key(name);
    let g = groups.get(k);
    if (!g) {
      g = { institution: name, mentions: 0, people: 0, employed: 0, active: 0 };
      groups.set(k, g);
    }
    return g;
  }
  for (const p of rows) {
    const employer = group(p.university);
    employer.employed++;
    if (active(p)) employer.active++;
    const seen = new Set<ReturnType<typeof group>>();
    for (const k of schools) {
      const s = p[k];
      if (!s || isVietnameseInstitution(s)) continue;
      const g = group(s);
      g.mentions++;
      if (!seen.has(g)) g.people++;
      seen.add(g);
    }
  }
  const all = [...groups.values()];
  const original = all.filter((g) => g.mentions >= 5 && g.employed <= 2);
  const targets = all
    .filter((g) => g.people >= 5 && g.active <= 2)
    .sort((a, b) => b.people - a.people || a.institution.localeCompare(b.institution));
  return {
    originalCount: original.length,
    belowFivePeople: original.filter((g) => g.people < 5).length,
    addedByActiveFilter: targets.filter((g) => g.employed > 2).length,
    targets,
  };
}

// Sort by ID hash to spread a reproducible spot check across import order.
function sample(rows: Roster) {
  return ids(rows)
    .map((id) => ({ id, key: createHash('sha256').update(id).digest('hex') }))
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(0, 6)
    .map(({ id }) => id);
}

export function yearCohort(
  before: Roster,
  after: Roster,
  current: Roster,
  field: 'phdYear' | 'undergradYear',
) {
  const old = new Map(before.map((p) => [p.id, p]));
  const now = new Map(current.map((p) => [p.id, p]));
  const changed = after.filter(
    (p) => old.has(p.id) && p[field] != null && old.get(p.id)?.[field] !== p[field],
  );
  const retained: Roster = [];
  let absent = 0,
    removed = 0,
    different = 0;
  for (const p of changed) {
    const today = now.get(p.id);
    if (!today) absent++;
    else if (today[field] == null) removed++;
    else if (today[field] !== p[field]) different++;
    else retained.push(today);
  }
  const school = field === 'phdYear' ? 'phdInstitution' : 'undergradInstitution';
  return {
    changed: changed.length,
    absent,
    removed,
    different,
    retained: ids(retained),
    unpaired: ids(retained.filter((p) => !p[school])),
    sample: {
      unpaired: sample(retained.filter((p) => !p[school])),
      paired: sample(retained.filter((p) => p[school])),
    },
  };
}

export function auditRoster(rows: Roster) {
  const fields = new Map<string, Roster>();
  for (const p of rows) {
    const field = fieldOf(p.department, p.university, p.researchAreas);
    const group = fields.get(field) ?? [];
    group.push(p);
    fields.set(field, group);
  }
  return {
    total: coverage(rows),
    sectors: Object.fromEntries(
      SECTORS.map((s) => [s, coverage(rows.filter((p) => sectorOf(p) === s))]),
    ),
    fields: Object.fromEntries([...fields].map(([k, v]) => [k, coverage(v)])),
    queues: {
      phdYearWithoutSchool: ids(rows.filter((p) => p.phdYear && !p.phdInstitution)),
      undergradYearWithoutSchool: ids(
        rows.filter((p) => p.undergradYear && !p.undergradInstitution),
      ),
      unconfirmed: ids(rows.filter((p) => p.confirmed === false)),
      nonAcademicEvidenceCheck: ids(
        rows.filter(
          (p) => active(p) && sectorOf(p) !== 'academia' && !p.phdInstitution && !p.mdInstitution,
        ),
      ),
      missingAdvisorsWithWebsiteAndPhd: ids(
        rows.filter((p) => p.websiteUrl && p.phdInstitution && p.phdYear && !p.phdAdvisors?.length),
      ),
      sameProfileAndWebsite: ids(
        rows.filter(
          (p) =>
            p.profileUrl && p.websiteUrl && identityKey(p.profileUrl) === identityKey(p.websiteUrl),
        ),
      ),
      bothNameForms: ids(rows.filter((p) => p.vietnameseName && p.vietnameseNameInferred)),
    },
    feeders: feederAudit(rows),
  };
}

if (import.meta.main) {
  const {
    values: { commit },
  } = parseArgs({ options: { commit: { type: 'string' } } });
  const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
  const roster: Roster = read('public/data.json');
  const provenance: Record<string, { outcome: string; imageUrl?: string }> = read(
    'maintenance/portrait-provenance.json',
  ).entries;
  const { relationships }: RelationshipDatabase = read('public/relationships.json');
  const linked = new Set(relationships.flatMap((r) => [r.sourceId, r.targetId]));
  let cohort;
  if (commit !== undefined) {
    if (!/^[a-f0-9]{7,40}$/i.test(commit)) throw new Error('Expected a local commit hash');
    const snapshot = (ref: string): Roster =>
      JSON.parse(
        execFileSync('git', ['show', `${ref}:public/data.json`], {
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
        }),
      );
    const before = snapshot(`${commit}^`);
    const after = snapshot(commit);
    cohort = {
      commit,
      undergradYear: yearCohort(before, after, roster, 'undergradYear'),
      phdYear: yearCohort(before, after, roster, 'phdYear'),
    };
  }
  console.log(
    JSON.stringify(
      {
        ...auditRoster(roster),
        relationships: {
          edges: relationships.length,
          people: roster.filter((p) => linked.has(p.id)).length,
        },
        portraits: {
          withoutLedger: roster.filter((p) => p.portrait && !provenance[p.id]).length,
          markedNotFound: ids(
            roster.filter((p) => p.portrait && provenance[p.id]?.outcome === 'not_found'),
          ),
          differentSource: ids(
            roster.filter(
              (p) =>
                p.portrait &&
                provenance[p.id]?.imageUrl &&
                provenance[p.id].imageUrl !== p.portraitSource,
            ),
          ),
        },
        cohort,
      },
      null,
      2,
    ),
  );
}
