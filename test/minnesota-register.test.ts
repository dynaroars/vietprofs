import assert from 'node:assert/strict';
import test from 'node:test';
import { checkMinnesotaRegister } from '../scripts/lib/minnesota-register.ts';

const url = 'https://apps.grad.umn.edu/programs/doctoral_register.aspx?p=1058000';
const headers = [
  'Name',
  'Major/Degree',
  'Confer Date',
  'Track(s)',
  'Minor(s)',
  'Advisor(s)',
  'Thesis/Project Title',
];
const cells = [
  'Tran,Linh Thi',
  'Music Ph D',
  '2013/05',
  '&nbsp;',
  'Theory',
  '<OL><LI>Jones,Ann M</LI><LI>Le,An</LI></OL>',
  'A dissertation on music',
];
const row = (values: string[]) =>
  `<tr>${values.map((s) => `<td valign="top">${s}</td>`).join('')}</tr>`;
const other = row([
  'Vo,Vinh',
  'Music Ph D',
  '2013/05',
  '',
  '',
  '<OL><LI>Doe,Jane</LI></OL>',
  'Another dissertation',
]);
const table = (body: string) =>
  `<table id="gvRegister"><tr>${headers.map((h) => `<th scope="col"><b>${h}</b></th>`).join('')}</tr>${body}</table>`;
const record = {
  url,
  responseUrl: url,
  graduate: 'Linh Tran',
  institution: 'University of Minnesota',
  year: 2013,
  advisors: ['Ann M. Jones', 'An Le'],
  quote: 'Tran,Linh Thi Music Ph D 2013/05 Theory Jones,Ann M Le,An A dissertation on music',
  html: table(row(cells) + other),
};
const verify = (changes: Partial<typeof record>) =>
  checkMinnesotaRegister({ ...record, ...changes });
test('Minnesota register binds one complete row to the institution, degree, graduate and date', () => {
  assert.equal(verify({}), null);
  assert.equal(verify({ institution: 'University of Minnesota Twin Cities' }), null);
  assert.equal(verify({ institution: 'University of Minnesota, Twin Cities' }), null);
  assert.ok(verify({ institution: 'University of Minnesota Duluth' }));
  assert.ok(verify({ institution: 'Minnesota State University' }));
  for (const changes of [
    { institution: 'Another university' },
    { responseUrl: `${url}&page=2` },
    { graduate: 'Vinh Vo' },
    { year: 2014 },
    { url: url.slice(0, -1), responseUrl: url.slice(0, -1) },
    { html: record.html.replace('Advisor(s)', 'Committee') },
    { html: table(row(cells).repeat(2)) },
    { html: table(`<!--${row(cells)}-->${other}`) },
    { html: table(row(cells.slice(0, -1))) },
    { quote: record.quote.replace(' Theory', '') },
  ])
    assert.ok(verify(changes));
  for (const [before, after] of [
    ['Ph D', 'D M A'],
    ['2013/05', '2013/13'],
    ['A dissertation on music', ''],
  ])
    assert.ok(
      verify({
        html: record.html.replace(before, after),
        quote: record.quote.replace(before, after),
      }),
    );
});
test('Minnesota register accepts only the full ordered list in the advisor column', () => {
  for (const advisors of [
    [],
    ['Ann M. Jones'],
    ['An Le', 'Ann M. Jones'],
    ['Ann M. Jones', 'Jane Doe'],
    ['Ann Jones', 'An Le'],
  ])
    assert.ok(verify({ advisors }));
  for (const [field, name] of [
    ['Jones,Ann M', 'Ann M. Jones'],
    ['Tran,Linh Thi', 'Linh Thi Tran'],
    ['Le,An and Jane Doe', 'An and Jane Doe Le'],
  ])
    assert.ok(
      verify({
        html: record.html.replace('Le,An', field),
        quote: record.quote.replace('Le,An', field),
        advisors: ['Ann M. Jones', name],
      }),
    );
  assert.ok(verify({ html: record.html.replace('<LI>Le,An</LI>', ' Le,An') }));
  assert.ok(verify({ html: record.html.replace('</td><td valign="top"><OL>', ' <OL>') }));
});
