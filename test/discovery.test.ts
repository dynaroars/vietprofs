import assert from 'node:assert/strict';
import test from 'node:test';
import { peopleLinks, selectSeeds } from '../scripts/lib/discovery.ts';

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
test('directory links prefer alumni, strip fragments and skip external or unrelated pages', () => {
  const html = `<a href="team">Group</a><a href="team#top">People</a>
 <a href="former.html"><i>Alumni</i></a><a href="/past">Former members</a>
 <a href="https://other.example/people">Team</a><a href="mailto:abc@example.com">Team</a>
 <a href="#people">People</a><a href="papers">Publications</a>`;
  assert.deepEqual(peopleLinks(html, 'https://example.org/lab/'), [
    'https://example.org/lab/former.html',
    'https://example.org/past',
    'https://example.org/lab/team',
  ]);
});
