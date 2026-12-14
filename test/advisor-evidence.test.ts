import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advisorPageText,
  checkAdvisorPassage,
  checkANUPanel,
  checkThesesFrRecord,
  completeAdvisorList,
} from '../scripts/lib/advisor-evidence.ts';

test('a French dissertation can name a director and co-director with HTML accents', () => {
  const page = advisorPageText(
    '<li>Didier Maquin (Co-directeur de th&egrave;se)</li>' +
      '<li>Jos&eacute; Ragot (Directeur de th&egrave;se)</li>',
  );
  const quote = 'Didier Maquin (Co-directeur de thèse) José Ragot (Directeur de thèse)';
  assert.equal(page, quote);
  assert.equal(checkAdvisorPassage(page, quote, ['Didier Maquin', 'José Ragot']), null);
  assert.equal(
    checkAdvisorPassage(page, quote, ['Marie Luong']),
    'advisor not in quote: Marie Luong',
  );
});

test('decode visible advisor HTML once, preserving unknown references and skipping hidden text', () => {
  const hidden = ['head', 'script', 'style', 'template', 'noscript']
    .map((tag) => `<${tag}>Advisor: Ann Smith</${tag}>`)
    .join('');
  assert.equal(
    advisorPageText(
      `${hidden}<!--Advisor: Ann Smith-->&Eacute;cole&nbsp;d&rsquo;&OElig;uvres &#x110;&#7913;c &amp;eacute; &unknown; &#99999999;`,
    ),
    'École d’Œuvres Đức &eacute; &unknown;',
  );
});

test('advisor evidence must be a passage on the page, with names in that passage', () => {
  for (const label of [
    "Master's advisor",
    'Postdoctoral mentor',
    'Post-doctoral advisor',
    'Undergraduate supervisor',
  ]) {
    const wrong = [label, 'Ann Smith'].join(' ');
    assert.equal(
      checkAdvisorPassage(wrong, wrong, ['Ann Smith']),
      'quote identifies other training',
    );
  }
  const page = 'Example College. My PhD advisor was Ann Smith. I mentor Linh Tran.';
  assert.equal(
    checkAdvisorPassage(page, 'My PhD advisor was Linh Le', ['Linh Le']),
    'quote not on page',
  );
  assert.equal(
    checkAdvisorPassage(page, 'My PhD advisor was Ann Smith', ['Linh Tran']),
    'advisor not in quote: Linh Tran',
  );
  assert.equal(
    checkAdvisorPassage(page, 'My PhD advisor was Ann Smith', ['Jo Smith']),
    'advisor not in quote: Jo Smith',
  );
  const list = 'Advisors: Smith, Ann and Joe Tran';
  assert.equal(checkAdvisorPassage(list, list, ['Ann Smith', 'Joe Tran']), null);
  assert.equal(checkAdvisorPassage(list, list, ['Ann Tran']), 'advisor not in quote: Ann Tran');
  assert.equal(checkAdvisorPassage(page, 'Ann Smith', ['Ann Smith']), 'quote has no advisor cue');
  assert.equal(
    checkAdvisorPassage('Advisor: Helen Lee', 'Advisor: Helen Le', ['Helen Le']),
    'quote not on page',
  );
  assert.equal(checkAdvisorPassage(page, 'My PhD advisor was Ann Smith', ['Ann Smith']), null);
});

test('a repository may put a compound family name before a comma in its advisor field', () => {
  const quote = 'Mathematical Sciences Advisor/Mentor Van Horn-Morris, Jeremy';
  const page = `PhD. ${quote}. Committee Member Ryan, John`;
  const name = 'Jeremy Van Horn-Morris';
  assert.equal(checkAdvisorPassage(page, quote, [name]), null);
  const wrong = `advisor not in quote: ${name}`;
  assert.equal(checkAdvisorPassage(page.replace(',', ''), quote, [name]), wrong);
  assert.equal(checkAdvisorPassage(page, quote.replace(',', ''), [name]), wrong);
  const list = 'Supervisor: Jill Gray. Committee Member Van Horn-Morris, Jeremy';
  assert.equal(checkAdvisorPassage(list, list, [name]), wrong);
  const reversed = 'Advisor: de la Cruz, José A.';
  assert.equal(checkAdvisorPassage(reversed, reversed, ['José A. de la Cruz']), null);
  const longer = `${quote}son`;
  assert.equal(checkAdvisorPassage(longer, longer, [name]), wrong);
});

test('a trailing parenthesized supervisor role works in both McGill interface languages', () => {
  const quote = 'Le-Ngoc, Tho (Supervisor)';
  const name = ['Tho Le-Ngoc'];
  for (const [role, degree] of [
    ['Advisor', 'Degree'],
    ['Direction de recherche', 'Diplôme'],
  ]) {
    const page = `${role} ${quote} ${degree} Doctor of Philosophy`;
    assert.equal(checkAdvisorPassage(page, quote, name), null);
    for (const invalid of [
      page.replace(',', ''),
      page.replace('(Supervisor)', 'Supervisor'),
      page.replace('Doctor of Philosophy', 'Master of Science'),
      page.replace('Tho (Supervisor)', 'Thomas (Supervisor)'),
      page.replace('(Supervisor)', '(Member) Smith, Jane (Supervisor)'),
      page.replace('(Supervisor)', 'Supervisor Smith, Jane (Supervisor)'),
    ])
      assert.ok(checkAdvisorPassage(invalid, quote, name));
    assert.ok(checkAdvisorPassage(page, 'Le-Ngoc, Tho Supervisor', name));
  }
});

test('passage matching respects line breaks, accents, initials, non-Latin names and co-advisors', () => {
  const page = 'Bio. Ph.D. Supervisors:\nDr. Thiện-Hà Nguyễn, Prof. J. A. Silva and 李明. More.';
  const quote = 'Ph.D. Supervisors: Dr Thien Ha Nguyen, Prof J A Silva and 李明';
  assert.equal(checkAdvisorPassage(page, quote, ['Thiện-Hà Nguyễn', 'J. A. Silva', '李明']), null);
  assert.equal(checkAdvisorPassage(page, quote, ['李伟']), 'advisor not in quote: 李伟');
  assert.equal(
    checkAdvisorPassage(
      'Directrice de thèse : Hélène Duval',
      'Directrice de thèse : Hélène Duval',
      ['Hélène Duval'],
    ),
    null,
  );
});

test('French supervision requires a valid cue and distinct advisor names', () => {
  const page = 'Doctorat sous la direction du professeur François Martin et de Jo Le.';
  assert.equal(checkAdvisorPassage(page, page, ['François Martin', 'Jo Le']), null);
  assert.equal(
    checkAdvisorPassage(page, page, ['François Martin', 'Francois Martin']),
    'missing or duplicate advisor',
  );
  const masters = 'Master sous la direction du professeur Martin';
  assert.equal(
    checkAdvisorPassage(masters, masters, ['Martin']),
    'quote identifies other training',
  );
  for (const label of ['Department Chair', 'Committee chair', 'Direction du programme']) {
    const record = `${label} Ann Smith`;
    assert.equal(checkAdvisorPassage(record, record, ['Ann Smith']), 'quote has no advisor cue');
  }
});

test('German supervision accepts explicit wording and rejects other training', () => {
  const quote = 'Die Dissertation wurde unter der Betreuung von Prof. Dr. F. Noé verfasst.';
  assert.equal(checkAdvisorPassage(quote, quote, ['F. Noé']), null);
  assert.equal(checkAdvisorPassage(quote, quote, ['Frank Noé']), 'advisor not in quote: Frank Noé');
  const page = 'Promotion betreut von Ann Müller';
  assert.equal(checkAdvisorPassage(page, page, ['Ann Müller']), null);
  const office = 'Betreuung der Studierenden durch Ann Müller';
  assert.equal(checkAdvisorPassage(office, office, ['Ann Müller']), 'quote has no advisor cue');
  for (const degree of ['Masterarbeit', 'Bachelorarbeit', 'Diplomarbeit']) {
    const line = `${degree} betreut durch Ann Müller`;
    assert.equal(
      checkAdvisorPassage(line, line, ['Ann Müller']),
      'quote identifies other training',
    );
  }
});

test('explicit completion adds co-advisors in source order without losing prior names', () => {
  const current = ['Ann Louise Smith'];
  assert.deepEqual(completeAdvisorList(current, ['Bao Pham', 'Ann Smith']), [
    'Bao Pham',
    'Ann Louise Smith',
  ]);
  for (const names of [
    ['Ann Smith'],
    ['Bao Pham', 'Ann Louise'],
    ['Ann Smith', 'Ann L. Smith'],
    ['Ann Smith', 'Bao Pham', 'Bao Pham'],
  ]) {
    assert.equal(completeAdvisorList(current, names), null);
  }
  assert.deepEqual(current, ['Ann Louise Smith']);
});

test('an unsuccessful completion preserves both the advisor list and its source', async (t) => {
  const { mkdtemp, mkdir, readFile, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const dir = await mkdtemp(join(tmpdir(), 'advisor-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'public'));
  await mkdir(join(dir, 'maintenance'));
  const id = 'vp-0001';
  const roster = [{ id, name: 'Hieu Le', phdAdvisors: ['Ann Louise Smith'] }];
  const log = { people: { [id]: { outcome: 'applied', source: 'https://example.org/earlier' } } };
  const dataPath = join(dir, 'public/data.json');
  const logPath = join(dir, 'maintenance/advisor-fill.json');
  await writeFile(dataPath, JSON.stringify(roster));
  await writeFile(logPath, JSON.stringify(log));
  const quote = 'PhD supervisors: Ann Smith and Hòa Trần';
  const source = 'https://example.org/cv';
  await writeFile(
    join(dir, 'input.json'),
    JSON.stringify([{ id, found: true, advisors: ['Ann Smith', 'Hòa Trần'], quote, source }]),
  );
  const script = new URL('../scripts/advisor-fill.ts', import.meta.url);
  const run = async (html: string, ...flags: string[]) => {
    const child = spawnSync(process.execPath, ['--input-type=module'], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 10000,
      input: `
        globalThis.fetch = async () => new Response(${JSON.stringify(html)});
        process.argv = ['node','advisor-fill','--apply=input.json',...${JSON.stringify(flags)}];
        await import(${JSON.stringify(script.href)});
      `,
    });
    assert.equal(child.status, 0, child.stderr);
    return {
      rows: JSON.parse(await readFile(dataPath, 'utf8')),
      log: JSON.parse(await readFile(logPath, 'utf8')),
    };
  };
  const valid = '<p>PhD supervisors: <em>Ann Smith</em> and H&#242;a Tr&#x1ea7;n</p>';
  assert.deepEqual(await run(valid), { rows: roster, log });
  assert.deepEqual(await run(valid, '--complete', '--dry'), { rows: roster, log });
  assert.deepEqual(await run(`<!--${quote}--><p>PhD supervisors: Ann Smith</p>`, '--complete'), {
    rows: roster,
    log,
  });
  const applied = await run(valid, '--complete');
  assert.deepEqual(applied.rows[0].phdAdvisors, ['Ann Louise Smith', 'Hòa Trần']);
  assert.equal(applied.log.people[id].source, source);

  const replacement = 'https://example.edu/thesis';
  const refresh = {
    id,
    name: roster[0].name,
    found: true,
    source: replacement,
    advisors: applied.rows[0].phdAdvisors,
    quote: 'PhD supervisors: Ann Louise Smith and Hòa Trần',
  };
  await writeFile(join(dir, 'input.json'), JSON.stringify([refresh]));
  assert.deepEqual(await run(valid, '--refresh-source'), applied);
  assert.deepEqual(await run(refresh.quote, '--refresh-source', '--dry'), applied);
  const refreshed = await run(refresh.quote, '--refresh-source');
  assert.deepEqual(refreshed.rows, applied.rows);
  assert.equal(refreshed.log.people[id].source, replacement);
});

test('advisor import rejects stale identity, duplicate results and inconsistent hits before writing', async (t) => {
  const { mkdtemp, mkdir, readFile, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const dir = await mkdtemp(join(tmpdir(), 'advisor-input-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'public'));
  await mkdir(join(dir, 'maintenance'));
  const id = 'vp-0001';
  const name = 'An Le - Example University';
  const dataPath = join(dir, 'public/data.json');
  const logPath = join(dir, 'maintenance/advisor-fill.json');
  const input = join(dir, 'input.json');
  const data = JSON.stringify([{ id, name }]);
  await writeFile(dataPath, data);
  await writeFile(logPath, '{"people":{}}');
  const miss = { id, name, found: false };
  const { fileURLToPath } = await import('node:url');
  const script = new URL('../scripts/advisor-fill.ts', import.meta.url);
  for (const results of [
    [miss, miss],
    [{ ...miss, name: 'An Le - Another University' }],
    [{ ...miss, found: true, advisors: [] }],
    [{ ...miss, advisors: ['Ann Smith'] }],
    [{ id, name }],
  ]) {
    await writeFile(input, JSON.stringify(results));
    const child = spawnSync(process.execPath, [fileURLToPath(script), '--apply=input.json'], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.equal(child.status, 1, child.stderr);
    assert.match(child.stderr, /Duplicate advisor result|Roster name mismatch|Inconsistent found/);
    assert.equal(await readFile(dataPath, 'utf8'), data);
    assert.equal(await readFile(logPath, 'utf8'), '{"people":{}}');
  }
});

test('English promoter labels require a doctoral repository record and names after the label', () => {
  const quote = 'Author Thi Lan Le Promoter Robert Smith (UGent) and Zoë De Vos (UGent)';
  const record = `${quote} Organization Biology Publication type PhD Thesis Publication status published`;
  assert.equal(checkAdvisorPassage(record, quote, ['Robert Smith', 'Zoe De Vos']), null);
  assert.equal(
    checkAdvisorPassage(record, quote, ['Thi Lan Le']),
    'advisor not in quote: Thi Lan Le',
  );
  assert.equal(checkAdvisorPassage(quote, quote, ['Robert Smith']), 'quote has no advisor cue');
  const masters = record.replace('PhD', 'Master');
  assert.equal(checkAdvisorPassage(masters, quote, ['Robert Smith']), 'quote has no advisor cue');
  const title = 'Robert Smith studied gene promoter sequences';
  assert.equal(
    checkAdvisorPassage(`${title} ${record}`, title, ['Robert Smith']),
    'quote has no advisor cue',
  );
  const mismatch = quote.replace('Robert Smith', 'Bob Jones');
  assert.equal(checkAdvisorPassage(record, mismatch, ['Bob Jones']), 'quote not on page');
});

const recordUrl = 'https://theses.fr/2024EXAM1234.rdf';
const roleLabel = 'Directeur de thèse / Thesis advisor';
const person = (role: string, id: string, name: string) =>
  `<marcrel:${role}>
  <foaf:Person rdf:about="http://www.idref.fr/${id}/id">
    <foaf:name>${name}</foaf:name>
  </foaf:Person>
</marcrel:${role}>`;
const thesis = `<rdf:RDF xmlns:marcrel="http://www.loc.gov/loc.terms/relators/">
  <bibo:Thesis rdf:about="http://www.theses.fr/2024EXAM1234/id">
    ${person('aut', '000000001', 'Le, An')}
    <!--${roleLabel}-->${person('ths', '000000002', 'Le Blanc, Cécile')}
    <!--${roleLabel}-->${person('ths', '000000003', 'Nguyen, Minh')}
    <!--Committee: Other, Person-->${person('oth', '000000004', 'Other, Person')}
  </bibo:Thesis>
</rdf:RDF>`;
const catalogNames = ['Cécile Le Blanc', 'Minh Nguyen'];
const catalogQuote = `${roleLabel} Le Blanc, Cécile ${roleLabel} Nguyen, Minh`;

const example = {
  url: recordUrl,
  responseUrl: recordUrl,
  xml: thesis,
  graduate: 'An Le - Example University',
  advisors: catalogNames,
  quote: catalogQuote,
};

test('theses.fr matches the adjacent labeled MARC fields in catalog order', () => {
  const check = (names: string[], quote = catalogQuote) =>
    checkThesesFrRecord({ ...example, quote, advisors: names });
  assert.equal(check(catalogNames), null);
  assert.equal(
    checkThesesFrRecord({ ...example, graduate: 'Binh Nguyen' }),
    'thesis author does not match roster name',
  );
  assert.equal(
    checkThesesFrRecord({
      ...example,
      xml: thesis.replace('Le, An', 'Le Blanc, Cécile'),
      graduate: 'Cécile Le Blanc',
    }),
    'thesis author listed as advisor',
  );
  assert.equal(check(['Cecile Le Blanc', 'Minh Nguyen']), null);
  assert.ok(check(catalogNames.slice(0, 1)));
  assert.ok(check([...catalogNames].reverse()));
  assert.ok(check(['Cécile Le Blanc', 'Person Other']));
  assert.ok(check(['Cécile Blanc', 'Minh Nguyen']));
  assert.ok(check(catalogNames, 'Thesis advisor Le Blanc, Cécile and Nguyen, Minh'));
  assert.ok(check(catalogNames, 'Directeur de thèse / Thesis advisor Le Blanc, Cécile'));
});

test('theses.fr rejects wrong subjects, ambiguous roles and self-supervision', () => {
  for (const changed of [
    thesis.replace('2024EXAM1234', '2024EXAM1235'),
    thesis + thesis,
    thesis.replace('000000002', '000000001'),
    thesis.replace('000000003', '000000002'),
    thesis.replace('Le, An', 'Le Blanc, Cécile'),
    thesis.replace('marcrel:ths', 'marcrel:oth'),
    thesis.replace(roleLabel, 'Committee'),
    thesis.replace('</marcrel:ths>', '</marcrel:ths> <other>gap</other>'),
    thesis.replace('</bibo:Thesis>', ''),
    thesis.replace('</bibo:Thesis>', '<marcrel:ths rdf:resource="other"/></bibo:Thesis>'),
    thesis.replace('marcrel:aut', 'marcrel:oth'),
  ]) {
    assert.ok(checkThesesFrRecord({ ...example, xml: changed }));
  }
  assert.ok(
    checkThesesFrRecord({
      ...example,
      url: 'https://example.org/2024EXAM1234.rdf',
      responseUrl: 'https://example.org/2024EXAM1234.rdf',
    }),
  );
});

test('an unlinked theses.fr author requires a full byline and consistent defense dates', () => {
  const author = person('aut', '000000001', 'Le, An');
  const unlinked = author
    .replace(' rdf:about="http://www.idref.fr/000000001/id"', '')
    .replace('Le, An', 'Le, Thu An');
  const date = '<dc:date>2023</dc:date><dcterms:dateAccepted>2023-12-20</dcterms:dateAccepted>';
  const xml = thesis.replace(author, date + unlinked);
  const record = { ...example, xml, graduate: 'Thu An Le', year: 2023 };
  assert.equal(checkThesesFrRecord(record), null);
  for (const changes of [
    { graduate: 'An Le' },
    { graduate: 'Thu An My Le' },
    { graduate: 'Thu An Le Thi' },
    { graduate: 'An Thu Le' },
    { graduate: 'An Le', xml: xml.replace('Le, Thu An', 'Le, An') },
    { year: 2024 },
    { year: undefined },
    { xml: xml.replace(date, '') },
    { xml: xml.replace('2023-12-20', '2024-12-20') },
    { xml: xml.replace(date, date + date) },
    { xml: xml.replace(unlinked, unlinked + author) },
    { xml: xml.replace(unlinked, `<!--${unlinked}-->`) },
    { xml: xml.replace(date, `<!--${date}-->`) },
    { xml: xml.replace('000000003', '000000002') },
    { xml: xml.replace('Le Blanc, Cécile', 'Le, Thu An') },
    { advisors: catalogNames.slice(1) },
  ])
    assert.ok(checkThesesFrRecord({ ...record, ...changes }));
});

test('theses.fr accepts its own export only for the same thesis identifier', () => {
  const check = (url: string) => checkThesesFrRecord({ ...example, responseUrl: url });
  assert.equal(check('https://theses.fr/api/v1/export/rdf/2024EXAM1234'), null);
  assert.ok(check('https://theses.fr/api/v1/export/rdf/2024EXAM1235'));
  assert.ok(check('https://example.org/api/v1/export/rdf/2024EXAM1234'));
});

test('TeX accent extraction preserves the displayed vowel without folding plain dotless i', () => {
  const printed = 'Advisor: Vladimír Šverák';
  const extracted = 'Advisor: Vladimı\u0301r S\u030Cvera\u0301k';
  assert.equal(checkAdvisorPassage(extracted, printed, ['Vladimír Šverák']), null);
  assert.ok(checkAdvisorPassage('Advisor: Işık', 'Advisor: Işık', ['Işik']));
});

test('separate CV blocks each need their own complete doctoral role in source order', () => {
  const quotes = ['Ann Smith (M.Sc.Eng. and Ph.D. Supervisor)', 'Joe Tran (Ph.D. Co-Supervisor)'];
  const names = ['Ann Smith', 'Joe Tran'];
  const page = quotes.join(' Department of Mathematics. Office hours on Monday. ');
  assert.equal(checkAdvisorPassage(page, quotes, names), null);
  assert.ok(checkAdvisorPassage(page, quotes.slice(0, 1), names));
  assert.ok(checkAdvisorPassage(page, [...quotes].reverse(), [...names].reverse()));
  assert.ok(checkAdvisorPassage(page, quotes, [...names].reverse()));
  assert.ok(checkAdvisorPassage(page, quotes, ['Ann Smith', 'Ann Smith']));
  assert.ok(checkAdvisorPassage(quotes.join(' words '.repeat(120)), quotes, names));
  for (const text of [
    'Joe Tran',
    'Joe Tran (M.Sc. Supervisor)',
    'Joe Tran, committee member. PhD supervisor',
    'Joe Tran, PhD student',
    'Joe Tran (postdoctoral supervisor)',
  ]) {
    const wrong = [quotes[0], text];
    assert.ok(checkAdvisorPassage(wrong.join(' '), wrong, names));
  }
  const labels = ['PhD supervisor Ann Smith', 'Doctoral co-adviser Joe Tran'];
  assert.equal(checkAdvisorPassage(labels.join('\n'), labels, names), null);
  assert.ok(checkAdvisorPassage(page, labels, names));
});

test('Georgia Tech dissertation chairs require a bounded doctoral CV field', () => {
  const school = 'Georgia Institute of Technology';
  const quote = `Ph.D. Student, Operations | ${school}, Atlanta GA Dissertation Chairs: Ana Jones, An Le; Committee:`;
  const page = `${quote} Bao Vu, J. Lin`;
  const pair = ['Ana Jones', 'An Le'];
  assert.equal(checkAdvisorPassage(page, quote, pair, school), null);
  assert.ok(checkAdvisorPassage(page, quote, pair, 'Another University'));
  assert.ok(checkAdvisorPassage(page, quote, ['Ana Jones'], school));
  assert.ok(checkAdvisorPassage(page, quote, ['An Le', 'Ana Jones'], school));
  assert.ok(checkAdvisorPassage(page, quote, ['Ana Jones', 'Bao Vu'], school));
  assert.ok(checkAdvisorPassage(page, quote.split(';')[0], pair, school));
  assert.ok(checkAdvisorPassage(page, quote.replace(', An Le', ''), ['Ana Jones'], school));
  for (const invalid of [
    quote.replace('Ph.D.', 'M.S.'),
    quote.replace('Dissertation Chairs', 'Committee Chairs'),
    quote.replace(school, 'Example University'),
    quote.replace('Chairs:', 'Chair:'),
  ])
    assert.ok(checkAdvisorPassage(invalid, invalid, pair, school));
});

const anuFile =
  'https://openresearch-repository.anu.edu.au/server/api/core/bitstreams/5b60de31-696c-4b43-ba19-e3beec623c45/content';
const anuPanel = 'supervisory panel: Anne Yu, Harry Snow, and David Smith';
const anuTitle =
  'Economic growth Lan Thi Tran A thesis submitted for the degree of Doctor of Philosophy of the Australian National University';
const anuInput = {
  institution: 'Australian National University',
  graduate: 'Lan Tran',
  advisors: ['Anne Yu', 'Harry Snow', 'David Smith'],
  page: `${anuTitle} Acknowledgements I thank my ${anuPanel}. My friends also helped.`,
  url: anuFile,
  responseUrl: anuFile,
  quote: anuPanel,
};

test('ANU names a formally appointed PhD panel in the thesis front matter', () => {
  assert.equal(checkANUPanel(anuInput), null);
  const heading = 'Supervisory Panel Professor Anne Yu, Chair Dr. Harry Snow Professor David Smith';
  assert.equal(
    checkANUPanel({
      ...anuInput,
      page: `${anuTitle} ${heading} 3 Acknowledgements I thank my family.`,
      quote: heading,
    }),
    null,
  );
  const olderTitle =
    'Economics Lan Tran Submitted to the School of Economics in partial fulfillment of the requirements for the degree of Doctor of Philosophy at the Australian National University';
  assert.equal(
    checkANUPanel({
      ...anuInput,
      page: `${olderTitle} ${heading} 3 Acknowledgements I thank my family.`,
      quote: heading,
    }),
    null,
  );
  for (const quote of [
    'supervisory panel, especially Prof. Anne Yu, my principal supervisor, Prof. Harry Snow and Dr. David Smith',
    'supervisory panel, Associate Prof Anne Yu, my panel chair, Dr Harry Snow, my principal supervisor, Prof David Smith',
    'supervisory panel Dr Anne Yu, Dr Harry Snow and Dr David Smith',
  ]) {
    assert.equal(
      checkANUPanel({
        ...anuInput,
        page: `${anuTitle} I thank my ${quote} for their support.`,
        quote,
      }),
      null,
    );
  }
});
test('ANU rejects a borrowed panel, another campus, omitted members or a committee', () => {
  const incomplete = 'supervisory panel: Anne Yu, Harry Snow';
  for (const patch of [
    { responseUrl: `${anuFile}?other` },
    { url: anuFile.replace('anu.edu.au', 'example.edu') },
    {
      url: anuFile.replace('/bitstreams/', '/items/'),
      responseUrl: anuFile.replace('/bitstreams/', '/items/'),
    },
    { institution: 'Somewhere Else' },
    { graduate: 'Lan Bui' },
    { quote: incomplete, advisors: anuInput.advisors.slice(0, 2) },
    { advisors: anuInput.advisors.slice(0, 2) },
    { advisors: anuInput.advisors.slice().reverse() },
    { page: anuInput.page.replace('Doctor of Philosophy', 'Master of Philosophy') },
    { page: anuInput.page.replace('my supervisory', 'the supervisory') },
    {
      page: anuInput.page.replace(
        'thank my supervisory',
        'mention a colleague instead of my supervisory',
      ),
    },
    { page: anuInput.page.replace('thesis submitted', 'report prepared') },
    { page: anuInput.page.replace('supervisory panel', 'examination committee') },
    { page: anuInput.page.replace('supervisory panel', 'thesis committee') },
    { page: anuInput.page.repeat(2) },
    { page: `${anuTitle} I thank my ${anuPanel}, and Emily James for their advice.` },
    { page: anuInput.page.replace('I thank my ', 'I thank my former supervisor on the ') },
    {
      page: anuInput.page.replace('David Smith', 'Lan Tran'),
      quote: anuPanel.replace('David Smith', 'Lan Tran'),
      advisors: ['Anne Yu', 'Harry Snow', 'Lan Tran'],
    },
    {
      page: anuInput.page.replace('David Smith', 'Anne Yu'),
      quote: anuPanel.replace('David Smith', 'Anne Yu'),
      advisors: ['Anne Yu', 'Harry Snow', 'Anne Yu'],
    },
  ])
    assert.ok(checkANUPanel({ ...anuInput, ...patch }), JSON.stringify(patch));
});

test('Florida State accepts a dissertation director separately from committee members', () => {
  const role =
    'The members of the supervisory committee were: Giray O\u0308kten Professor Directing Dissertation';
  const page = `Doctor of Philosophy. ${role} Ann Smith University Representative. Tito Lee Committee Member.`;
  const check = (source = page, quote = role, names = ['Giray Ökten']) =>
    checkAdvisorPassage(source, quote, names, 'Florida State University');
  assert.equal(check(), null);
  assert.ok(check(page, role, ['Ann Smith']));
  assert.ok(check(page, `${role} Ann Smith`, ['Giray Ökten', 'Ann Smith']));
  assert.ok(check(page.replace('Doctor of Philosophy', 'Master of Arts')));
  assert.ok(check(page.replace('Directing Dissertation', 'Committee Member')));
  assert.ok(check(`${page} Jane Doe Professor Co-Directing Dissertation`));
  assert.ok(checkAdvisorPassage(page, role, ['Giray Ökten'], 'Other College'));
});

test('older Florida State approvals bind the director to the named graduate', () => {
  const quote =
    'The members of the committee approve the dissertation of Mai Thi Nguyen defended on June 23, 2010. Anne J. Smith Professor Directing Dissertation';
  const page = `Doctor of Philosophy. ${quote} Chris Le Committee Member.`;
  const check = (graduate?: string, advisors = ['Anne J. Smith'], source = page) =>
    checkAdvisorPassage(source, quote, advisors, 'Florida State University', graduate);
  assert.equal(check('Mai Nguyen'), null);
  assert.ok(check());
  assert.ok(check('Linh Nguyen'));
  assert.ok(check('Mai Nguyen', ['Chris Le']));
  assert.ok(check('Mai Nguyen', ['Smith']));
  assert.ok(check('Mai Nguyen', undefined, page.replace('2010', '2009')));
  assert.ok(check('Mai Nguyen', undefined, page.replace('Doctor of Philosophy', 'Master of Arts')));
  assert.ok(check('Mai Nguyen', undefined, `${page} Jane Doe Professor Co-Directing Dissertation`));
});

test('Vietnamese advisor evidence needs doctoral wording and an explicit role', () => {
  const quote =
    'Sơn bảo vệ thành công luận án tiến sĩ năm 25 tuổi. Người hướng dẫn Sơn là GS. Valery Rubakov';
  const label = 'Người hướng dẫn luận án tiến sĩ: PGS. TS. Nguyễn An';
  assert.equal(checkAdvisorPassage(quote, quote, ['Valery Rubakov']), null);
  assert.equal(checkAdvisorPassage(label, label, ['Nguyễn An']), null);
  assert.ok(checkAdvisorPassage(label, quote, ['Valery Rubakov']));
  for (const suffix of [' và TS. Mai Bùi', ', PGS. Mai Bùi', ' Minh'])
    assert.ok(checkAdvisorPassage(label + suffix, label, ['Nguyễn An']));
  assert.ok(checkAdvisorPassage(quote, quote, ['Sơn']));
  for (const wrong of [
    'Người hướng dẫn Sơn là GS. Valery Rubakov',
    quote.replace('hướng dẫn Sơn', 'hướng dẫn Minh'),
    quote.replace('luận án tiến sĩ', 'luận văn thạc sĩ'),
    quote.replace('là GS.', 'không phải là GS.'),
    'Người hướng dẫn luận án tiến sĩ: GS. Mai Bùi và GS. Valery Rubakov',
  ])
    assert.ok(checkAdvisorPassage(wrong, wrong, ['Valery Rubakov']));
});
