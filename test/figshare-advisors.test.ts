import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFigshareRecord as check } from '../scripts/lib/figshare-advisors.ts';

const url = 'https://api.figshare.com/v2/articles/1234567';
const page = 'https://kilthub.cmu.edu/articles/thesis/Test_record/1234567';
const cmu = {
  Date: '2022-05-01',
  'Degree Type': ['Dissertation'],
  'Degree Name': ['Doctor of Philosophy (PhD)'],
  'Advisor(s)': 'Ann Jones\nMinh Lê',
};
const monash = {
  'Year of Award': '2022',
  Course: 'Doctor of Philosophy',
  'Degree Type': 'DOCTORATE',
  'Principal supervisor': 'Ann Jones',
  'Additional supervisor 1': 'Minh Lê',
  'Additional supervisor 2': '',
  'Additional supervisor 3': '',
  'Additional supervisor 4': '',
};
const fields = (obj: Record<string, unknown>) =>
  Object.entries(obj).map(([name, value]) => ({ name, value }));
const json = {
  id: 1234567,
  version: 1,
  url,
  url_public_api: url,
  is_public: true,
  status: 'public',
  is_confidential: false,
  is_embargoed: false,
  defined_type: 8,
  defined_type_name: 'thesis',
  title: 'Test record',
  url_public_html: page,
  figshare_url: page,
  doi: '10.1184/R1/1234567.v1',
  authors: [{ full_name: 'Trần, Linh Thi' }],
  custom_fields: fields(cmu),
};
const entry = {
  url,
  responseUrl: url,
  json,
  graduate: 'Linh Tran',
  year: 2022,
  institution: 'Carnegie Mellon University',
  advisors: ['Ann Jones', 'Minh Le'],
  quote: 'Advisor(s) Ann Jones Minh Lê',
};
const mPage = page.replace('kilthub.cmu.edu', 'bridges.monash.edu');
const mEntry = {
  ...entry,
  institution: 'Monash University',
  quote: 'Principal supervisor Ann Jones Additional supervisor 1 Minh Lê',
  json: {
    ...json,
    url_public_html: mPage,
    figshare_url: mPage,
    doi: '10.26180/1234567.v1',
    custom_fields: fields(monash),
  },
};

test('Figshare verifies an exact public API item, institutional page and DOI', () => {
  assert.equal(check(entry), null);
  assert.equal(check(mEntry), null);
  for (const change of [
    { url: `${url}?x=1` },
    { responseUrl: `${url}/versions/1` },
    { url: `${url}/files`, responseUrl: `${url}/files` },
    { institution: 'Purdue University' },
    { institution: 'Monash University' },
    { institution: undefined },
    { json: [json] },
    { json: null },
    { json: { ...json, id: 1111111 } },
    { json: { ...json, defined_type: 3 } },
    { json: { ...json, defined_type_name: 'dataset' } },
    { json: { ...json, status: 'draft' } },
    { json: { ...json, is_public: false } },
    { json: { ...json, url_public_api: page } },
    { json: { ...json, version: 2 } },
    { json: { ...json, doi: '10.26180/1234567.v1' } },
    { json: { ...json, url_public_html: mPage, figshare_url: mPage } },
    { json: { ...json, url_public_html: `${page}2`, figshare_url: `${page}2` } },
  ])
    assert.ok(check({ ...entry, ...change }));
});

test('a file-only embargo leaves the public catalog usable without accessing any files', () => {
  const restricted = {
    ...mEntry.json,
    is_confidential: true,
    is_embargoed: true,
    embargo_type: 'file',
    doi: '10.4225/03/595d78746829d',
  };
  assert.equal(check({ ...mEntry, json: restricted }), null);
  for (const changes of [
    { is_public: false },
    { is_embargoed: false },
    { embargo_type: 'article' },
    { status: 'private' },
    { doi: '10.4225/other' },
  ])
    assert.ok(check({ ...mEntry, json: { ...restricted, ...changes } }));
});

test('Figshare matches the sole graduate and degree year, ignoring upload dates', () => {
  assert.equal(check({ ...entry, json: { ...json, published_date: '2025-08-01' } }), null);
  assert.equal(check({ ...entry, year: undefined, graduate: 'Linh Thi Tran' }), null);
  for (const changes of [
    { graduate: 'Dung Tran' },
    { year: 2023 },
    { year: undefined },
    { json: { ...json, authors: [] } },
    { json: { ...json, authors: [...json.authors, ...json.authors] } },
    { json: { ...json, authors: [{ full_name: 'Linh' }] } },
  ])
    assert.ok(check({ ...entry, ...changes }));
  for (const change of [
    { 'Degree Type': ['Dissertation', 'Thesis'] },
    { 'Degree Name': ['MSc'] },
    { Course: 'Masters' },
    { Date: '2022-02-30' },
    { Date: null },
  ])
    assert.ok(check({ ...entry, json: { ...json, custom_fields: fields({ ...cmu, ...change }) } }));
  for (const change of [
    { 'Degree Type': 'MASTERS' },
    { Course: 'Master of Philosophy' },
    { 'Year of Award': '2021' },
    { 'Year of Award': null },
  ])
    assert.ok(
      check({
        ...mEntry,
        json: { ...mEntry.json, custom_fields: fields({ ...monash, ...change }) },
      }),
    );
});

test('KiltHub requires complete newline-separated names under the exact supervisor label', () => {
  for (const changes of [
    { advisors: ['Ann Jones'] },
    { advisors: [...entry.advisors].reverse() },
    { quote: 'Advisor(s) Ann Jones' },
    { json: { ...json, custom_fields: [...fields(cmu), ...fields(cmu)] } },
    { json: { ...json, custom_fields: fields({ ...cmu, 'Co-advisor': 'Tom Green' }) } },
    {
      json: {
        ...json,
        custom_fields: fields({ ...cmu, 'Advisor(s)': 'Ann Jones', 'Committee chair': 'Minh Lê' }),
      },
    },
  ])
    assert.ok(check({ ...entry, ...changes }));
  for (const name of [
    'Ann Jones and Minh Le',
    'Ann Jones; Minh Le',
    'Ann Jones, Minh Le',
    'Linh Thi Tran',
    'Principal supervisor',
    'A. B.',
    'unknown name',
  ]) {
    const one = { ...json, custom_fields: fields({ ...cmu, 'Advisor(s)': name }) };
    assert.ok(check({ ...entry, json: one, quote: `Advisor(s) ${name}`, advisors: [name] }));
  }
});

test('Monash numbered fields must be contiguous, unique and complete', () => {
  for (const change of [
    { 'Principal supervisor': '' },
    { 'Additional supervisor 1': '', 'Additional supervisor 2': 'Minh Lê' },
    { 'Additional supervisor 2': 'Rob Hill' },
    { 'Additional supervisor 4': null },
    { 'Additional supervisor 5': 'Rob Hill' },
    { 'Co-supervisor': 'Rob Hill' },
  ])
    assert.ok(
      check({
        ...mEntry,
        json: { ...mEntry.json, custom_fields: fields({ ...monash, ...change }) },
      }),
    );
  assert.ok(
    check({
      ...mEntry,
      advisors: ['Ann Jones', 'Ann Jones'],
      quote: 'Principal supervisor Ann Jones Additional supervisor 1 Ann Jones',
      json: {
        ...mEntry.json,
        custom_fields: fields({ ...monash, 'Additional supervisor 1': 'Ann Jones' }),
      },
    }),
  );
});
