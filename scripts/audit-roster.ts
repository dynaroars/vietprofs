// Read-only triage. Counts and IDs are leads, never permission to change a roster fact.
// npm run --silent audit-roster [-- --commit 83177ef0 --compare f6fe2873]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  compareCoverage,
  inSampleOrder,
  missingAdvisorsWithWebsiteAndPhd,
  paginatedProfile,
  profileSourceReview,
} from './lib/audit-comparison.ts';
import { active, schools, feederAudit } from './lib/discovery.ts';
import { fieldOf, SECTORS, sectorOf, type Roster, type RosterEntry } from '../src/data.ts';
import { identityKey, namesMatch, nameTokens } from '../src/identity.ts';
import type { AcademicRelationship, RelationshipDatabase } from '../src/relationships.ts';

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

// Sort by ID hash to spread a reproducible spot check across import order.
function sample(rows: Roster) {
  return inSampleOrder(rows)
    .slice(0, 6)
    .map((p) => p.id);
}

// Earliest public/data.json with stable profile IDs. Never substitute today's
// name or list position for an ID when auditing a pre-ID import.
const firstWithIds = '7ea5db6e0813590975e03e1de3df0b270f832151';

type SnapshotRow = Omit<RosterEntry, 'id'> & { id?: string };

export function historicalRoster(snapshot: SnapshotRow[], first: Roster) {
  const known = first.map((p) => ({ p, key: p.profileUrl && identityKey(p.profileUrl) }));
  const matches = snapshot.map((p) => {
    if (p.id) return p.id;
    const key = p.profileUrl && identityKey(p.profileUrl);
    // Require two independent agreements and no competing pair. A directory
    // URL shared by colleagues is insufficient on its own.
    const possible = known.filter(({ p: other, key: otherKey }) => {
      const name = p.name && p.name === other.name;
      const school = p.university && p.university === other.university;
      const url = key && key === otherKey;
      return (
        (name && (school || url)) ||
        (url && school && namesMatch(nameTokens(p.name), nameTokens(other.name)))
      );
    });
    return possible.length === 1 ? possible[0].p.id : undefined;
  });
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const id of matches) {
    if (!id) continue;
    if (seen.has(id)) repeated.add(id);
    seen.add(id);
  }
  const rows: Roster = [];
  const unmatched: { name: string; university: string }[] = [];
  for (const [i, p] of snapshot.entries()) {
    const id = matches[i];
    if (!id || repeated.has(id)) unmatched.push({ name: p.name, university: p.university });
    else rows.push({ ...p, id });
  }
  return { rows, unmatched };
}

type AuditField = (typeof schools)[number] | 'undergradYear' | 'phdYear';

function retainedChanges(before: Roster, after: Roster, current: Roster, field: AuditField) {
  const old = new Map(before.map((p) => [p.id, p]));
  const now = new Map(current.map((p) => [p.id, p]));
  const changed = after.filter(
    (p) => old.has(p.id) && p[field] != null && old.get(p.id)?.[field] !== p[field],
  );
  const retained: Roster = [];
  const matchedEmployer: Roster = [];
  let absent = 0,
    removed = 0,
    different = 0;
  for (const p of changed) {
    const today = now.get(p.id);
    if (!today) absent++;
    else if (today[field] == null) removed++;
    else if (today[field] !== p[field]) different++;
    else {
      retained.push(today);
      if (p[field] === p.university) matchedEmployer.push(today);
    }
  }
  return { changed: changed.length, absent, removed, different, retained, matchedEmployer };
}

export function schoolCohort(
  before: Roster,
  after: Roster,
  current: Roster,
  field: (typeof schools)[number],
) {
  const { retained, matchedEmployer, ...counts } = retainedChanges(before, after, current, field);
  return { ...counts, retained: ids(retained), matchedEmployerAtImport: ids(matchedEmployer) };
}

export function yearCohort(
  before: Roster,
  after: Roster,
  current: Roster,
  field: 'phdYear' | 'undergradYear',
) {
  const { changed, absent, removed, different, retained } = retainedChanges(
    before,
    after,
    current,
    field,
  );
  const school = field === 'phdYear' ? 'phdInstitution' : 'undergradInstitution';
  return {
    changed,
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

// A recorded name can point to several IDs. Keep the alternatives together
// until the dissertation and appointment sources identify one person.
export function advisorLeads(
  rows: Roster,
  edges: Pick<AcademicRelationship, 'type' | 'sourceId' | 'targetId'>[],
) {
  const key = (name: string) => {
    const tokens = nameTokens(name);
    return tokens.length >= 2 ? tokens.sort().join(' ') : '';
  };
  const people = new Map<string, Set<string>>();
  for (const person of rows) {
    for (const name of [person.name, person.vietnameseName]) {
      if (!name) continue;
      const k = key(name);
      if (!k) continue;
      const matches = people.get(k) ?? new Set();
      matches.add(person.id);
      people.set(k, matches);
    }
  }
  const byId = new Map(rows.map((p) => [p.id, p]));
  const resolved = new Set<string>();
  for (const { type, sourceId, targetId } of edges) {
    if (type !== 'doctoral-advisor') continue;
    const source = byId.get(sourceId);
    if (!source) continue;
    const full = nameTokens(source.name);
    const aliases = [key(source.name), key(source.vietnameseName ?? '')];
    const listed = byId.get(targetId)?.phdAdvisors ?? [];
    const exact = listed.filter((name) => aliases.includes(key(name)));
    for (const name of exact) resolved.add(`${targetId}/${name}`);
    // A verified advisor may have gained a middle name since the thesis.
    // Ignore namesakes only if this edge explains a single short form.
    if (exact.length || full.length < 3) continue;
    const short = listed.filter((name) => {
      const tokens = nameTokens(name);
      return tokens.length === 2 && tokens[0] === full[0] && tokens[1] === full.at(-1);
    });
    if (short.length === 1) resolved.add(`${targetId}/${short[0]}`);
  }
  return rows.flatMap(({ id, phdAdvisors }) =>
    (phdAdvisors ?? []).flatMap((advisor) => {
      if (resolved.has(`${id}/${advisor}`)) return [];
      const candidates = [...(people.get(key(advisor)) ?? [])].filter((other) => other !== id);
      if (!candidates.length) return [];
      return [{ student: id, advisor, candidates: candidates.sort() }];
    }),
  );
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
      missingAdvisorsWithWebsiteAndPhd: ids(rows.filter(missingAdvisorsWithWebsiteAndPhd)),
      paginatedProfile: ids(rows.filter(paginatedProfile)),
      profileSourceReview: ids(rows.filter(profileSourceReview)),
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
    values: { commit, compare },
  } = parseArgs({ options: { commit: { type: 'string' }, compare: { type: 'string' } } });
  const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
  const roster: Roster = read('public/data.json');
  const provenance: Record<string, { outcome: string; imageUrl?: string }> = read(
    'maintenance/portrait-provenance.json',
  ).entries;
  const { relationships }: RelationshipDatabase = read('public/relationships.json');
  const linked = new Set(relationships.flatMap((r) => [r.sourceId, r.targetId]));
  const snapshot = (ref: string, parent = false): Roster => {
    if (!/^[a-f0-9]{7,40}$/i.test(ref)) throw new Error('Expected a local commit hash');
    return JSON.parse(
      execFileSync('git', ['show', `${ref}${parent ? '^' : ''}:public/data.json`], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      }),
    );
  };
  const comparison =
    compare === undefined
      ? undefined
      : { baseline: compare, ...compareCoverage(snapshot(compare), roster) };
  let cohort;
  if (commit !== undefined) {
    const parent = snapshot(commit, true);
    const imported = snapshot(commit);
    const legacy = parent.some((p) => !p.id) || imported.some((p) => !p.id);
    const first = legacy ? snapshot(firstWithIds) : [];
    const { rows: before, unmatched: beforeUnmatched } = historicalRoster(parent, first);
    const { rows: after, unmatched: afterUnmatched } = historicalRoster(imported, first);
    cohort = {
      commit,
      ...(legacy || beforeUnmatched.length || afterUnmatched.length
        ? {
            identityReview: {
              firstWithIds: legacy ? firstWithIds : undefined,
              beforeUnmatched,
              afterUnmatched,
            },
          }
        : {}),
      schools: Object.fromEntries(schools.map((k) => [k, schoolCohort(before, after, roster, k)])),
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
          advisorLeads: advisorLeads(roster, relationships),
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
        comparison,
      },
      null,
      2,
    ),
  );
}
