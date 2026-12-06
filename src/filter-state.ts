import { filterRoster, type Roster, type SearchIndex } from './data.ts';
import type { RelationshipDatabase } from './relationships.ts';
import { isUnitedStates } from './utils.ts';

const CONTINENT_QUERIES = new Set([
  'africa',
  'asia',
  'australasia',
  'europe',
  'north america',
  'south america',
  'world',
]);

interface LocationForQueryOptions {
  query: string;
  currentLocation: string;
  searchScope?: string;
  state?: string;
  field?: string;
  track?: string;
  institutionType?: string;
  sector?: string;
  employer?: string;
  relationships?: RelationshipDatabase;
}

export function locationForQuery(
  roster: Roster,
  searchIndex: Roster | SearchIndex,
  {
    query,
    currentLocation,
    searchScope = 'all',
    state = '',
    field = 'all',
    track = 'all',
    institutionType = 'all',
    sector = 'all',
    employer = 'all',
    relationships,
  }: LocationForQueryOptions,
): string {
  const value = query.trim();
  if (!value || currentLocation === 'World') return currentLocation;
  const normalized = value.toLowerCase();
  if (searchScope === 'all') {
    if (CONTINENT_QUERIES.has(normalized)) return 'World';
    const isCountryQuery = roster.some((person) => {
      const country = person.country || 'United States';
      return (
        country.toLowerCase() === normalized ||
        (normalized === 'uk' && country === 'United Kingdom') ||
        (normalized === 'usa' && isUnitedStates(country))
      );
    });
    if (isCountryQuery) return 'World';
  }
  if (searchScope === 'all' || searchScope === 'university') {
    const exactInternationalUniversity = roster.some(
      (person) =>
        person.university?.toLowerCase() === normalized &&
        !isUnitedStates(person.country || 'United States'),
    );
    if (exactInternationalUniversity) return 'World';
  }

  const filters = {
    query: value,
    searchScope,
    state,
    field,
    track,
    institutionType,
    sector,
    employer,
    relationships,
  };
  const matchesCurrent = filterRoster(searchIndex, {
    ...filters,
    location: currentLocation,
  }).length;
  if (matchesCurrent > 0) return currentLocation;
  const matchesWorld = filterRoster(searchIndex, { ...filters, location: 'World' }).length;
  return matchesWorld > 0 ? 'World' : currentLocation;
}
