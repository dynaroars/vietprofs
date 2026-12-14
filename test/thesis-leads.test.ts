import assert from 'node:assert/strict';
import test from 'node:test';
import { thesisLeads } from '../scripts/lib/thesis-leads.ts';

const roster = [
  {
    id: 'vp-0001',
    name: 'Ann Example',
    vietnameseName: 'Nguyễn Thu An',
    university: 'A',
    phdYear: 2011,
  },
  {
    id: 'vp-0002',
    name: 'Thu An Nguyen',
    university: 'B',
    phdYear: 2012,
    phdInstitution: 'C',
    phdAdvisors: ['Another Person'],
  },
  { id: 'vp-0003', name: 'Thu-An Nguyen', university: 'D', phdYear: 2023 },
  { id: 'vp-0004', name: 'Pham Quang Minh', university: 'E' },
  { id: 'vp-0005', name: 'Quang Pham', university: 'F' },
];
const author = { nom: 'Nguyen', prenom: 'Thu-An', idref: '12345678X' };
const director = { nom: 'Pham', prenom: 'Quang', idref: '123456789' };
const row = {
  status: 'soutenue',
  nnt: '2010ABCD1234',
  date_soutenance: '2010-10-05',
  auteur: author,
  directeurs_these: [director],
  etablissements_soutenance: [{ nom: 'Paris' }, { nom: 'Another school' }],
};
const line = (overrides: object = {}) => JSON.stringify({ ...row, ...overrides });

test('defenses use all authors and sourced aliases, retaining nearby namesakes and both schools', async () => {
  const lines = [line({ auteurs: [{ nom: 'Smith', prenom: 'John' }, author] })];
  const result = await thesisLeads(lines, roster, 2015);
  assert.equal(result.reviewOnly, true);
  assert.equal(result.authorLeads.length, 1);
  assert.deepEqual(result.authorLeads[0], {
    url: 'https://theses.fr/2010ABCD1234',
    year: 2010,
    discipline: undefined,
    institutions: ['Paris', 'Another school'],
    author: { name: 'Thu-An Nguyen', idref: author.idref },
    supervisors: [{ name: 'Quang Pham', idref: director.idref }],
    rosterIds: ['vp-0001', 'vp-0002'],
  });
  assert.deepEqual(result.supervisorLeads, []);
  assert.deepEqual((await thesisLeads(lines, [roster[1]], 2000)).authorLeads, []);
  const inferred = {
    ...roster[0],
    vietnameseName: undefined,
    vietnameseNameInferred: 'Nguyễn Thu An',
  };
  assert.deepEqual((await thesisLeads(lines, [inferred], 2000)).authorLeads, []);
});
test('supervisor leads retain partial name collisions and distinct authority IDs, never jury members', async () => {
  const rows = [
    line({
      directeurs_these: [
        director,
        director,
        { nom: 'Le', prenom: 'Jean' },
        { nom: 'Inconnu', prenom: '' },
        author,
        { ...author, prenom: 'Other' },
      ],
      membres_jury: [{ nom: 'Tran', prenom: 'Minh' }],
    }),
    line({ nnt: '2017ABCD0001', date_soutenance: '2017-03-03' }),
    line({
      nnt: '2017ABCD0002',
      date_soutenance: '2017-03-04',
      directeurs_these: [{ ...director, idref: '987654321' }],
    }),
  ];
  const result = await thesisLeads(rows, roster, 2010);
  assert.deepEqual(
    result.authorLeads[0].supervisors.map((p) => p.name),
    ['Quang Pham', 'Jean Le'],
  );
  assert.equal(result.supervisorLeads.length, 2);
  const first = result.supervisorLeads[0];
  assert.deepEqual(first.rosterIds, ['vp-0004', 'vp-0005']);
  assert.deepEqual(
    first.theses.map((t) => t.year),
    [2017, 2010],
  );
  assert.equal(result.supervisorLeads[1].idref, '987654321');
  const anonymous = rows.map((s) => s.replaceAll(director.idref, '').replaceAll('987654321', ''));
  assert.equal((await thesisLeads(anonymous, roster, 2010)).supervisorLeads.length, 3);
});
test('count incomplete and non-defended records and reject bad archives without partial output', async () => {
  const result = await thesisLeads(
    [line({ status: 'en cours' }), line({ nnt: '../../' }), '', line({ date_soutenance: null })],
    roster,
    2015,
  );
  assert.equal(result.records, 3);
  assert.equal(result.skipped, 3);
  assert.deepEqual(result.authorLeads, []);
  assert.deepEqual(result.supervisorLeads, []);
  await assert.rejects(thesisLeads([line(), '{'], roster, 2015), /line 2/);
  await assert.rejects(thesisLeads(['[]'], roster, 2015), /ABES/);
  await assert.rejects(thesisLeads([], roster, 2015), /Empty/);
  await assert.rejects(thesisLeads([line()], roster, NaN), /year/);
});
test('distant defense dates stay in a review list even with a nearer namesake', async () => {
  const distant = { ...roster[1], phdYear: 2013, phdInstitution: 'Paris' };
  const r = await thesisLeads([line()], [roster[2], distant, roster[0]], 2020);
  assert.deepEqual(
    r.authorLeads.map((d) => d.rosterIds),
    [['vp-0001']],
  );
  assert.deepEqual(r.yearReview, [
    {
      year: 2010,
      url: 'https://theses.fr/2010ABCD1234',
      author: { name: 'Thu-An Nguyen', idref: author.idref },
      institutions: ['Paris', 'Another school'],
      discipline: undefined,
      nearbyIds: ['vp-0001'],
      outsideWindow: [
        { id: 'vp-0002', phdYear: 2013, phdInstitution: 'Paris' },
        { id: 'vp-0003', phdYear: 2023, phdInstitution: undefined },
      ],
    },
  ]);
  const only = await thesisLeads([line()], [distant], 2010);
  assert.deepEqual(only.authorLeads, []);
  assert.deepEqual(only.yearReview[0].nearbyIds, []);
  assert.equal(only.yearReview[0].outsideWindow[0].id, 'vp-0002');
  const near = await thesisLeads([line()], [roster[1], { ...roster[0], phdYear: 2008 }], 2010);
  assert.deepEqual(near.yearReview, []);
  const bad = await thesisLeads(
    [line({ date_soutenance: 2010 }), line({ date_soutenance: '2e03' })],
    [distant],
    2010,
  );
  assert.equal(bad.skipped, 2);
  assert.deepEqual(bad.yearReview, []);
});
