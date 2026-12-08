// Copies every roster-to-roster doctoral-advisor relationship into the advisee's `phdAdvisors`, so
// the field lists all doctoral advisors, on the roster or not (owner decision 2026-11-28). Runs
// before every test; it normalizes instead of failing, so producers never get blocked. A name that
// already matches one in the list (same tokens, or a shorter form of it) is not added again.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { RosterEntry } from '../src/data.ts';
import { namesMatch, nameTokens } from '../src/identity.ts';
import type { RelationshipDatabase } from '../src/relationships.ts';

const rosterFile = resolve('public/data.json');
const roster: RosterEntry[] = JSON.parse(await readFile(rosterFile, 'utf8'));
const database: RelationshipDatabase = JSON.parse(
  await readFile(resolve('public/relationships.json'), 'utf8'),
);
const byId = new Map(roster.map((person) => [person.id, person]));
let changed = 0;
for (const edge of database.relationships) {
  if (edge.type !== 'doctoral-advisor') continue;
  const advisor = byId.get(edge.sourceId);
  const advisee = byId.get(edge.targetId);
  if (!advisor || !advisee) continue;
  const advisors = advisee.phdAdvisors ?? [];
  const tokens = nameTokens(advisor.name);
  if (advisors.some((name) => namesMatch(nameTokens(name), tokens))) continue;
  // Drop a roster disambiguation suffix ("Hoa Nguyen - Deakin University") from the copied name.
  advisee.phdAdvisors = [...advisors, advisor.name.split(' - ')[0].trim()];
  changed += 1;
}
if (changed > 0) {
  await writeFile(rosterFile, `${JSON.stringify(roster, null, 2)}\n`);
  console.log(
    `Added ${changed} roster doctoral advisor${changed === 1 ? '' : 's'} to phdAdvisors.`,
  );
}
