import assert from 'node:assert/strict';
import test from 'node:test';
import type { RosterEntry } from '../src/data.ts';
import { feederAudit } from '../scripts/lib/discovery.ts';
import { auditRoster, yearCohort } from '../scripts/audit-roster.ts';

function row(id: string, fields: Partial<RosterEntry> = {}): RosterEntry {
  return {
    id,
    name: 'Test Person',
    university: 'Other University',
    department: 'Mathematics',
    track: 'Tenure-line',
    ...fields,
  };
}

test('audit separates coverage from evidence queues and uses the site sectors', () => {
  const result = auditRoster([
    row('a', {
      phdYear: 2020,
      undergradYear: 2014,
      websiteUrl: 'https://www.example.org/home',
      profileUrl: 'https://example.org/',
      vietnameseName: 'Test',
      vietnameseNameInferred: 'Other',
    }),
    row('b', {
      track: 'Industry Research',
      institutionType: 'Corporate research lab',
      confirmed: false,
      profileUrl: 'https://www.linkedin.com/in/example/',
    }),
    row('c', {
      track: 'Research',
      institutionType: 'Public research institute',
      phdInstitution: 'College',
      phdYear: 2008,
    }),
    row('d', { track: 'Deceased', institutionType: 'Corporate research lab' }),
  ]);
  assert.equal(result.total.records, 4);
  assert.equal(result.sectors.industry.records, 2);
  assert.equal(result.sectors.industry.unconfirmedLinkedInProfile, 1);
  assert.equal(result.sectors.labs.phdWithYear, 1);
  assert.equal(result.total.phdYear, 2);
  assert.equal(result.total.inferredOnly, 0);
  assert.deepEqual(result.queues, {
    phdYearWithoutSchool: ['a'],
    undergradYearWithoutSchool: ['a'],
    nonAcademicEvidenceCheck: ['b'],
    missingAdvisorsWithWebsiteAndPhd: [],
    sameProfileAndWebsite: ['a'],
    bothNameForms: ['a'],
    unconfirmed: ['b'],
  });
  assert.equal(auditRoster([]).sectors.academia.records, 0);
});

test('feeder comparison counts one person per school and separates former from active jobs', () => {
  const rows = Array.from({ length: 5 }, (_, i) =>
    row(String(i), {
      phdInstitution: 'The Example College',
      msInstitution: 'Example College',
      undergradInstitution: 'Hanoi University of Science and Technology',
    }),
  );
  const small = feederAudit(rows.slice(0, 3));
  assert.equal(small.originalCount, 1);
  assert.equal(small.belowFivePeople, 1);
  assert.deepEqual(small.targets, []);
  const result = feederAudit([
    ...rows,
    ...['Emeritus', 'Research', 'Tenure-line'].map((track) =>
      row(track, { track, university: 'Example College' }),
    ),
  ]);
  assert.equal(result.originalCount, 0);
  assert.equal(result.addedByActiveFilter, 1);
  assert.deepEqual(result.targets, [
    { institution: 'Example College', people: 5, mentions: 10, active: 2, employed: 3 },
  ]);
});

test('year audit follows IDs and excludes new entries, deleted years and unchanged values at import', () => {
  const before = ['same', 'different', 'removed', 'gone', 'old', 'deleted'].map((id) =>
    row(id, { phdYear: id === 'old' ? 2020 : 2019 }),
  );
  const after = [...before.slice(0, -1), row('new')].map((p) => ({ ...p, phdYear: 2020 }));
  const current = [
    row('different', { phdYear: 2021 }),
    row('same', { phdYear: 2020, name: 'Renamed' }),
    row('removed'),
  ];
  assert.deepEqual(yearCohort(before, after, current, 'phdYear'), {
    changed: 4,
    retained: ['same'],
    unpaired: ['same'],
    sample: { unpaired: ['same'], paired: [] },
    different: 1,
    removed: 1,
    absent: 1,
  });
});

test('feeder gaps flag similar employer names without combining campuses', () => {
  const rows = Array.from({ length: 5 }, (_, i) =>
    row(String(i), {
      university: 'The University of Texas Medical Branch at Galveston',
      mdInstitution: 'University of Texas Medical Branch',
    }),
  );
  const report = feederAudit(rows);
  assert.equal(report.targets[0].active, 0);
  assert.deepEqual(report.possibleVariants, [
    {
      institution: 'University of Texas Medical Branch',
      employer: 'The University of Texas Medical Branch at Galveston',
      active: 5,
    },
  ]);
});
