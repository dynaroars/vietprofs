import assert from 'node:assert/strict';
import test from 'node:test';
import { checkSupervisorCV } from '../scripts/lib/supervisor-cv.ts';

const base = {
  graduate: 'Mai T. Le - Example University',
  institution: 'Example University',
  year: 2020,
  advisors: ['Ann Smith'],
  quote: '2. Mai Le (Ph.D. 2020)',
};
const compact = `VITA – ANN SMITH
Department of Mathematics
Example University
Supervision
Ph.D. Students
1. Linh Pham (Ph.D 2019, co-advised with Jane Doe)
${base.quote}
3. Tam Tran (PhD 2021)`;

test('verify a dated PhD row in a supervisor CV, keeping each co-advisor with their graduate', () => {
  assert.equal(checkSupervisorCV({ ...base, page: compact }), null);
  assert.ok(
    checkSupervisorCV({
      ...base,
      page: compact.replace('ANN SMITH', 'Mai Le'),
      advisors: ['Mai Le'],
    }),
  );
  const quote = '1. Linh Pham (Ph.D 2019, co-advised with Jane Doe)';
  const first = { ...base, page: compact, graduate: 'Linh Pham', year: 2019, quote };
  assert.equal(checkSupervisorCV({ ...first, advisors: ['Ann Smith', 'Jane Doe'] }), null);
  assert.ok(checkSupervisorCV(first));
  assert.ok(checkSupervisorCV({ ...first, advisors: ['Jane Doe', 'Ann Smith'] }));
  assert.ok(checkSupervisorCV({ ...base, page: compact, advisors: ['Ann Smith', 'Jane Doe'] }));
});

test('reject namesakes, a broken list, other roles, unrelated CVs and partial quotes', () => {
  for (const change of [
    { year: 2019 },
    { year: undefined },
    { institution: 'Example College' },
    { graduate: 'Mai Thi Le' },
    { graduate: 'Le Mai' },
    { advisors: ['Ann Jones'] },
    { quote: 'Mai Le (Ph.D. 2020)' },
    { quote: '1. Linh Pham' },
  ])
    assert.ok(checkSupervisorCV({ ...base, page: compact, ...change }));
  for (const [before, after] of [
    ['ANN SMITH', 'ANN SMITH-JONES'],
    ['VITA', 'References'],
    ['Supervision', 'Committee membership'],
    ['Ph.D.', 'Masters'],
    ['1. Linh', '4. Linh'],
    ['1. Linh', '1. Mai Le (PhD 2014)\n2. Linh'],
    ['1. Linh Pham', '1. Mai Le'],
    ['2. Mai', 'Other roles\n2. Mai'],
    ['2. Mai Le', '2. Mai Q. Le'],
    ['3. Tam', '(Jane Doe, co-advisor)\n3. Tam'],
    ['3. Tam', 'Supervision\nPh.D. Students\n3. Tam'],
  ])
    assert.ok(checkSupervisorCV({ ...base, page: compact.replace(before, after) }), after);
});

test('a page break can separate entries, but the complete co-advisor line belongs in the quote', () => {
  const quote = '2. Mai Le, Ph.D., May 2020 (Jane Doe, co-adviser)';
  const page = `Ann Smith
Curriculum Vitae
Example University
Ph.D. Dissertations Supervised
1. Linh Pham, Ph.D., Jan. 2019
Dissertation Title: Discrete structures
Employment: Example College
\f2. Mai Le, Ph.D., May 2020
(Jane Doe, co-adviser)
Dissertation Title: Network flows
Employment: Example College`;
  const row = { ...base, page, quote, advisors: ['Ann Smith', 'Jane Doe'] };
  assert.equal(checkSupervisorCV(row), null);
  assert.ok(checkSupervisorCV({ ...row, advisors: ['Ann Smith'] }));
  assert.ok(checkSupervisorCV({ ...row, quote: quote.split(' (')[0] }));
  assert.ok(checkSupervisorCV({ ...row, advisors: ['Ann Smith', 'Janet Doe'] }));
  for (const label of ['committee chair', 'reader', 'postdoc adviser'])
    assert.ok(checkSupervisorCV({ ...row, page: page.replace('co-adviser', label) }));
});

test('a graduate school date range must end in the known year, before the examiner section', () => {
  const quote =
    'Mai Le, Graduate School of Sciences, Example University, Japan, Oct. 2017–Sep. 2020.';
  const page = `Curriculum Vitae

Ann Smith
Institute of Science, Example University.
Postdocs Adviser
Mai Le, Oct. 2020–Mar. 2022.
PhD Thesis Adviser
${quote.replace(' 2020.', '\n2020.')}
PhD Thesis (External) Examiner
Tam Tran, Graduate School of Sciences, Example University, Japan, Oct. 2017–Sep. 2020.`;
  const line = { ...base, page, quote };
  assert.equal(checkSupervisorCV(line), null);
  assert.ok(checkSupervisorCV({ ...line, year: 2017 }));
  assert.ok(
    checkSupervisorCV({
      ...line,
      page: page.replace(
        '2020.\nPhD Thesis (External)',
        '2020.\n(co-advisor Jane Doe)\nPhD Thesis (External)',
      ),
    }),
  );
  assert.ok(
    checkSupervisorCV({
      ...line,
      graduate: 'Tam Tran',
      quote: quote.replace('Mai Le', 'Tam Tran'),
    }),
  );
  assert.ok(
    checkSupervisorCV({
      ...line,
      page: page.replace('Example University, Japan', 'Other University, Japan'),
    }),
  );
  assert.ok(
    checkSupervisorCV({ ...line, page: page.replace('PhD Thesis Adviser', 'Postdocs Adviser') }),
  );
});

test('a joint doctoral placement ends before the employment and committee sections', () => {
  const quote = 'Mai Le (graduated 2020 - co-advised with Jane Doe)';
  const page = `Ann Smith
Department of Economics
School of Social Sciences
Example University
ACADEMIC POSITIONS
DOCTORAL DISSERTATION ADVISING
Main Advisor for:
Hoa Tran (co-advising with Ann Cole)
${quote}, Assistant Professor, Another
University
Committee Member for:
Huy Pham (graduated 2020 - co-advised with Jane Doe), Professor, Other College`;
  const row = { ...base, page, quote, advisors: ['Ann Smith', 'Jane Doe'] };
  assert.equal(checkSupervisorCV(row), null);
  for (const change of [
    { graduate: 'Huy Pham', quote: quote.replace('Mai Le', 'Huy Pham') },
    { year: 2019 },
    { advisors: ['Ann Smith'] },
    { advisors: ['Ann Smith', 'Ann Cole'] },
    { advisors: ['Jane Doe', 'Ann Smith'] },
    { quote: 'Mai Le (graduated 2020)' },
    { page: page.replace('ACADEMIC POSITIONS', 'REFERENCES') },
    { page: page.replace('Main Advisor for:', 'Committee Member for:') },
    { page: page.replace('Example University', 'Elsewhere') },
    { page: page.replace('Committee Member for:', '') },
    { page: page.replace(quote, `Other students:\n${quote}`) },
    { page: page.replace(quote, `${quote}, A\n${quote}`) },
    { page: page.replace('Jane Doe)', 'Jane Doe and John Smith)') },
    { page: page.replace(quote, `Mai Le (graduated 2019)\n${quote}`) },
    { page: page.replace(quote, `Committee members\n${quote}`) },
  ])
    assert.ok(checkSupervisorCV({ ...row, ...change }));
});
