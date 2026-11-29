import { filterRoster, uniqueCountries, type Roster, type SearchIndex } from './data.ts';
import type { RelationshipDatabase } from './relationships.ts';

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
  const normalized = value.toLocaleLowerCase();
  if (searchScope === 'all') {
    const isCountryQuery = uniqueCountries(roster).some(
      (country) =>
        country.toLocaleLowerCase() === normalized ||
        (normalized === 'uk' && country === 'United Kingdom') ||
        (normalized === 'usa' && country === 'United States'),
    );
    if (isCountryQuery || CONTINENT_QUERIES.has(normalized)) return 'World';
  }
  if (searchScope === 'all' || searchScope === 'university') {
    const exactInternationalUniversity = roster.some(
      (person) =>
        person.university?.toLocaleLowerCase() === normalized &&
        (person.country || 'United States') !== 'United States',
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
