import assert from 'node:assert/strict';
import test from 'node:test';
import type { RosterEntry } from '../src/data.ts';
import { feederAudit } from '../scripts/lib/discovery.ts';
import {
  advisorLeads,
  auditRoster,
  historicalRoster,
  schoolCohort,
  yearCohort,
} from '../scripts/audit-roster.ts';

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
    paginatedProfile: [],
    profileSourceReview: [],
    bothNameForms: ['a'],
    unconfirmed: ['b'],
  });
  assert.equal(auditRoster([]).sectors.academia.records, 0);
});

test('profile source review flags active confirmations and separates employer posts from personal links', () => {
  const site = 'https://lee.github.io/';
  const result = auditRoster([
    row('academic', { profileUrl: site }),
    row('retired', { profileUrl: site, track: 'Emeritus' }),
    row('former', { profileUrl: site, track: 'Deceased' }),
    row('reviewed', { profileUrl: site, confirmed: false }),
    row('team', { profileUrl: 'https://linkedin.com/posts/company-news/' }),
    row('person', { profileUrl: 'https://ca.linkedin.com/in/person/' }),
    row('award', { profileUrl: 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=1' }),
    row('staff', { profileUrl: 'https://www.nsf.gov/staff/person' }),
    row('id', { profileUrl: 'https://orcid.org/0000-0001-1234-5678' }),
    row('name', { name: 'Tâm H. Lê - Company', profileUrl: 'https://www.tam-le.com/about/' }),
    row('similar', { name: 'Tam Le', profileUrl: 'https://tamle.example.edu/' }),
    row('suffix', { profileUrl: 'https://notgithub.io/' }),
    row('secondary', { websiteUrl: site, profileUrl: 'https://example.org/bio' }),
  ]);
  assert.deepEqual(result.queues.profileSourceReview, [
    'academic',
    'award',
    'id',
    'name',
    'person',
  ]);
  assert.deepEqual(result.queues.unconfirmed, ['reviewed']);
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

test('translated labels flag active employers while retaining distinct training counts', () => {
  for (const [institution, employer] of [
    ['University of Orléans', 'Université d’Orléans'],
    ['Aix-Marseille University', 'Aix-Marseille Université'],
    ['Université Paris-Saclay', 'Paris-Saclay University'],
    ['University of Lorraine', 'Université de Lorraine'],
    ['Heidelberg University', 'Universität Heidelberg'],
    ['University of Trento', 'Università degli Studi di Trento'],
    ['University of Barcelona', 'Universidad de Barcelona'],
  ]) {
    const rows = Array.from({ length: 5 }, (_, i) =>
      row(String(i), { university: employer, phdInstitution: institution }),
    );
    rows.push(row('retired', { university: employer, track: 'Emeritus' }));
    const report = feederAudit(rows);
    assert.deepEqual(report.possibleVariants, [{ institution, employer, active: 5 }]);
    assert.deepEqual(report.targets, [
      { institution, people: 5, mentions: 5, active: 0, employed: 0 },
    ]);
  }
});

test('translation checks retain campus qualifiers and do not reorder English names', () => {
  const rows = Array.from({ length: 5 }, (_, i) =>
    row(String(i), {
      university: 'Washington University',
      phdInstitution: 'University of Washington',
      msInstitution: 'Sorbonne University',
    }),
  );
  rows.push(row('other', { university: 'Université Sorbonne Paris Nord' }));
  assert.deepEqual(feederAudit(rows).possibleVariants, []);
});

test('pre-ID comparisons use name and institution or a corroborated profile URL, never row order', () => {
  const first = [
    row('a', { name: 'Minh Q. Le', profileUrl: 'https://example.edu/minh/' }),
    row('b', { name: 'Anh Dao', profileUrl: 'https://example.edu/anh' }),
    row('c', { name: 'Vu Pham', profileUrl: 'https://example.edu/vu' }),
  ];
  const legacy = [
    { ...first[1], id: undefined, profileUrl: 'https://old.example.edu/dao' },
    { ...first[0], id: undefined, name: 'Minh Le', profileUrl: 'http://www.example.edu/minh' },
    { ...first[2], id: undefined, university: 'Former University' },
    { ...first[0], id: undefined, name: 'Unrelated Name' },
  ];
  const result = historicalRoster(legacy, first);
  assert.deepEqual(
    result.rows.map((p) => p.id),
    ['b', 'a', 'c'],
  );
  assert.deepEqual(result.unmatched, [{ name: 'Unrelated Name', university: 'Other University' }]);
  assert.ok(legacy.every((p) => p.id === undefined));
  assert.deepEqual(historicalRoster([row('preserved')], []).rows, [row('preserved')]);
});

test('the legacy crosswalk refuses ties and many-to-one matches on either side', () => {
  const legacy = { ...row('a'), id: undefined };
  const a = row('a');
  assert.equal(historicalRoster([legacy], [a, row('b')]).unmatched.length, 1);
  assert.equal(historicalRoster([legacy, legacy], [a]).unmatched.length, 2);
  assert.equal(historicalRoster([{ ...legacy, university: 'Different' }], [a]).unmatched.length, 1);
  const alternate = { ...row('b'), university: 'Different', profileUrl: 'https://example.org/b' };
  assert.equal(
    historicalRoster([{ ...legacy, profileUrl: alternate.profileUrl }], [a, alternate]).rows.length,
    0,
  );
});

test('school reviews flag a retained employer match at import even if the faculty member moved', () => {
  const before = ['move', 'same', 'gone', 'clear', 'edit', 'old'].map((id) =>
    row(id, {
      msInstitution: id === 'old' ? 'Other University' : undefined,
    }),
  );
  const after = [...before, row('fresh')].map((p) => ({
    ...p,
    msInstitution: p.id === 'same' ? 'New University' : 'Other University',
  }));
  const current = after
    .filter((p) => p.id !== 'gone')
    .map((p) => ({
      ...p,
      university: 'New University',
      msInstitution:
        p.id === 'clear' ? undefined : p.id === 'edit' ? 'Corrected University' : p.msInstitution,
    }));
  assert.deepEqual(schoolCohort(before, after, current, 'msInstitution'), {
    changed: 5,
    absent: 1,
    removed: 1,
    different: 1,
    retained: ['move', 'same'],
    matchedEmployerAtImport: ['move'],
  });
});

test('advisor leads retain namesakes, ignore inferred spellings and omit self matches', () => {
  const rows = [
    row('s', { name: 'Anh Do', phdAdvisors: ['Tin Nguyen', 'Lê Hà', 'Anh Do', 'Lam', 'Mai Bui'] }),
    row('b', { name: 'Tin Nguyen - University B' }),
    row('a', { name: 'Nguyễn Tín', vietnameseName: 'Nguyễn Tín' }),
    row('c', { name: 'Emily Smith', vietnameseName: 'Hà Lê' }),
    row('d', { name: 'Lam' }),
    row('e', { name: 'Amy Smith', vietnameseNameInferred: 'Bùi Mai' }),
  ];
  assert.deepEqual(advisorLeads(rows, []), [
    { student: 's', advisor: 'Tin Nguyen', candidates: ['a', 'b'] },
    { student: 's', advisor: 'Lê Hà', candidates: ['c'] },
  ]);
});

test('only a doctoral edge from an advisor candidate to this student resolves a lead', () => {
  const rows = [
    row('s', { phdAdvisors: ['Tin Nguyen'] }),
    row('a', { name: 'Tin Nguyen - School A' }),
    row('b', { name: 'Tin Nguyen - School B' }),
  ];
  const edge = { type: 'doctoral-advisor', sourceId: 'a', targetId: 's' } as const;
  assert.deepEqual(advisorLeads(rows, [edge]), []);
  const others = [
    { ...edge, type: 'coauthor' },
    { ...edge, sourceId: 's', targetId: 'a' },
    { ...edge, targetId: 'b' },
  ] as const;
  assert.deepEqual(advisorLeads(rows, [...others]), advisorLeads(rows, []));
});

test('a verified advisor with a middle name explains only an unambiguous short form', () => {
  const student = row('s', { phdAdvisors: ['Son Tran', 'Mai Bui'] });
  const advisor = row('a', { name: 'Son Cao Tran' });
  const namesake = row('b', { name: 'Son Tran' });
  const rows = [student, advisor, namesake];
  const edge = { type: 'doctoral-advisor', sourceId: 'a', targetId: 's' } as const;
  const lead = [{ student: 's', advisor: 'Son Tran', candidates: ['b'] }];
  assert.deepEqual(advisorLeads(rows, []), lead);
  assert.deepEqual(advisorLeads(rows, [edge]), []);
  assert.deepEqual(advisorLeads(rows, [{ ...edge, type: 'coauthor' }]), lead);
  student.phdAdvisors = ['Son Tran', 'Son Cao Tran'];
  assert.deepEqual(advisorLeads(rows, [edge]), lead);
});
