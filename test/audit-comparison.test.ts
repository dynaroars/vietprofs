import assert from 'node:assert/strict';
import test from 'node:test';
import { compareCoverage } from '../scripts/lib/audit-comparison.ts';
import type { RosterEntry } from '../src/data.ts';

function row(id: string, fields: Partial<RosterEntry> = {}): RosterEntry {
  return {
    id,
    name: 'Test Person',
    university: 'University A',
    department: 'Mathematics',
    profileUrl: `https://example.edu/${id}`,
    phdInstitution: 'University B',
    phdYear: 2015,
    track: 'Tenure-line',
    ...fields,
  };
}

test('industry comparisons match the earlier employer and count absent IDs separately', () => {
  const company = {
    confirmed: false,
    institutionType: 'Corporate research lab',
    track: 'Industry Research',
  };
  const before = [
    row('a', { ...company, profileUrl: 'https://www.linkedin.com/in/test' }),
    row('b', company),
    row('other', { ...company, university: 'University D' }),
    row('former', { ...company, track: 'Deceased' }),
    row('confirmed', { ...company, confirmed: undefined }),
    row('academic', { confirmed: false }),
  ];
  const after = [{ ...before[0], university: 'Employer C', confirmed: undefined }];
  const { pairs, withLink, withoutLink } = compareCoverage(before, after).industryLinkedIn;
  assert.deepEqual(pairs, [['a', 'b']]);
  assert.deepEqual(withLink.confirmationFlagCleared, ['a']);
  assert.deepEqual(withLink.employerChanged, ['a']);
  assert.deepEqual(withoutLink.absent, ['b']);
  assert.deepEqual(withoutLink.confirmationFlagCleared, []);
});

test('source reviews distinguish changes to the primary URL and confirmation status', () => {
  const site = { profileUrl: 'https://sites.google.com/view/example' };
  const before = [row('bio', site), row('flag', site), row('missing', site), row('other')];
  const after = [row('bio'), row('flag', { ...site, confirmed: false }), row('other', site)];
  const result = compareCoverage(before, after).queues.profileSourceReview;
  assert.equal(result.count, 3);
  assert.deepEqual(result.absent, ['missing']);
  assert.deepEqual(result.profileChanged, ['bio']);
  assert.deepEqual(result.confirmationFlagAdded, ['flag']);
  assert.deepEqual(result.confirmationFlagCleared, []);
});

test('advisor matching holds sector, degree school and field fixed and takes the nearest year', () => {
  const site = row('a', { websiteUrl: 'https://example.org/lab' });
  const before = [
    site,
    row('b', { phdYear: 2013 }),
    row('c', { phdYear: 2020 }),
    row('mismatch', { department: 'History' }),
    row('different', { phdInstitution: 'University C' }),
    row('industry', { institutionType: 'Corporate research lab', track: 'Industry Research' }),
    row('scholar', { scholarUrl: 'https://scholar.google.com/citations?user=123' }),
    row('another', { profileUrl: 'https://scholar.google.com/citations?user=abc' }),
    row('linkedin', { linkedinUrl: 'https://linkedin.com/in/test' }),
    row('filled', { phdAdvisors: ['Test Advisor'] }),
    row('retired', { track: 'Emeritus' }),
    row('same', { websiteUrl: 'https://www.example.edu/same/' }),
  ];
  const after = [
    { ...site, websiteUrl: undefined, phdAdvisors: ['Advisor One', 'Advisor Two'] },
    row('b', { phdYear: 2014, msInstitution: 'University D', profileUrl: 'https://example.org' }),
  ];
  const { pairs, withLink, withoutLink } = compareCoverage(before, after).advisorWebsite;
  assert.deepEqual(pairs, [['a', 'b']]);
  assert.deepEqual(withLink.advisorListAdded, ['a']);
  assert.deepEqual(withoutLink.degreeFactsAdded, ['b']);
  assert.deepEqual(withoutLink.profileChanged, ['b']);
  assert.deepEqual(compareCoverage([site, before[2]], after).advisorWebsite.pairs, [['a', 'c']]);
  assert.equal(
    compareCoverage([site, row('d', { phdYear: 2021 })], after).advisorWebsite.available,
    0,
  );
});

test('sampling is independent of ordering, uses each person once and ignores edited outcomes', () => {
  const rows = Array.from({ length: 45 }, (_, index) =>
    row(String(index), index % 2 ? { websiteUrl: 'https://example.org' } : {}),
  );
  const first = compareCoverage(rows, rows).advisorWebsite;
  const second = compareCoverage([...rows].reverse(), []).advisorWebsite;
  assert.deepEqual(first.pairs, second.pairs);
  assert.equal(first.available, 22);
  assert.equal(first.pairs.length, 20);
  assert.equal(new Set(first.pairs.flat()).size, 40);
  assert.throws(() => compareCoverage([row('')], []), /unique roster IDs/);
  assert.throws(() => compareCoverage([], [row('a'), row('a')]), /unique roster IDs/);
});

test('full queues keep their baseline membership even when a link or degree disappears', () => {
  const websiteUrl = 'https://lab.example.org';
  const before = [
    row('a', { websiteUrl }),
    row('b', { websiteUrl }),
    row('c', {
      websiteUrl,
      track: 'Deceased',
      institutionType: 'Corporate research lab',
      confirmed: false,
    }),
    row('d'),
    row('e', { websiteUrl, phdYear: undefined }),
  ];
  const after = [
    row('a', { phdYear: undefined }),
    row('b', { phdAdvisors: ['Advisor'] }),
    row('d', { websiteUrl }),
  ];
  const { queues, industryLinkedIn } = compareCoverage(before, after);
  const group = queues.missingAdvisorsWithWebsiteAndPhd;
  assert.equal(group.count, 3);
  assert.deepEqual(group.absent, ['c']);
  assert.deepEqual(group.advisorListAdded, ['b']);
  assert.equal(queues.unconfirmedIndustry.count, 1);
  assert.deepEqual(queues.unconfirmedIndustry.confirmationFlagCleared, []);
  assert.equal(industryLinkedIn.available, 0);
});

test('only numeric paging parameters count, including zero and repeated query keys', () => {
  const urls = [
    '?page=0',
    '?dept=3&offset=11',
    '?page=x&Page=4',
    '?id=17',
    '?homepage=1',
    '?page=alex',
    '?url=https%3A%2F%2Fexample.org%3Fpage%3D4',
    '#?page=2',
  ];
  const before = urls.map((url, id) =>
    row(String(id), { profileUrl: `https://example.edu/${url}` }),
  );
  const after = [row('0'), ...before.slice(1)];
  const { paginatedProfile } = compareCoverage(before, after).queues;
  assert.equal(paginatedProfile.count, 3);
  assert.deepEqual(paginatedProfile.profileChanged, ['0']);
});
