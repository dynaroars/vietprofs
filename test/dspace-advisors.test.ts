import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkCornellApproval,
  checkDSpaceRecord,
  checkEPFLRecord,
  checkHarvardDissertation,
} from '../scripts/lib/dspace-advisors.ts';

const id = '109334de-31cf-4cc8-a447-feb9d2c12414';
const url = `https://utoronto.scholaris.ca/server/api/core/items/${id}`;
const fields = (...values: string[]) => values.map((value, place) => ({ value, place }));
const metadata = {
  'dc.type': fields('Thesis'),
  'dc.description.degree': fields('Ph.D.'),
  'dc.contributor.author': fields('Tran, Linh Thi'),
  'dc.contributor.advisor': fields('Jones, Ann ', 'Lê, An'),
  'dc.contributor.committeeMember': fields('Green, Max'),
};
const json = { id, uuid: id, type: 'item', inArchive: true, withdrawn: false, metadata };
const entry = {
  url,
  responseUrl: url,
  json,
  graduate: 'Linh Tran',
  institution: 'University of Toronto',
  quote: 'dc.contributor.advisor Jones, Ann dc.contributor.advisor Lê, An',
  advisors: ['Ann Jones', 'An Lê'],
};
const checkMetadata = (changes: Record<string, unknown>) =>
  checkDSpaceRecord({ ...entry, json: { ...json, metadata: { ...metadata, ...changes } } });

test('DSpace requires a single archived item from the doctoral institution', () => {
  assert.equal(checkDSpaceRecord(entry), null);
  for (const changes of [
    { institution: 'Example University' },
    { institution: undefined },
    { responseUrl: `${url}?page=1` },
    { url: url.replace('utoronto.', 'www.'), responseUrl: url.replace('utoronto.', 'www.') },
    {
      url: url.replace('core/items', 'discover/search'),
      responseUrl: url.replace('core/items', 'discover/search'),
    },
    { json: { ...json, id: 'wrong' } },
    { json: { ...json, uuid: 'other' } },
    { json: { ...json, withdrawn: true } },
    { json: { ...json, inArchive: false } },
    { json: { _embedded: { items: [json] } } },
    { json: null },
  ])
    assert.ok(checkDSpaceRecord({ ...entry, ...changes }));
});
test('DSpace rejects other graduates, conflicting degrees and incomplete metadata', () => {
  assert.ok(checkDSpaceRecord({ ...entry, graduate: 'Lan Le' }));
  for (const changes of [
    { 'dc.contributor.author': fields('Tran, Linh', 'Vo, Minh') },
    { 'dc.creator': fields('Vo, Minh') },
    { 'dc.description.degree': fields('M.Sc.') },
    { 'thesis.degree.level': fields('Masters') },
    { 'dc.description.degree': [] },
    { 'dc.description.degree': [null] },
    { 'dc.type': fields('Article') },
    { 'dc.contributor.advisor': fields('Jones, Ann', 'Tran, Linh') },
    { 'dc.contributor.supervisor': fields('Lee, David') },
    { 'dc.contributor.supervisor2': fields('Lee, David') },
    { 'dc.contributor.co-advisor': fields('Lee, David') },
    { 'dc.contributor.advisor': [...metadata['dc.contributor.advisor']].reverse() },
  ])
    assert.ok(checkMetadata(changes));
});
test('Western requires the original ETD, publisher, discipline and explicit doctoral degree', () => {
  const item = url.replace('utoronto.', 'uwo.');
  const western = {
    'dc.contributor.author': metadata['dc.contributor.author'],
    'dc.contributor.advisor': metadata['dc.contributor.advisor'],
    'dc.type': fields('thesis'),
    'dc.publisher': fields('The University of Western Ontario'),
    'uwo.identifier': fields('https://ir.lib.uwo.ca/etd/1234'),
    'thesis.degree.discipline': fields('Business'),
    'thesis.degree.name': fields('Ph D'),
  };
  const check = (changes: Record<string, unknown>, institution = 'Western University') =>
    checkDSpaceRecord({
      ...entry,
      url: item,
      responseUrl: item,
      institution,
      json: { ...json, metadata: { ...western, ...changes } },
    });
  assert.equal(check({}), null);
  assert.ok(check({}, 'University of Toronto'));
  for (const changes of [
    { 'dc.type': fields('Thesis') },
    { 'dc.publisher': fields('Another University') },
    { 'uwo.identifier': fields('https://ir.lib.uwo.ca/faculty/1234') },
    { 'thesis.degree.name': fields('M Sc') },
    { 'thesis.degree.level': fields('Masters') },
    { 'thesis.degree.discipline': [] },
    { 'dc.contributor.advisor': fields('Jones, Ann') },
  ])
    assert.ok(check(changes));
});

test('Toronto accepts a doctoral thesis with a supplementary video only on the same item', () => {
  const media = { 'dc.type': fields('Thesis', 'Video'), 'dc.description.degree': fields('PhD') };
  assert.equal(checkMetadata(media), null);
  for (const changes of [
    { 'dc.type': fields('Video') },
    { 'dc.type': fields('Video', 'Thesis') },
    { 'dc.type': fields('Thesis', 'Article') },
    { 'dc.type': fields('Thesis', 'Video', 'Thesis') },
    { 'dc.description.degree': fields('M.Sc.') },
    { 'thesis.degree.level': fields('Masters') },
    { 'dc.contributor.author': fields('Tran, Linh', 'Le, Trang') },
    { 'dc.contributor.advisor': fields('Jones, Ann') },
  ])
    assert.ok(checkMetadata({ ...media, ...changes }));
  const other = url.replace('utoronto.scholaris.ca', 'dspace.mit.edu');
  assert.ok(
    checkDSpaceRecord({
      ...entry,
      url: other,
      responseUrl: other,
      institution: 'Massachusetts Institute of Technology',
      json: { ...json, metadata: { ...metadata, ...media } },
    }),
  );
});
test('DSpace requires each labeled value and its complete matching name in source order', () => {
  for (const advisors of [
    ['Ann Jones'],
    ['An Lê', 'Ann Jones'],
    ['Ann Jones', 'Max Green'],
    ['Ann Jones', 'Le'],
    ['Ann Jones', 'Ann Jones'],
  ])
    assert.ok(checkDSpaceRecord({ ...entry, advisors }));
  for (const quote of [
    'Jones, Ann and Lê, An',
    'dc.contributor.advisor Jones, Ann',
    `${entry.quote} dc.contributor.committeeMember Green, Max`,
  ])
    assert.ok(checkDSpaceRecord({ ...entry, quote }));
});
test('DSpace rejects self-supervision, repeated names and multiple people in one field', () => {
  for (const field of ['Linh Thi Tran', 'Ann Jones', 'Binh Vu and An Le']) {
    const label = 'dc.contributor.advisor ';
    assert.ok(
      checkDSpaceRecord({
        ...entry,
        quote: `${label}Jones, Ann ${label}${field}`,
        advisors: ['Ann Jones', field],
        json: {
          ...json,
          metadata: { ...metadata, 'dc.contributor.advisor': fields('Jones, Ann', field) },
        },
      }),
    );
  }
});
test('DSpace checks the original supervisor field and local doctoral designation', () => {
  const anuUrl = url.replace('utoronto.scholaris.ca', 'openresearch-repository.anu.edu.au');
  const record = {
    ...entry,
    url: anuUrl,
    responseUrl: anuUrl,
    institution: 'Australian National University',
    advisors: ['Ann Jones'],
    quote: 'local.contributor.supervisor Jones, Ann',
    json: {
      ...json,
      metadata: {
        'dc.type': fields('Thesis (PhD)'),
        'local.type.degree': fields('Doctor of Philosophy (PhD)'),
        'dc.contributor.author': fields('Tran, Linh'),
        'local.contributor.supervisor': fields('Jones, Ann'),
      },
    },
  };
  assert.equal(checkDSpaceRecord(record), null);
  assert.ok(checkDSpaceRecord({ ...record, quote: 'dc.contributor.advisor Jones, Ann' }));
  assert.ok(
    checkDSpaceRecord({
      ...record,
      json: {
        ...record.json,
        metadata: { ...record.json.metadata, 'dc.type': fields('Thesis (Masters)') },
      },
    }),
  );
});

test('Iowa State multi-name advisor metadata can include committee members', () => {
  const source = url.replace('utoronto.scholaris.ca', 'dr.lib.iastate.edu');
  const thesis = {
    ...entry,
    institution: 'Iowa State University',
    url: source,
    responseUrl: source,
    json: {
      ...json,
      metadata: {
        ...metadata,
        'dc.type': fields('dissertation'),
        'thesis.degree.level': fields('dissertation'),
      },
    },
  };
  assert.match(checkDSpaceRecord(thesis) ?? '', /major professors/);
  assert.equal(
    checkDSpaceRecord({
      ...thesis,
      advisors: ['Ann Jones'],
      quote: 'dc.contributor.advisor Jones, Ann',
      json: {
        ...json,
        metadata: { ...thesis.json.metadata, 'dc.contributor.advisor': fields('Jones, Ann') },
      },
    }),
    null,
  );
});

test('Minnesota requires a complete doctoral catalog description and the entire advisor clause', () => {
  const source = url.replace('utoronto.scholaris.ca', 'conservancy.umn.edu');
  const sentence = 'Advisors: Ann Jones, An Lê';
  const description = (role: string) =>
    `University of Minnesota Ph.D. dissertation.August  2018. Major: Design, Housing and Apparel. ${role}. 1 computer file (PDF); xi, 132 pages.`;
  const title = 'A Study of Design';
  const page = `${title} A thesis submitted to the University of Minnesota by Linh Thi Tran in partial fulfillment of the requirements for the degree of Doctor of Philosophy Ann M. Jones and An Lê August 2018`;
  const verify = (
    role = sentence,
    advisors = entry.advisors,
    changes = {},
    quote = role,
    cover: string | undefined = advisors.length > 1 ? page : undefined,
  ) =>
    checkDSpaceRecord({
      ...entry,
      url: source,
      responseUrl: source,
      institution: 'University of Minnesota',
      quote,
      advisors,
      cover,
      json: {
        ...json,
        metadata: {
          'dc.type': fields('Thesis or Dissertation'),
          'dc.title': fields(title),
          'dc.contributor.author': metadata['dc.contributor.author'],
          'dc.description': fields(description(role)),
          ...changes,
        },
      },
    });
  assert.equal(verify(), null);
  assert.equal(verify('Advisor: Dr. Anja-Katrin Jones', ['Anja-Katrin Jones']), null);
  assert.equal(verify('Advisors: Ann M. Jones and An Lê', ['Ann M. Jones', 'An Lê']), null);
  for (const cover of [
    '',
    page.replace(title, 'A Different Title'),
    page.replace('Linh Thi Tran', 'Vinh Vo'),
    page.replace('2018', '2017'),
    page.replace('Ann M. Jones and An Lê', 'An Lê and Ann M. Jones'),
    page.replace(' and An Lê', '').concat(' Acknowledgments. Thank you, An Lê.'),
    page.replace('Ann M. Jones', 'Ann M. Jones and Jo Smith'),
  ])
    assert.ok(verify(sentence, entry.advisors, {}, sentence, cover));
  assert.ok(verify('Advisor: Ann Jones', ['Ann Jones'], {}, 'Advisor: Ann Jones', page));
  for (const changes of [
    { 'dc.type': fields('Thesis') },
    { 'dc.description.degree': fields('M.A.') },
    { 'dc.description': fields(description(sentence).replace('Ph.D.', 'M.S.')) },
    { 'dc.description': fields(description(sentence), 'Advisor: Another Person') },
    {
      'dc.description': fields('Dissertation'),
      'dc.description.abstract': fields(description(sentence)),
    },
    { 'dc.description': fields(`${description(sentence)} Co-advisor: Jane Smith.`) },
    { 'dc.contributor.advisor': fields('Jones, Ann') },
    { 'dc.contributor.supervisor2': fields('Another Person') },
  ])
    assert.ok(verify(sentence, entry.advisors, changes));
  assert.ok(verify(sentence, ['Ann Jones']));
  assert.ok(verify(sentence, ['An Lê', 'Ann Jones']));
  assert.ok(verify(sentence, entry.advisors, {}, 'Advisor: Ann Jones'));
  assert.ok(verify('Advisor: Ann Jones,', ['Ann Jones']));
  assert.ok(verify('Advisors: Ann Jones', ['Ann Jones']));
  assert.ok(verify('Advisor: Ann Jones and An Lê'));
  assert.ok(verify('Advisors: Ann Jones, Ann Jones', ['Ann Jones', 'Ann Jones']));
  assert.ok(verify('Advisor: Linh Tran', ['Linh Tran']));
  assert.ok(verify('Committee: Ann Jones, An Lê'));
});

test('Cambridge requires the awarding institution, doctoral qualification and complete supervisor list', () => {
  const source = url.replace('utoronto.scholaris.ca', 'api.repository.cam.ac.uk');
  const record = {
    'dc.type': fields('Thesis'),
    'dc.publisher.institution': fields('University of Cambridge'),
    'dc.type.qualificationlevel': fields('Doctoral'),
    'dc.type.qualificationname': fields('Doctor of Philosophy (PhD)'),
    'dc.type.qualificationtitle': fields('PhD in Engineering'),
    'dc.contributor.author': metadata['dc.contributor.author'],
    'cam.supervisor': metadata['dc.contributor.advisor'],
    'cam.supervisor.orcid': fields('Jones, Ann [0000-0000-0000-0001]'),
  };
  const check = (updates: Record<string, unknown> = {}) =>
    checkDSpaceRecord({
      ...entry,
      url: source,
      responseUrl: source,
      institution: 'University of Cambridge',
      quote: 'cam.supervisor Jones, Ann cam.supervisor Lê, An',
      json: { ...json, metadata: { ...record, ...updates } },
    });
  assert.equal(check(), null);
  assert.equal(check({ 'dc.type.qualificationtitle': fields('Doctor in Law') }), null);
  for (const changes of [
    { 'dc.type': fields('Article') },
    { 'dc.publisher.institution': fields('Cambridge College') },
    { 'dc.type.qualificationname': fields('Master of Philosophy (MPhil)') },
    { 'dc.type.qualificationlevel': fields('Masters') },
    { 'dc.type.qualificationtitle': fields('MPhil in Engineering') },
    { 'cam.supervisor': fields('Jones, Ann') },
    { 'cam.supervisor.orcid': fields('Tran, Phu [0000-0000-0000-0001]') },
    { 'cam.supervisor.orcid': fields('Jones, Ann') },
    { 'cam.supervisor2': fields('Other person') },
    { 'dc.contributor.advisor': fields('Other person') },
  ])
    assert.ok(check(changes));
  assert.ok(checkMetadata({ 'cam.supervisor': fields('Extra, Jane') }));
});

test('only Cornell PhD records can use the official special committee chair', () => {
  const source = url.replace('utoronto.scholaris.ca', 'ecommons.cornell.edu');
  const record = {
    'dc.identifier.uri': fields('https://hdl.handle.net/1813/12345'),
    'dc.type': fields('dissertation or thesis'),
    'thesis.degree.level': fields('Doctor of Philosophy'),
    'thesis.degree.discipline': fields('Government'),
    'thesis.degree.name': fields('Ph. D., Government'),
    'dc.contributor.author': metadata['dc.contributor.author'],
    'dc.contributor.chair': fields('Frank, Jason'),
    'dc.contributor.committeeMember': fields('Jones, Ann', 'Green, Max'),
  };
  const check = (
    changes: Record<string, unknown> = {},
    advisor = 'Jason Frank',
    quote = 'dc.contributor.chair Frank, Jason',
  ) =>
    checkDSpaceRecord({
      ...entry,
      url: source,
      responseUrl: source,
      institution: 'Cornell University',
      quote,
      advisors: [advisor],
      json: { ...json, metadata: { ...record, ...changes } },
    });
  assert.equal(check(), null);
  assert.equal(check({ 'thesis.degree.grantor': fields('Cornell University') }), null);
  assert.ok(check({}, 'Ann Jones', 'dc.contributor.committeeMember Jones, Ann'));
  assert.ok(check({}, 'Ann Jones'));
  for (const changes of [
    { 'dc.type': fields('Thesis') },
    { 'dc.identifier.uri': fields('https://hdl.handle.net/0000/12345') },
    { 'thesis.degree.grantor': fields('Other University') },
    { 'thesis.degree.level': fields('Masters') },
    { 'dc.description.degree': fields('MA') },
    { 'thesis.degree.discipline': fields('History') },
    { 'thesis.degree.name': fields('MA, Government') },
    { 'thesis.degree.name': fields('Ph. D., Government', 'MA, Government') },
    { 'dc.contributor.chair': [] },
    { 'dc.contributor.chair': fields('Frank, Jason', 'Jones, Ann') },
    { 'dc.contributor.coChair': fields('Jones, Ann') },
    { 'dc.contributor.advisor': fields('Jones, Ann') },
    { 'local.supervisor2': fields('Jones, Ann') },
  ])
    assert.ok(check(changes));
  const { 'dc.contributor.advisor': _, ...otherSchool } = metadata;
  assert.ok(
    checkDSpaceRecord({
      ...entry,
      json: {
        ...json,
        metadata: { ...otherSchool, 'dc.contributor.chair': fields('Frank, Jason') },
      },
      advisors: ['Jason Frank'],
      quote: 'dc.contributor.chair Frank, Jason',
    }),
  );
});

test('a legacy Cornell approval page must match the signed doctoral title page', () => {
  const url = `https://ecommons.cornell.edu/server/api/core/bitstreams/${id}/content`;
  const quote = 'Jones,Ann (Chairperson)';
  const page =
    'WORK ON CITIES by Linh Thi Tran This thesis/dissertation document has been electronically approved by the following individuals:\n' +
    quote +
    '\nRoss,Lee (Minor Member)\nGreen,Max (Minor Member)\n\f' +
    'WORK ON CITIES\nA Dissertation Presented to the Faculty of the Graduate School of Cornell University In Partial Fulfillment of the Requirements for the Degree of Doctor of Philosophy by Linh Thi Tran August 2010\f';
  const input = {
    url,
    responseUrl: url,
    graduate: 'Linh Tran',
    institution: 'Cornell University',
    quote,
    advisors: ['Ann Jones'],
    page,
  };
  assert.equal(checkCornellApproval(input), null);
  assert.equal(
    checkCornellApproval({
      ...input,
      page: page.replace('WORK ON CITIES', 'Work on Cities').replace('In Partial', 'in Partial'),
    }),
    null,
  );
  const asset =
    'https://cf003.cdn.4science.cloud/4s-assetstore-prod--cornell--ecommons/12/18/89/12345?Expires=0';
  assert.equal(checkCornellApproval({ ...input, responseUrl: asset }), null);
  for (const change of [
    { responseUrl: asset.replace('cornell--ecommons', 'university--archive') },
    { responseUrl: asset.replace('cloud/', 'cloud.example.org/') },
    { url: asset, responseUrl: asset },
    { institution: 'University of Toronto' },
    { url: `${url}?other` },
    { responseUrl: `${url}?other` },
    { url: 'https://example.org/', responseUrl: 'https://example.org/' },
    { graduate: 'Linh Pham' },
    { advisors: ['Ann Jones', 'Lee Ross'] },
    { quote: 'Ross,Lee (Minor Member)', advisors: ['Lee Ross'] },
    { page: page.replace('Doctor of Philosophy', 'Master of Arts') },
    { page: page.replace('WORK ON CITIES', 'WORK ON TOWNS') },
    { page: page.replace('Linh Thi Tran', 'Thanh Pham') },
    { page: page.replace('(Minor Member)', '(Chairperson)') },
    { page: page.replace('(Chairperson)', '(Minor Member)') + quote },
    {
      page: page.replace('Jones,Ann', 'Tran,Linh Thi'),
      quote: 'Tran,Linh Thi (Chairperson)',
      advisors: ['Linh Thi Tran'],
    },
    { page: page.replace('\f', ' ') },
  ])
    assert.ok(checkCornellApproval({ ...input, ...change }));
});

test('Griffith keeps primary and other advisors in separate ordered fields', () => {
  const item = url.replace('utoronto.scholaris.ca', 'research-repository.griffith.edu.au');
  const catalog = {
    'dc.type': fields('Griffith thesis'),
    'dc.identifier.uri': fields('https://hdl.handle.net/10072/123456'),
    'gro.thesis.degreelevel': fields('Thesis (PhD Doctorate)'),
    'gro.thesis.degreeprogram': fields('Doctor of Philosophy (PhD)'),
    'dc.contributor.author': metadata['dc.contributor.author'],
    'dc.contributor.advisor': metadata['dc.contributor.advisor'],
  };
  const secondary = 'dc.contributor.otheradvisor';
  const label = `${entry.quote} ${secondary} Smith, Kim ${secondary} Chu, Kai`;
  const check = (
    changes: Record<string, unknown>,
    advisors = entry.advisors,
    quote = entry.quote,
  ) =>
    checkDSpaceRecord({
      ...entry,
      url: item,
      responseUrl: item,
      institution: 'Griffith University',
      json: { ...json, metadata: { ...catalog, ...changes } },
      advisors,
      quote,
    });
  assert.equal(check({}), null);
  const both = { [secondary]: fields('Smith, Kim', 'Chu, Kai') };
  const names = [...entry.advisors, 'Kim Smith', 'Kai Chu'];
  assert.equal(check(both, names, label), null);
  assert.equal(
    check(
      {
        ...both,
        'gro.thesis.degreeprogram': fields('Doctor of Philosophy'),
        'dc.identifier.uri': fields('http://hdl.handle.net/10072/235'),
      },
      names,
      label,
    ),
    null,
  );
  assert.ok(check(both));
  assert.ok(check(both, names.slice(0, 3), label));
  assert.ok(check(both, names, label.replace(secondary, 'dc.contributor.advisor')));
  assert.ok(check(both, [...entry.advisors, 'Kai Chu', 'Kim Smith'], label));
  assert.ok(check({ ...both, [secondary]: [...both[secondary]].reverse() }, names, label));
  assert.ok(check({ ...both, 'dc.contributor.otheradvisor2': fields('Lee, Mai') }, names, label));
  assert.ok(
    check(
      { [secondary]: fields('Jones, Ann') },
      [...entry.advisors, 'Ann Jones'],
      `${entry.quote} ${secondary} Jones, Ann`,
    ),
  );
  assert.ok(
    check(
      { [secondary]: catalog['dc.contributor.advisor'], 'dc.contributor.advisor': [] },
      entry.advisors,
      entry.quote.replaceAll('dc.contributor.advisor', secondary),
    ),
  );
  assert.ok(check({ ...both, 'gro.thesis.supervisor': fields('Lee, Mai') }, names, label));
  assert.ok(checkMetadata(both));
  for (const changes of [
    { 'dc.type': fields('Thesis') },
    { 'dc.identifier.uri': fields('https://hdl.handle.net/123/123456') },
    { 'gro.thesis.degreelevel': fields('Thesis (Masters)') },
    { 'gro.thesis.degreeprogram': fields('Master of Philosophy') },
    { 'gro.thesis.degreeprogram': fields('Doctor of Philosophy', 'Master of Philosophy') },
    { 'gro.thesis.degreeprogram': [] },
    { 'thesis.degree.name': fields('M.Sc.') },
    { [secondary]: [] },
  ])
    assert.ok(check(changes));
});

const handle = '20.500.14299/12345';
const epflUrl = `https://infoscience.epfl.ch/handle/${handle}`;
const publication = `https://infoscience.epfl.ch/entities/publication/${id}`;
const epflMetadata = {
  ...metadata,
  'dc.type': fields('thesis::doctoral thesis'),
  'dc.title': fields("A & B's comparison"),
  'dspace.entity.type': fields('Publication'),
  'dc.publisher': fields('EPFL'),
  'epfl.thesis.number': fields('1234'),
  'dc.identifier.uri': fields(epflUrl),
  'dc.identifier.doi': fields('10.5075/epfl-thesis-1234'),
  'dc.date.issued': fields('2014'),
  'epfl.thesis.jury': fields('Green, Max'),
};
const epflItem = {
  id,
  uuid: id,
  type: 'item',
  entityType: 'Publication',
  handle,
  isArchived: true,
  isWithdrawn: false,
  isDiscoverable: true,
  metadata: epflMetadata,
};

function infoscience(...items: unknown[]) {
  const slots = items.map((data, i) => [i, { data }]);
  const state = { NGRX_STATE: { core: { 'cache/object': Object.fromEntries(slots) } } };
  const json = JSON.stringify(state)
    .replaceAll('&', '&a;')
    .replaceAll('"', '&q;')
    .replaceAll("'", '&s;');
  return `<script id="dspace-angular-state" type="application/json">${json}</script>`;
}
const epflEntry = {
  ...entry,
  institution: 'École Polytechnique Fédérale de Lausanne',
  year: 2014,
  url: epflUrl,
  responseUrl: publication,
  html: infoscience(epflItem),
};

test('Infoscience binds one archived EPFL publication to its handle and final URL', () => {
  assert.equal(checkEPFLRecord(epflEntry), null);
  assert.equal(
    checkEPFLRecord({
      ...epflEntry,
      year: 2015,
      institution: 'Swiss Federal Institute of Technology Lausanne (EPFL)',
      url: publication,
    }),
    null,
  );
  const other = { ...epflItem, id: 'other', uuid: 'other', handle: `${handle}9` };
  assert.equal(checkEPFLRecord({ ...epflEntry, html: infoscience(other, epflItem) }), null);
  for (const changes of [
    { institution: 'University of Lausanne' },
    { url: `${epflUrl}8` },
    { url },
    { responseUrl: `${publication}?foo` },
    { responseUrl: publication.replace('epfl.ch', 'example.org') },
    { html: infoscience(other) },
    { html: infoscience(epflItem, epflItem) },
    { html: epflEntry.html + epflEntry.html },
    { html: epflEntry.html.replace('&q;', 'bad') },
    { html: entry.quote },
    { year: 2017 },
    { graduate: 'Linh Pham' },
  ])
    assert.ok(checkEPFLRecord({ ...epflEntry, ...changes }));
  for (const changes of [
    { id: 'wrong' },
    { uuid: 'wrong' },
    { handle: 'wrong' },
    { entityType: 'Person' },
    { isArchived: false },
    { isWithdrawn: true },
    { isDiscoverable: false },
    { metadata: null },
  ])
    assert.ok(checkEPFLRecord({ ...epflEntry, html: infoscience({ ...epflItem, ...changes }) }));
});

test('Infoscience rejects partial citations, jury members and conflicting thesis fields', () => {
  for (const changes of [
    { advisors: ['Ann Jones'], quote: 'dc.contributor.advisor Jones, Ann' },
    { advisors: ['An Lê', 'Ann Jones'] },
    { advisors: ['Ann Jones', 'Max Green'] },
    { quote: 'dc.contributor.advisor Jones, Ann' },
  ])
    assert.ok(checkEPFLRecord({ ...epflEntry, ...changes }));
  for (const changes of [
    { 'dc.type': fields('thesis::master thesis') },
    { 'dc.publisher': fields('UNIL') },
    { 'dc.description.degree': fields('MSc') },
    { 'dc.date.issued': fields('unknown') },
    { 'epfl.thesis.number': fields('2345') },
    { 'dc.identifier.uri': fields(`${epflUrl}5`) },
    { 'dc.identifier.doi': fields('10.5075/epfl-thesis-12345') },
    { 'dc.creator': fields('Tran, Linh') },
    { 'dc.contributor.author': fields('Tran, Linh', 'Le, An') },
    { 'dc.contributor.advisor': [{ value: 'Jones, Ann', place: 1 }] },
    { 'epfl.thesis.coSupervisor': fields('Pham, Linh') },
  ]) {
    const html = infoscience({ ...epflItem, metadata: { ...epflMetadata, ...changes } });
    assert.ok(checkEPFLRecord({ ...epflEntry, html }));
  }
});

const dash = 'https://dash.harvard.edu/bitstreams/109334de-31cf-4cc8-a447-feb9d2c12414/download';
const front =
  'Essays on Care\nA dissertation presented by Lan Mai Nguyen to The Department of Economics\nin partial fulfillment of the requirements for the degree of Doctor of Philosophy in the subject of Economics\nHarvard University Cambridge, Massachusetts April 26, 2020';
const header = 'Dissertation Advisor: Professor Lee Gray';
const harvard = {
  url: dash,
  responseUrl: dash,
  graduate: 'Lan M. Nguyen - University A',
  institution: 'Harvard University',
  year: 2020,
  page: `${front}\fCopyright\f${header}\n\nAuthor:\nLan Mai Nguyen\n\nEssays on Care\nAbstract\fCommittee: Lee Gray, Pat White`,
  quote: header,
  advisors: ['Lee Gray'],
};

test('Harvard uses the printed advisor block and keeps committee names out', () => {
  assert.equal(checkHarvardDissertation(harvard), null);
  const research = 'Professor Lee Gray Research Advisor';
  assert.equal(
    checkHarvardDissertation({
      ...harvard,
      page: `DASH cover\f${harvard.page.replace(header, research)}`,
      quote: research,
    }),
    null,
  );
  for (const patch of [
    { advisors: ['Lee Gray', 'Pat White'] },
    { quote: 'Committee: Lee Gray, Pat White', advisors: ['Lee Gray', 'Pat White'] },
    { page: harvard.page.replace(header, 'Reader: Professor Lee Gray') + header },
    { page: harvard.page.replace('Author:\nLan Mai Nguyen', 'Author:\nLan Minh Nguyen') },
    { page: harvard.page.replace('Essays on Care', 'Unrelated work') },
    { page: harvard.page.replace('Essays on Care\nAbstract', 'Essays on Care Delivery\nAbstract') },
    { page: harvard.page.replace('Doctor of Philosophy', 'Master of Science') },
    { year: 2019 },
    { year: undefined },
    { institution: 'Other University' },
    { graduate: 'Lan T. Nguyen' },
    { graduate: 'Mai Nguyen' },
    { graduate: 'Nguyen' },
    { responseUrl: dash.replace('109334de', '209334de') },
    { url: `${dash}?other=1` },
  ])
    assert.ok(checkHarvardDissertation({ ...harvard, ...patch }));
});

test('Harvard accepts its PDF redirect only for the original DASH bitstream', () => {
  const api = `https://dash.harvard.edu/server/api/core/bitstreams/${id}/content`;
  const pdf = `https://cf003.cdn.4science.cloud/4s-assetstore-prod--harvard--dash/cited-documents/${id}/${'d'.repeat(64)}.pdf`;
  for (const responseUrl of [api, pdf, `${pdf}?download=1`])
    assert.equal(checkHarvardDissertation({ ...harvard, url: api, responseUrl }), null);
  for (const responseUrl of [
    pdf.replace('109334de', '209334de'),
    pdf.replace('harvard--dash', 'other--repo'),
    pdf.replace('4science.cloud', '4science.cloud.example'),
    pdf.replace('.pdf', '.html'),
    pdf.replace('cited-documents', 'other'),
  ])
    assert.ok(checkHarvardDissertation({ ...harvard, responseUrl }));
  assert.ok(checkHarvardDissertation({ ...harvard, url: pdf, responseUrl: pdf }));
});

test('Older DASH downloads must come from the Harvard store and keep the doctoral title checks', () => {
  const asset =
    'https://cf003.cdn.4science.cloud/4s-assetstore-prod--harvard--dash/12/34/56/123456789012345678901234567890123456789?Expires=1&Signature=example&Key-Pair-Id=example';
  const redirected = { ...harvard, responseUrl: asset };
  assert.equal(checkHarvardDissertation(redirected), null);
  for (const patch of [
    { url: asset },
    { year: 2018 },
    { graduate: 'Lan M. Tran' },
    { responseUrl: asset.replace('harvard--dash', 'cornell--ecommons') },
    { responseUrl: asset.replace('/34/', '/35/') },
    { responseUrl: asset.replace('&Signature=example', '') },
    { responseUrl: asset.split('?')[0] },
  ])
    assert.ok(checkHarvardDissertation({ ...redirected, ...patch }));
});

test('Harvard checks the complete printed list and requires reviewed spellings for a damaged PDF font', () => {
  const quote = 'Dissertation Advisors: Lee Gray, René Mačar';
  const advisors = ['Lee Gray', 'René Mačar'];
  const pair = {
    ...harvard,
    quote,
    advisors,
    page: harvard.page.replace(header, quote.replace('č', '£')),
  };
  assert.equal(checkHarvardDissertation(pair), null);
  for (const patch of [
    { advisors: [advisors[0]] },
    { advisors: [...advisors].reverse() },
    { quote: quote.replace('č', 'c'), advisors: ['Lee Gray', 'René Macar'] },
    { quote: header },
    { page: pair.page.replace('£', 's') },
    { quote: quote.replace('Advisors', 'Advisor'), page: pair.page.replace('Advisors', 'Advisor') },
  ])
    assert.ok(checkHarvardDissertation({ ...pair, ...patch }));
});

test('Temple distinguishes advisors from committee members on the individual doctoral record', () => {
  const url = `https://scholarshare.temple.edu/server/api/core/items/${id}`;
  const temple = { ...entry, url, responseUrl: url, institution: 'Temple University' };
  const record = {
    'dc.creator': fields('Tran, Linh Thi'),
    'dc.title': fields('Spatial memory in childhood'),
    'dc.identifier.uri': fields('http://hdl.handle.net/20.500.12613/10242'),
    'dc.description.department': fields('Psychology'),
    'dc.description.degree': fields('Ph.D.'),
    'dc.publisher': fields('Temple University. Libraries'),
    'dc.type': fields('Text'),
    'dc.type.genre': fields('Thesis/Dissertation'),
    'dc.relation.ispartof': fields('Theses and Dissertations'),
    'dc.contributor.advisor': fields('Jones, Ann', 'Lê, An'),
    'dc.contributor.committeemember': fields('Green, Max', 'Jones, Ann'),
  };
  const item = { ...json, handle: '20.500.12613/10242', metadata: record };
  assert.ok(checkDSpaceRecord({ ...temple, json: { ...item, handle: '20.500.12613/1' } }));
  assert.equal(checkDSpaceRecord({ ...temple, json: item }), null);
  for (const changes of [
    { 'dc.description.degree': fields('M.A.') },
    { 'dc.description.degree': [] },
    { 'dc.type.genre': fields('Article') },
    { 'dc.identifier.uri': fields('https://hdl.handle.net/123/4') },
    { 'dc.relation.ispartof': fields('Research articles') },
    { 'dc.publisher': fields('Another University') },
    { 'dc.creator': fields('Le, Linh') },
    { 'dc.contributor.author': fields('Tran, Linh Thi') },
    { 'dc.contributor.advisor': [] },
    { 'dc.contributor.chair': fields('Green, Max') },
    { 'dc.contributor.otheradvisor': fields('Green, Max') },
  ])
    assert.ok(
      checkDSpaceRecord({ ...temple, json: { ...item, metadata: { ...record, ...changes } } }),
    );
  assert.ok(checkDSpaceRecord({ ...temple, json: item, advisors: ['Ann Jones'] }));
  assert.ok(checkDSpaceRecord({ ...temple, json: item, advisors: ['Ann Jones', 'Max Green'] }));
  const { 'dc.contributor.advisor': advisors, ...noAdvisor } = record;
  assert.ok(
    checkDSpaceRecord({
      ...temple,
      json: {
        ...item,
        metadata: {
          ...noAdvisor,
          'dc.contributor.supervisor': advisors,
        },
      },
      quote: 'dc.contributor.supervisor Jones, Ann dc.contributor.supervisor Lê, An',
    }),
  );
});
