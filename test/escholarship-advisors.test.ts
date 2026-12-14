import assert from 'node:assert/strict';
import test from 'node:test';
import { checkUCRecord, isUCItem, loadUCItems } from '../scripts/lib/escholarship-advisors.ts';

const url = 'https://escholarship.org/uc/item/2bx8fk91';
const title = 'Estimating time intervals between events in a coastal region';
const author = { name: 'Tran, Anh Minh' };
const advisor = { role: 'ADVISOR', name: 'Duarte, José' };
const coadvisor = { role: 'ADVISOR', name: "O'Hara, Jean T." };
const item = {
  id: 'ark:/13030/qt2bx8fk91',
  permalink: url,
  type: 'ETD',
  status: 'PUBLISHED',
  published: '2023-01-01',
  units: [{ id: 'uci_etd' }],
  authors: { total: 1, nodes: [author] },
  title,
  abstract: '<p>In this <i>dissertation</i>, I examine coastal data.</p>',
  contributors: { total: 2, nodes: [advisor, coadvisor] },
};
const input = {
  url,
  item,
  institution: 'University of California, Irvine',
  year: 2023,
  graduate: 'Anh Minh Tran',
  quote: "ADVISOR Duarte, José ADVISOR O'Hara, Jean T.",
  advisors: ['José Duarte', "Jean T. O'Hara"],
};

test('UC advisor evidence checks all names, accents and role fields in catalog order', () => {
  assert.equal(checkUCRecord(input), null);
  assert.ok(checkUCRecord({ ...input, quote: 'ADVISOR Duarte, José' }));
  assert.ok(checkUCRecord({ ...input, advisors: [...input.advisors].reverse() }));
  assert.ok(checkUCRecord({ ...input, advisors: ['José Duarte'] }));
  assert.ok(checkUCRecord({ ...input, advisors: ['José Duarte', 'Jean O’Hara'] }));
  for (const contributors of [
    { total: 3, nodes: [advisor, coadvisor] },
    { total: 2, nodes: [advisor] },
    { total: 2, nodes: [advisor, { ...coadvisor, role: 'EDITOR' }] },
    { total: 2, nodes: [advisor, null] },
    null,
  ])
    assert.ok(checkUCRecord({ ...input, item: { ...item, contributors } }));
});

test('UC rejects another author, campus, year, publication type or item', () => {
  for (const delta of [
    { url: url.replace('2bx8', '8bx2') },
    { url: `${url}?id=other` },
    { graduate: 'Anh Vu' },
    { graduate: 'Tran Anh Minh' },
    { institution: 'University of California, Berkeley' },
    { year: 2024 },
    { year: undefined },
  ])
    assert.ok(checkUCRecord({ ...input, ...delta }));
  for (const delta of [
    { id: 'ark:/13030/qt00000000' },
    { permalink: 'https://example.org/' },
    { type: 'ARTICLE' },
    { status: 'WITHDRAWN' },
    { published: null },
    { authors: { total: 2, nodes: [author] } },
    { authors: { total: 1, nodes: [{ name: 'Tran, Lan' }] } },
    { units: [{ id: 'uci_etd' }, { id: 'ucsd_etd' }] },
    { units: [{ id: 'uci' }] },
  ])
    assert.ok(checkUCRecord({ ...input, item: { ...item, ...delta } }));
});

test('UC requires doctoral evidence even at the same campus in the same year', () => {
  const thesis = { ...item, abstract: 'This thesis uses coastal data.' };
  const r = { ...input, item: thesis };
  assert.ok(checkUCRecord(r));
  for (const abstract of [
    "This master's thesis cites my dissertation.",
    '<template>This dissertation examines</template>',
    'The title appears on the dissertation committee page.',
  ])
    assert.ok(checkUCRecord({ ...r, item: { ...item, abstract } }));
  for (const degreeText of [
    `Tran, Anh Minh. PhD. Conference paper: ${title}`,
    `A. Tran. Master's thesis: ${title}`,
    `A. Tran. Dissertation title: ${title.replace('coastal', 'mountain')}`,
    `A. Nguyen. Dissertation title: ${title}`,
  ])
    assert.ok(checkUCRecord({ ...r, degreeText }));
  for (const degreeText of [
    `Tran, Anh Minh. PhD, 2023. Dissertation title: ${title}`,
    `Tran, A. (2023) ${title}. [Doctoral dissertation]`,
    `${title} by Anh Minh Tran A dissertation submitted to the university`,
  ])
    assert.equal(checkUCRecord({ ...r, degreeText }), null);
});

test('UC rejects a graduate as advisor and repeated advisors even if quoted exactly', () => {
  for (const [name, display] of [
    ['Tran, Anh Minh', 'Anh Minh Tran'],
    ['Duarte, José', 'José Duarte'],
  ]) {
    const contributors = { total: 2, nodes: [advisor, { role: 'ADVISOR', name }] };
    const why = checkUCRecord({
      ...input,
      item: { ...item, contributors },
      advisors: ['José Duarte', display],
      quote: `ADVISOR Duarte, José ADVISOR ${name}`,
    });
    assert.match(why ?? '', /duplicate or self/);
  }
});

test('UC fetches only canonical item identifiers in a single public read request', async () => {
  const other = url.replace('2bx8', '8bx2');
  let calls = 0;
  const response = await loadUCItems(
    [url, other, url, `${url}/extra`, 'https://example.org/'],
    async (endpoint, options) => {
      calls++;
      assert.equal(endpoint, 'https://escholarship.org/graphql');
      assert.equal(options?.redirect, 'error');
      const { query } = JSON.parse(String(options?.body));
      assert.match(query, /r0:item\(id:"ark:\/13030\/qt2bx8fk91"\)/);
      assert.match(query, /r1:item\(id:"ark:\/13030\/qt8bx2fk91"\)/);
      assert.doesNotMatch(query, /r2:|extra|example|mutation/);
      return Response.json({ data: { r0: item, r1: null } });
    },
  );
  assert.equal(calls, 1);
  assert.deepEqual(response.get(url), item);
  assert.equal(response.get(other), null);
  assert.equal(isUCItem(url.replace('.org', '.org.example')), false);
});

test('UC stops on partial, failed or throttled responses', async () => {
  for (const r of [
    Response.json({ data: {} }),
    Response.json({ errors: [{ message: 'failed' }], data: { r0: item } }),
    new Response(null, { status: 429 }),
  ])
    await assert.rejects(
      loadUCItems([url], async () => r),
      /eScholarship/,
    );
});
