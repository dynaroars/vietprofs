import { filterRoster, type Roster, locationMatches } from './data.ts';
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
}

export function locationForQuery(
  roster: Roster,
  matches: Roster,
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

  const candidates = filterRoster(matches, {
    state,
    field,
    track,
    institutionType,
    sector,
    employer,
  });
  return candidates.length && !candidates.some((person) => locationMatches(person, currentLocation))
    ? 'World'
    : currentLocation;
}

export function directoryParams(filters: {
  query: string;
  sector: string;
  employer: string;
  state: string;
  location: string;
  field: string;
  track: string;
  sort: string;
  health: boolean;
  insights: boolean;
}): URLSearchParams {
  const { query, sector, employer, state, location, field, track, sort, health, insights } =
    filters;
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (sector !== 'all') params.set('sector', sector);
  if (sector === 'industry' && employer !== 'all') params.set('employer', employer);
  if (state) params.set('state', state);
  if (location !== 'World') params.set('loc', location);
  if (field !== 'all') params.set('field', field);
  if (track !== 'all') params.set('track', track);
  if (sort !== 'random') params.set('sort', sort);
  if (health) params.set('view', 'health');
  else if (insights) params.set('view', 'insights');
  return params;
}
