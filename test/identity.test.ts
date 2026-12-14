import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { identityKey, namesMatch, nameTokens } from '../src/identity.ts';
import { rosterMatches } from '../scripts/lib/roster-matches.ts';

test('names match across order, diacritics, initials, and disambiguation suffixes', () => {
  assert.ok(
    namesMatch(
      nameTokens('Tin Nguyen - Auburn University'),
      nameTokens('Tin Nguyen - Wayne State University'),
    ),
  );
  assert.ok(namesMatch(nameTokens('Phuc Thanh Nguyen'), nameTokens('Thanh Phúc Nguyễn')));
  assert.ok(namesMatch(nameTokens('Huy T. Tran'), nameTokens('Huy Trong Tran')));
  assert.ok(!namesMatch(nameTokens('Khanh Nguyen'), nameTokens('Nguyen P. Nguyen')));
  assert.ok(namesMatch(nameTokens('Nguyen Nguyen'), nameTokens('Nguyen P. Nguyen')));
  assert.ok(!namesMatch(nameTokens('Nguyen Nguyen'), nameTokens('Tin Nguyen')));
});

test('identity URLs compare by Scholar user, LinkedIn slug, and normalized address', () => {
  assert.equal(
    identityKey('https://www.linkedin.com/in/Viet-Hoang-Nguyen-26b765b4/'),
    identityKey('https://linkedin.com/in/viet-hoang-nguyen-26b765b4'),
  );
  assert.equal(
    identityKey('https://scholar.google.com/citations?hl=en&user=abcDEF123'),
    'scholar:abcDEF123',
  );
  assert.equal(
    identityKey('https://www.di.ens.fr/~pnguyen/'),
    identityKey('http://di.ens.fr/~pnguyen'),
  );
  assert.notEqual(
    identityKey('https://faculty.uci.edu/profile/?facultyId=1'),
    identityKey('https://faculty.uci.edu/profile/?facultyId=2'),
  );
  // Malformed percent-escapes in LinkedIn URLs must not crash with URIError.
  assert.equal(identityKey('https://www.linkedin.com/in/john%2'), 'linkedin:john%2');
});

test('retired ids are recorded with a reason and never reused', () => {
  const retired = JSON.parse(readFileSync('maintenance/retired-ids.json', 'utf8')) as Record<
    string,
    { replacedBy: string | null; reason: string }
  >;
  const roster = JSON.parse(readFileSync('public/data.json', 'utf8')) as Array<{
    id: string;
  }>;
  const ids = new Set(roster.map((person) => person.id));
  assert.equal(retired['vp-1692']?.replacedBy, 'vp-0037');
  for (const [id, record] of Object.entries(retired)) {
    assert.ok(!ids.has(id), `${id} is retired but back in the roster`);
    assert.ok(record.reason.trim(), `${id} has a reason`);
  }
});

test('roster scan checks all doctoral institutions and distinguishes review leads from blockers', () => {
  const a = {
    id: 'vp-0001',
    name: 'Hoa Nguyen',
    university: 'A',
    phdInstitution: 'B; C',
    phdYear: 2012,
  };
  const b = { id: 'vp-0002', name: 'Nguyễn Thu Hoa', university: 'D', phdInstitution: 'C; B' };
  const reasons = (second: typeof b & { phdYear?: number }) =>
    rosterMatches([a, second]).map((m) => m.reason);
  assert.deepEqual(reasons(b), ['PhD']);
  assert.deepEqual(reasons({ ...b, phdYear: 2011 }), []);
  assert.deepEqual(reasons({ ...b, phdYear: 2011, university: 'A' }), ['institution']);
  assert.deepEqual(reasons({ ...b, university: 'A' }), ['institution']);
  assert.deepEqual(reasons({ ...b, phdInstitution: 'B and C' }), []);
});

test('shared department anchors and known namesakes never mask a misattributed personal account', () => {
  const first = {
    id: 'vp-0681',
    name: 'Nam Ho-Nguyen',
    university: 'Sydney',
    phdInstitution: 'Carnegie Mellon University',
    profileUrl: 'https://faculty.example.org/directory#one',
  };
  const second = {
    id: 'vp-5126',
    name: 'Nam Ho',
    university: 'Brock',
    phdInstitution: first.phdInstitution,
    profileUrl: 'https://faculty.example.org/directory#two',
  };
  assert.deepEqual(rosterMatches([first, second]), []);
  assert.deepEqual(
    rosterMatches([first, { ...second, id: 'vp-0002', name: 'A Different Person' }]),
    [],
  );
  assert.deepEqual(
    rosterMatches([first, { ...second, id: 'vp-0002' }]).map((m) => m.reason),
    ['PhD'],
  );
  const linkedinUrl = 'https://ca.linkedin.com/in/example-one/';
  const a = { ...first, profileUrl: 'https://linkedin.com/in/Example-One' };
  const b = { ...second, linkedinUrl };
  for (const pair of [
    [a, b],
    [b, a],
    [{ ...a, linkedinUrl }, b],
  ]) {
    const hits = rosterMatches(pair);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].reason, 'URL');
    assert.match(hits[0].detail, /linkedin:example-one/);
  }
  const scholarUrl = 'https://scholar.google.com/citations?user=Example-1';
  assert.equal(
    rosterMatches([
      { ...first, profileUrl: scholarUrl },
      { ...second, profileUrl: `${scholarUrl}&hl=en` },
    ]).length,
    1,
  );
});

test('roster checks normalized homepages across profile fields and across all owners', () => {
  const a = {
    id: 'a',
    name: 'Alpha',
    university: 'A',
    websiteUrl: 'http://www.example.org/person/index.htm',
  };
  const b = { id: 'b', name: 'Beta', university: 'B', profileUrl: 'https://example.org/person/' };
  const c = { ...a, id: 'c', name: 'Gamma' };
  assert.deepEqual(
    rosterMatches([a, b, c]).map((m) => [m.first.id, m.second.id]),
    [
      ['a', 'b'],
      ['a', 'c'],
      ['b', 'c'],
    ],
  );
  assert.deepEqual(rosterMatches([{ ...a, profileUrl: a.websiteUrl }]), []);
});
