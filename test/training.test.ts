import assert from 'node:assert/strict';
import test from 'node:test';
import { feederAudit } from '../scripts/lib/discovery.ts';
import {
  degreeInstitutions,
  institutionNames,
  trainingInstitutions,
  vietnameseAlmaMaters,
} from '../src/alma-mater.ts';
import {
  buildPhdToFacultyPairings,
  buildRosterHtmlInventory,
  buildTopPhdInstitutions,
  buildTopUndergradInstitutions,
  filterRoster,
  MIN_ROSTER_HUB_SIZE,
  uniquePhdInstitutions,
  uniqueUndergradInstitutions,
  type RosterEntry,
} from '../src/data.ts';
import { renderFunFacts } from '../src/insights.ts';
import { formatEducationDetails } from '../src/render.ts';
import { validateInstitutionFormat } from '../src/validation-rules.ts';

const hanoi = 'Hanoi University of Science and Technology';
const sample: RosterEntry = {
  id: 'vp-0001',
  name: 'Test Person',
  university: 'Current Employer',
  country: 'Canada',
  undergradInstitution: 'Wellesley College; Hanoi University of Technology',
  msInstitution: 'Hanoi University of Science and Technology; Example College',
  mdInstitution: 'Medical School',
  phdInstitution: 'Western University; Example College; Western University',
  postdocInstitution: 'Example College; External Institute',
  phdYear: 2011,
};

test('explicit school lists keep campus names, conjunctions and recorded order', () => {
  assert.deepEqual(institutionNames(undefined), []);
  assert.deepEqual(institutionNames('   ;  '), []);
  assert.deepEqual(
    institutionNames(
      `  Hanoi University of Technology ; University of California, Davis; ${hanoi}`,
    ),
    [hanoi, 'University of California, Davis'],
  );
  const label = 'National University of Science and Technology / Main Campus';
  assert.deepEqual(institutionNames(label), [label]);
  assert.match(
    validateInstitutionFormat('Example College; Ph.D. in Physics', 'phdInstitution') ?? '',
    /degree prefix/,
  );
  assert.equal(
    validateInstitutionFormat('Example College; Western University', 'phdInstitution'),
    null,
  );
});

test('degree data excludes postdocs and training counts each distinct school once per scholar', () => {
  const institutions = [
    'Wellesley College',
    hanoi,
    'Example College',
    'Western University',
    'Medical School',
  ];
  assert.deepEqual(degreeInstitutions(sample), institutions);
  assert.deepEqual(trainingInstitutions(sample), [...institutions, 'External Institute']);
  assert.deepEqual(vietnameseAlmaMaters(sample), [hanoi]);
  const lines = formatEducationDetails(sample, { fullLabels: true });
  assert.ok(lines.includes('PhD: Western Univ.; Example College, 2011'));
  assert.ok(lines.includes('Postdoctoral training: Example College; External Institute'));
});

test('joint degrees appear separately in suggestions, leaderboards and country pairings', () => {
  const people = [
    sample,
    { ...sample, id: 'vp-0002', phdInstitution: 'Western University', undergradInstitution: hanoi },
  ];
  assert.deepEqual(uniquePhdInstitutions(people), ['Example College', 'Western University']);
  assert.deepEqual(uniqueUndergradInstitutions(people), [hanoi, 'Wellesley College']);
  assert.deepEqual(buildTopPhdInstitutions(people), [
    ['Western University', 2],
    ['Example College', 1],
  ]);
  assert.deepEqual(buildTopUndergradInstitutions(people), [
    [hanoi, 2],
    ['Wellesley College', 1],
  ]);
  assert.deepEqual(buildPhdToFacultyPairings(people), [
    ['Western University', 'Canada', 2],
    ['Example College', 'Canada', 1],
  ]);
});

test('school queries resolve acronyms within a list and keep phrase boundaries', () => {
  for (const searchScope of ['all', 'trained', 'undergrad']) {
    assert.equal(filterRoster([sample], { searchScope, query: 'HUST' }).length, 1, searchScope);
    assert.equal(
      filterRoster([sample], { searchScope, query: 'Bách khoa Hà Nội' }).length,
      1,
      searchScope,
    );
  }
  assert.equal(
    filterRoster([sample], { searchScope: 'trained', query: 'Medical School' }).length,
    1,
  );
  assert.equal(
    filterRoster([sample], { searchScope: 'phd', query: 'University Example' }).length,
    0,
  );
  assert.equal(filterRoster([sample], { phdInstitution: 'Example College' }).length, 1);
  assert.equal(filterRoster([sample], { phdInstitution: 'University; Example' }).length, 0);
});

test('the alumni inventory and insight table count people across stages', () => {
  const people = Array.from({ length: MIN_ROSTER_HUB_SIZE }, (_, i) => ({
    ...sample,
    id: `person-${i}`,
  }));
  assert.equal(buildRosterHtmlInventory(people.slice(1)).alumni, 0);
  assert.equal(buildRosterHtmlInventory(people).alumni, 1);
  const html = renderFunFacts(people);
  assert.ok(html.includes(`data-search="${hanoi}" data-scope="trained"`));
  assert.ok(!html.includes(`data-search="${sample.msInstitution}"`));
});

test('a joint Vietnamese school does not hide a discovery lead at another institution', () => {
  const people = Array.from({ length: 5 }, (_, i) => ({ ...sample, id: `person-${i}` }));
  const { targets } = feederAudit(people);
  const training = targets.find((g) => g.institution === 'Example College');
  assert.equal(training?.people, 5);
  assert.equal(training?.mentions, 15);
  assert.ok(!targets.some((g) => g.institution.includes(';') || g.institution === hanoi));
  assert.equal(feederAudit(people.slice(1)).targets.length, 0);
});
