// Shared by the validator and the roster-wide scan. The candidate search also
// checks retired records, portrait credits and names at unrelated institutions.
import { institutionNames } from '../../src/alma-mater.ts';
import type { RosterEntry } from '../../src/data.ts';
import { identityKey, namesMatch, nameTokens } from '../../src/identity.ts';
import { areDistinctPeople } from './distinct-people.ts';

type Match = {
  first: RosterEntry;
  second: RosterEntry;
  reason: 'institution' | 'PhD' | 'URL';
  detail: string;
};

const fields = ['websiteUrl', 'scholarUrl', 'linkedinUrl', 'profileUrl'] as const;
type Field = (typeof fields)[number];

export function rosterMatches(roster: RosterEntry[]): Match[] {
  const matches: Match[] = [];
  const urls = new Map<string, { person: RosterEntry; field: Field }[]>();
  const institutions = new Map<string, number[]>();
  const schools = new Map<string, number[]>();
  const tokens = roster.map((person) => nameTokens(person.name));

  for (const [index, second] of roster.entries()) {
    // A LinkedIn profile can be the primary profile for a researcher. Match it
    // even when a later entry stores that handle only in the LinkedIn field.
    const seen = new Set<string>();
    for (const field of fields) {
      const url = second[field];
      if (!url) continue;
      const key = identityKey(url);
      if (seen.has(key)) continue;
      seen.add(key);
      const owners = urls.get(key) ?? [];
      for (const { person: first, field: prior } of owners) {
        const personal = key.startsWith('linkedin:') || key.startsWith('scholar:');
        // A department page can have anchors for several faculty. Distinct
        // scholars can share a lab, but never a personal Scholar or LinkedIn ID.
        if (
          !personal &&
          ((field === 'profileUrl' && prior === 'profileUrl') ||
            areDistinctPeople(first.id, second.id))
        )
          continue;
        const where = field === prior ? field : `${prior}/${field}`;
        matches.push({ first, second, reason: 'URL', detail: `share ${where} ${key}` });
      }
      owners.push({ person: second, field });
      urls.set(key, owners);
    }

    // Search only the schools that could yield a match, once per pair even
    // when two people share both an appointment and a joint doctorate.
    const candidates = new Set<number>();
    function collect(groups: Map<string, number[]>, key: string) {
      const peers = groups.get(key) ?? [];
      for (const j of peers) candidates.add(j);
      peers.push(index);
      groups.set(key, peers);
    }
    collect(institutions, second.university);
    for (const school of new Set(institutionNames(second.phdInstitution))) collect(schools, school);
    for (const j of candidates) {
      const first = roster[j];
      const sameInstitution = first.university === second.university;
      if (!sameInstitution && first.phdYear && second.phdYear && first.phdYear !== second.phdYear)
        continue;
      if (!namesMatch(tokens[j], tokens[index]) || areDistinctPeople(first.id, second.id)) continue;
      const reason = sameInstitution ? 'institution' : 'PhD';
      matches.push({ first, second, reason, detail: `same name and ${reason}` });
    }
  }
  return matches;
}
