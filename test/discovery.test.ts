import assert from 'node:assert/strict';
import test from 'node:test';
import { peopleLinks, selectSeeds, weeklySlice } from '../scripts/lib/discovery.ts';
import { labPlacements } from '../scripts/lib/lab-placements.ts';

const rows = ['vp-0008', 'vp-0001', 'vp-10000', 'vp-0003'].map((id) => ({
  id,
  name: 'Test Person',
  university: 'College',
}));
test('seeds resume after a stable ID, even after retirement, and wrap once', () => {
  assert.deepEqual(
    selectSeeds(rows, 2, 'vp-0002').map((p) => p.id),
    ['vp-0003', 'vp-0008'],
  );
  assert.deepEqual(
    selectSeeds(rows, 10, 'vp-0008').map((p) => p.id),
    ['vp-10000', 'vp-0001', 'vp-0003', 'vp-0008'],
  );
  assert.deepEqual(selectSeeds(rows, 1, 'vp-10000'), [rows[1]]);
  assert.deepEqual(selectSeeds([], 30), []);
  assert.throws(() => selectSeeds(rows, 0));
  assert.throws(() => selectSeeds(rows, 2, 'bogus'));
});
test('default slice is stable during a UTC week and changes on Monday', () => {
  const first = selectSeeds(rows, 2, undefined, Date.parse('2026-12-07'));
  assert.deepEqual(
    selectSeeds([...rows].reverse(), 2, undefined, Date.parse('2026-12-13T23:59:59Z')),
    first,
  );
  assert.notDeepEqual(selectSeeds(rows, 2, undefined, Date.parse('2026-12-14')), first);
});
test('people links handle unquoted attributes and decode labels once', () => {
  const html = '<a href=/people>Team</a><a title="a > b" href=/index?x=1&amp;y=2>Alumn&#105;</a>';
  assert.deepEqual(peopleLinks(html, 'https://example.org'), [
    'https://example.org/index?x=1&y=2',
    'https://example.org/people',
  ]);
});

test('directory links prefer alumni, strip fragments and skip external or unrelated pages', () => {
  const html = `<a href="team">Group</a><a href="team#top">People</a>
 <a href="former.html"><i>Alumni</i></a><a href="/past">Former members</a>
 <a href="https://other.example/people">Team</a><a href="mailto:abc@example.com">Team</a>
 <a href="#people">People</a><a href="who">Thành viên</a>
  <script><a href="hidden">Alumni</a></script><a href="papers">Publications</a>`;
  assert.deepEqual(peopleLinks(html, 'https://example.org/lab/'), [
    'https://example.org/lab/former.html',
    'https://example.org/past',
    'https://example.org/lab/team',
    'https://example.org/lab/who',
  ]);
});

test('lab placements keep titles within rows and retain accented and hyphenated names', () => {
  const html = `<p>Hieu Nguyen, Assistant Professor</p><p>Thảo Trần, Lecturer</p>
    <p>Minh Pham, Professor</p><li>Professor <a href="profile">Linh Le</a></li>
    <tr><td>Dr. Minh-Hà Nguyễn</td><td>Senior Lecturer</td></tr>
    <li>Mai Tran</li><li>Associate Professor</li>
    <div>Thanh Nguyen, Assistant Professor and Chi Phan, Lecturer</div>
    <script>Phuc Nguyen, Professor</script>`;
  const placements = [...labPlacements(html)];
  assert.deepEqual(
    placements.map(({ name, title }) => [name, title]),
    [
      ['Hieu Nguyen', 'Assistant Professor'],
      ['Thảo Trần', 'Lecturer'],
      ['Minh Pham', 'Professor'],
      ['Linh Le', 'Professor'],
      ['Minh-Hà Nguyễn', 'Senior Lecturer'],
    ],
  );
  assert.equal(placements[0].snippet, 'Hieu Nguyen, Assistant Professor');
});

test('surname searches rotate through the entire list, including a partial final week', () => {
  const names = ['Tran', 'Nguyen', 'Do', 'Vu', 'Pham'];
  const monday = Date.parse('2026-12-14');
  const weeks = [0, 1, 2].map((week) => weeklySlice(names, 2, monday + week * 7 * 86400000));
  assert.equal(new Set(weeks.flat()).size, 5);
  assert.equal(weeks[0][0], weeks[2][1]);
  assert.deepEqual(weeklySlice([], 2), []);
  assert.equal(weeklySlice(names, 10).length, names.length);
  assert.throws(() => weeklySlice(names, 0));
});

test('Vietnamese place names in affiliations are not lab alumni', () => {
  const rows = [
    'Dat Nguyen (Ph.D. 2022, currently Assistant Professor at Ho Chi Minh City University of Technology and Education)',
    'Lecturer in the Department of Mathematics, Ho Chi Minh City University of Education',
    'Phạm Duy Khánh, Associate Professor, Hồ Chí Minh City University',
    'Lecturer in Ho Chi Minh City, Vietnam',
  ];
  assert.deepEqual(
    [...labPlacements(rows.map((s) => `<li>${s}</li>`).join(''))].map((p) => p.name),
    ['Dat Nguyen', 'Phạm Duy Khánh'],
  );
});

test('the coauthors report keeps shared papers separate from author search results', async (t) => {
  const { mkdtemp, mkdir, readFile, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const dir = await mkdtemp(join(tmpdir(), 'discovery-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'public'));
  await mkdir(join(dir, 'maintenance'));
  await writeFile(join(dir, 'public/data.json'), JSON.stringify(rows.slice(0, 1)));
  await writeFile(join(dir, 'maintenance/retired-ids.json'), '{}');
  const script = new URL('../scripts/discover-leads.ts', import.meta.url);
  const runner = `
    import childProcess from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    const seed = {given:'Test',family:'Person'};
    const author = (given) => ({given,family:'Nguyen', affiliation:[{name:'Example University'}]});
    childProcess.execFile = (file,args,done) => {
      if (file !== 'curl' || !args.at(-1).startsWith('https://api.crossref.org/')) throw new Error();
      const items = [{DOI:'10.123/a',author:[seed,author('Linh')]},{author:[author('Minh')]}];
      done(null,{stdout:JSON.stringify({message:{items}})});
    };
    syncBuiltinESMExports();
    globalThis.fetch = async url => {
      if (url.hostname !== 'api.openalex.org') return new Response(null,{status:404});
      return Response.json({results:[{id:'https://openalex.org/A123',display_name:'Hieu Pham',
        works_count:43,cited_by_count:76,
        last_known_institutions:[{display_name:'Example College',country_code:'US'}]}]});
    };
    process.argv = ['node','discover-leads','--mode=coauthors','--limit=1','--api-key=test-secret'];
    await import(${JSON.stringify(script.href)});
  `;
  const run = spawnSync(process.execPath, ['--input-type=module'], {
    input: runner,
    cwd: dir,
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(run.status, 0, run.stderr);
  const json = await readFile(join(dir, 'maintenance/discovery-leads.json'), 'utf8');
  assert.doesNotMatch(json, /test-secret/);
  const report = JSON.parse(json);
  assert.deepEqual(report.failedSeeds, []);
  assert.equal(report.authorSearches.length, 1);
  assert.deepEqual(report.summary.byChannel, { 'crossref-coauthor': 1, 'openalex-author': 1 });
  assert.deepEqual(
    report.newCandidateLeads.map((l: { name: string; sourceUrl: string }) => [l.name, l.sourceUrl]),
    [
      ['Linh Nguyen', 'https://doi.org/10.123/a'],
      ['Hieu Pham', 'https://openalex.org/A123'],
    ],
  );
});
