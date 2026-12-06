import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMentorshipLineages,
  connectionPath,
  type AcademicRelationship,
} from '../src/relationships.ts';

function edge(
  a: string,
  b: string,
  type: AcademicRelationship['type'] = 'doctoral-advisor',
): AcademicRelationship {
  return {
    id: `${type}-${a}-${b}`,
    type,
    sourceId: a,
    targetId: b,
    sources: [],
    evidence: '',
    works: [],
    verifiedAt: '',
    direct: false,
    notes: '',
  };
}

test('paths take the shortest route and retain mentorship direction when traversing backwards', () => {
  const edges = [edge('a', 'b'), edge('b', 'c'), edge('c', 'd'), edge('a', 'd', 'coauthor')];
  assert.deepEqual(connectionPath(edges, 'a', 'd')?.ids, ['a', 'd']);
  const reverse = connectionPath(edges.slice(0, 3), 'c', 'a');
  assert.deepEqual(reverse?.ids, ['c', 'b', 'a']);
  assert.equal(reverse?.edges[0].sourceId, 'b');
  assert.equal(connectionPath(edges, 'a', 'isolated'), null);
  assert.deepEqual(connectionPath(edges, 'a', 'a'), { ids: ['a'], edges: [] });
});

test('analyzeMentorshipLineages counts top mentors and detects multi-generational chains', () => {
  const analysis = analyzeMentorshipLineages([
    edge('a', 'b', 'doctoral-advisor'),
    edge('a', 'c', 'postdoctoral-mentor'),
    edge('b', 'd', 'doctoral-advisor'),
    edge('a', 'd', 'coauthor'), // non-mentorship should be excluded
  ]);
  assert.equal(analysis.mentorshipEdgeCount, 3);
  assert.equal(analysis.mentorCount, 2);
  assert.equal(analysis.menteeCount, 3);
  assert.equal(analysis.maxGenerations, 3);
  assert.equal(analysis.topMentors[0].id, 'a');
  assert.equal(analysis.topMentors[0].count, 2);
  assert.equal(analysis.multiGenChains.length, 1);
  assert.deepEqual(analysis.multiGenChains[0].ids, ['a', 'b', 'd']);

  const empty = analyzeMentorshipLineages([edge('x', 'y', 'coauthor')]);
  assert.equal(empty.mentorshipEdgeCount, 0);
  assert.equal(empty.multiGenChains.length, 0);

  // Parallel mentorship edges between the same advisor/advisee must not emit duplicate chains.
  const parallel = analyzeMentorshipLineages([
    edge('a', 'b', 'masters-advisor'),
    edge('a', 'b', 'doctoral-advisor'),
    edge('b', 'c', 'doctoral-advisor'),
  ]);
  assert.equal(parallel.multiGenChains.length, 1);
  assert.deepEqual(parallel.multiGenChains[0].ids, ['a', 'b', 'c']);
});
