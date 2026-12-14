import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyProfile } from '../scripts/lib/link-content.ts';
import { inspectRenderedPage, needsBrowser } from '../scripts/lib/render-profile.ts';

const url = 'https://experts.university.edu/123';
const page = { url, title: 'Discovery', headings: ['Nguyễn Ánh'], body: 'Department of Physics' };

test('only open empty profile responses after a successful static GET', () => {
  const empty = { field: 'profileUrl', status: 200, unverifiable: emptyProfile };
  assert.ok(needsBrowser(empty));
  for (const patch of [
    { field: 'websiteUrl' },
    { status: 403 },
    { status: 429 },
    { status: 204 },
    { unverifiable: 'Access challenge' },
    { unverifiable: 'Request timeout' },
    { unverifiable: 'Non-HTML profile. Verify manually.' },
    { unverifiable: undefined },
  ])
    assert.equal(needsBrowser({ ...empty, ...patch }), false);
});

test('rendered names must appear in visible page text, not titles or unrelated rows', () => {
  const inspect = (changes: Partial<typeof page>) =>
    inspectRenderedPage(url, 'Anh Nguyen', { ...page, ...changes });
  assert.deepEqual(inspect({}), {});
  assert.deepEqual(inspect({ headings: [], body: 'Anh Nguyen\nProfessor' }), {});
  assert.ok(inspect({ title: 'Anh Nguyen', headings: ['Mark Smout'] }).warning);
  assert.ok(inspect({ headings: [], body: 'Anh\nNguyen' }).warning);
  assert.deepEqual(inspect({ body: 'A talk on <h1>404</h1> errors' }), {});
  assert.match(inspect({ title: 'Page not found' }).warning ?? '', /soft 404/);
  assert.match(inspect({ headings: ['404 Page not found'] }).warning ?? '', /soft 404/);
  assert.deepEqual(inspect({ headings: [], body: '' }), { unverifiable: emptyProfile });
  assert.deepEqual(inspect({ title: 'Just a moment...' }), { unverifiable: 'Access challenge' });
});

test('a group or login redirect can show a name even when the profile was lost', () => {
  const inspect = (to: string) => inspectRenderedPage(url, 'Anh Nguyen', { ...page, url: to });
  assert.match(inspect('https://explore.university.edu/groups/2').warning ?? '', /group page/);
  assert.match(inspect('https://explore.university.edu/search?q=Anh').warning ?? '', /search page/);
  const login = inspect('https://accounts.google.com/signin?user=private');
  assert.match(login.warning ?? '', /sign-in/);
  assert.doesNotMatch(login.warning ?? '', /private/);
  assert.deepEqual(inspect('https://explore.university.edu/567-anh-nguyen'), {});
});
