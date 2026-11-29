import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RosterEntry } from '../src/data.ts';
import { educationVi } from '../src/i18n-vi.ts';
import { type RelationshipDatabase, validateRelationshipDatabase } from '../src/relationships.ts';
import { formatEducationDetails } from '../src/render.ts';

const person = {
  id: 'vp-0001',
  name: 'An Nguyen',
  university: 'Example University',
  phdInstitution: 'Stanford University',
  phdYear: 2020,
  phdAdvisors: ['Jane Smith', 'John Doe'],
} as RosterEntry;

test('profile education names the doctoral advisors on the PhD line', () => {
  assert.ok(
    formatEducationDetails(person, { fullLabels: true }).includes(
      'PhD: Stanford, 2020 (advisors: Jane Smith, John Doe)',
    ),
  );
  assert.ok(
    educationVi(person).some((line) => line.includes('người hướng dẫn: Jane Smith, John Doe')),
  );
});

test('cards keep the short PhD line without advisors', () => {
  assert.ok(formatEducationDetails(person).includes('PhD: Stanford, 2020'));
});

test('an advisor without a recorded PhD institution still shows', () => {
  const advisorOnly = {
    ...person,
    phdInstitution: undefined,
    phdYear: undefined,
    phdAdvisors: ['Jane Smith'],
  };
  assert.ok(
    formatEducationDetails(advisorOnly as RosterEntry, { fullLabels: true }).includes(
      'PhD advisor: Jane Smith',
    ),
  );
});

test('the relationship database rejects out-of-roster external records', () => {
  const database = {
    version: 1,
    updatedAt: '2026-11-09T00:00:00.000Z',
    relationships: [],
    external: [],
  } as unknown as RelationshipDatabase;
  const errors = validateRelationshipDatabase(database, [{ id: 'vp-0001' }], Date.now());
  assert.ok(errors.some((e) => e.includes('unsupported field external')));
});
