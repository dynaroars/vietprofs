import assert from 'node:assert/strict';
import test from 'node:test';
import { checkVaasaDissertation } from '../scripts/lib/vaasa-advisors.ts';

const source =
  'https://osuva.uwasa.fi/server/api/core/bitstreams/01234567-89ab-cdef-0123-456789abcdef/content';
const notice =
  'ACADEMIC DISSERTATION\nTo be presented with the permission of the University of Vaasa, for public examination on the 4th of May, 2022.';
const table =
  'Supervisors Professor Ada Smith\nUniversity of Vaasa. School of Technology.\nAssistant Professor Lee Jones\nUniversity of Vaasa. School of Technology.';
const panel =
  'Author Ha Nguyen ‘’ https://orcid.org/0000-0000-0000-0000\n' +
  table +
  '\nCustos Professor Ada Smith\nReviewers Professor Bo Jones\nOpponent Dr Lee Nguyen';
const input = {
  url: source,
  responseUrl: source,
  graduate: 'Ha Nguyen',
  institution: 'University of Vaasa',
  year: 2022,
  advisors: ['Ada Smith', 'Lee Jones'],
  quote: table,
  readPage: (page: 3 | 4) => (page === 3 ? notice : panel),
};

test('Vaasa scans require the defense, author and all supervisor rows before Custos', () => {
  assert.equal(checkVaasaDissertation(input), null);
  assert.equal(
    checkVaasaDissertation({
      ...input,
      graduate: 'Ha Nguyễn - University of Sussex',
      quote: table.replaceAll('\n', ' '),
    }),
    null,
  );
  for (const patch of [
    { graduate: 'Mai Nguyen' },
    { graduate: 'Ha Thi Nguyen' },
    { year: 2023 },
    { year: undefined },
    { institution: 'University of Helsinki' },
    { quote: table.split('\n')[0] },
    { quote: `${table} Custos Professor Ada Smith` },
    { advisors: ['Ada Smith'] },
    { advisors: ['Lee Jones', 'Ada Smith'] },
    { advisors: ['Ada Smith', 'Bo Jones'] },
    { advisors: ['Ada Smith', 'Lee Nguyen'] },
    { advisors: ['Ada Smith', 'Ada Smith'] },
    { advisors: ['Ada Smith', 'Lee Jones', 'Bo Jones'] },
  ])
    assert.ok(checkVaasaDissertation({ ...input, ...patch }));
});

test('Ambiguous tables and missing examination details remain held', () => {
  for (const invalid of [
    panel.replace('Custos', ''),
    panel.replace('Supervisors', 'Reviewers'),
    panel.replace('Lee Jones', 'Lee Joncs'),
    panel.replace('Author', 'Candidate'),
    panel.replace('Assistant Professor', 'Opponent Professor'),
    panel.replace('Author', 'Author Mai Tran\nAuthor'),
    panel.replace('School of Technology.', 'Unknown affiliation'),
  ])
    assert.ok(
      checkVaasaDissertation({ ...input, readPage: (page) => (page === 3 ? notice : invalid) }),
    );
  for (const invalid of [
    '',
    'Academic dissertation 2022',
    'Master thesis, University of Vaasa 2022',
    notice.replace('2022', '2021'),
    notice.replace('2022', '2021, deposited 2022'),
  ])
    assert.ok(
      checkVaasaDissertation({ ...input, readPage: (page) => (page === 3 ? invalid : panel) }),
    );
});

test('Reject redirects and unofficial PDFs before running OCR', () => {
  const readPage = (): never => {
    throw new Error('unexpected OCR');
  };
  for (const link of [
    `${source}?next=1`,
    source.replace('osuva.', 'elsewhere.'),
    source.replace('/core/bitstreams/', '/core/items/'),
  ]) {
    assert.ok(checkVaasaDissertation({ ...input, readPage, url: link, responseUrl: link }));
  }
  assert.ok(
    checkVaasaDissertation({ ...input, readPage, responseUrl: source.replace('abcdef', 'abcdee') }),
  );
});
