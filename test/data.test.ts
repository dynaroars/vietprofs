import { test } from 'node:test';
// Data behavior is tested against the canonical JSON roster.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  FIELDS,
  LOCATIONS,
  HEALTH_SUBFIELDS,
  canonicalRank,
  displayName,
  displayUniversity,
  fieldOf,
  healthSubfieldOf,
  continentOf,
  locationMatches,
  buildFunFacts,
  buildAwardsFunFacts,
  buildInternationalObservations,
  buildLocationObservations,
  filterRoster,
  looksSurnameFirst,
  buildFieldCounts,
  buildTopCountries,
  buildTrackCounts,
  buildTopUndergradInstitutions,
  buildPhdToFacultyPairings,
  isCorporatePolicyEntry,
  isLabEntry,
  regionSlug,
  sectorOf,
  vietnameseName,
  type Roster,
  type RosterEntry,
} from '../src/data.ts';
import {
  connectionsFor,
  relationshipId,
  validateRelationshipDatabase,
  type RelationshipDatabase,
} from '../src/relationships.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const roster: Roster = JSON.parse(readFileSync(join(__dirname, '../public/data.json'), 'utf8'));
const relationships: RelationshipDatabase = JSON.parse(
  readFileSync(join(__dirname, '../public/relationships.json'), 'utf8'),
);

test('PhD searches match cohort boundaries, individual years, and institutions', () => {
  const sample = [1999, 2000, 2009, 2010, undefined].map((phdYear, index) => ({
    ...roster[0],
    id: `vp-${index}`,
    phdYear,
    phdInstitution: 'Example University',
  }));
  assert.deepEqual(
    filterRoster(sample, { searchScope: 'phd', query: '2000s' }).map((person) => person.phdYear),
    [2000, 2009],
  );
  assert.deepEqual(
    filterRoster(sample, { searchScope: 'phd', query: '2010' }).map((person) => person.phdYear),
    [2010],
  );
  assert.equal(filterRoster(sample, { searchScope: 'phd', query: 'Example University' }).length, 5);
  assert.equal(filterRoster(sample, { searchScope: 'phd', query: '1980s' }).length, 0);
});

test('public relationship database is valid and connects roster IDs only', () => {
  assert.deepEqual(validateRelationshipDatabase(relationships, roster), []);
  assert.ok(relationships.relationships.length > 0);
});

test('relationship validation locates invalid sources even alongside valid HTTPS URLs', () => {
  const check = (sources: unknown) =>
    validateRelationshipDatabase(
      { ...relationships, relationships: [{ ...relationships.relationships[0], sources }] },
      roster,
    );
  const url = 'https://example.edu/dissertation';
  assert.deepEqual(check([url, 'http://example.edu/lab', null]), [
    'relationship 1 source 2 must be an HTTPS URL',
    'relationship 1 source 3 must be an HTTPS URL',
  ]);
  assert.deepEqual(check([]), ['relationship 1 sources must contain at least one HTTPS URL']);
  assert.deepEqual(check([url, url]), ['relationship 1 sources must not contain duplicates']);
});

test('relationship database validates normalized roster-internal edges', () => {
  const sourceId = roster[0].id;
  const targetId = roster[1].id;
  const database: RelationshipDatabase = {
    version: 1,
    updatedAt: '2026-09-21T00:00:00.000Z',
    relationships: [
      {
        id: relationshipId('doctoral-advisor', sourceId, targetId),
        type: 'doctoral-advisor',
        sourceId,
        targetId,
        sources: ['https://example.edu/dissertation'],
        evidence: 'An official dissertation record names the advisor.',
        works: [],
        verifiedAt: '2026-09-21T00:00:00.000Z',
        direct: false,
        notes: '',
      },
    ],
  };
  assert.deepEqual(validateRelationshipDatabase(database, roster), []);
  assert.equal(connectionsFor(sourceId, database)[0].label, 'Doctoral advisee');
  assert.equal(connectionsFor(targetId, database)[0].label, 'Doctoral advisor');
  database.relationships[0].type = 'coauthor';
  assert.ok(
    validateRelationshipDatabase(database, roster).some((error) =>
      /require at least 2 works/.test(error),
    ),
  );
});

test('grant-collaborator and patent-coinventor relationships validate like coauthor but need only one shared item', () => {
  const sourceId = roster[0].id;
  const targetId = roster[1].id;
  const work = {
    identifier: 'nsf:1234567',
    title: 'Collaborative Research: Example',
    date: '2024',
    url: 'https://www.nsf.gov/awardsearch/showAward?AWD_ID=1234567',
  };
  const database: RelationshipDatabase = {
    version: 1,
    updatedAt: '2026-09-21T00:00:00.000Z',
    relationships: [
      {
        id: relationshipId('grant-collaborator', sourceId, targetId),
        type: 'grant-collaborator',
        sourceId,
        targetId,
        sources: ['https://www.nsf.gov/awardsearch/showAward?AWD_ID=1234567'],
        evidence: 'The official NSF award page lists both as PI/co-PI.',
        works: [work],
        verifiedAt: '2026-09-21T00:00:00.000Z',
        direct: false,
        notes: '',
      },
    ],
  };
  assert.deepEqual(validateRelationshipDatabase(database, roster), []);
  assert.equal(connectionsFor(sourceId, database)[0].label, 'Grant collaborator · 1 shared award');

  database.relationships[0] = { ...database.relationships[0], works: [] };
  assert.ok(
    validateRelationshipDatabase(database, roster).some((error) =>
      /require at least 1 work/.test(error),
    ),
  );

  const patentWork = {
    identifier: 'us:11223344',
    title: 'Example patent',
    date: '2023',
    url: 'https://patents.google.com/patent/US11223344',
  };
  database.relationships[0] = {
    ...database.relationships[0],
    id: relationshipId('patent-coinventor', sourceId, targetId),
    type: 'patent-coinventor',
    sources: ['https://patents.google.com/patent/US11223344'],
    works: [patentWork],
  };
  assert.deepEqual(validateRelationshipDatabase(database, roster), []);
  assert.equal(connectionsFor(sourceId, database)[0].label, 'Patent co-inventor · 1 shared patent');
});

test('reviewed portraits use local WebP files with source provenance', () => {
  const portraits = roster.filter(
    (person): person is RosterEntry & { portrait: string; portraitSource: string } =>
      Boolean(person.portrait && person.portraitSource),
  );
  assert.ok(portraits.length > 400, 'expected broad portrait coverage across the roster');
  for (const person of portraits) {
    assert.match(person.portrait, /^portraits\/[a-z0-9][a-z0-9.-]*\.webp$/);
    assert.match(person.portraitSource, /^https?:\/\//);
    assert.ok(readFileSync(join(__dirname, '../public', person.portrait)).length > 0);
  }
});

test('portrait audit fixture is reproducible and covers the required risk groups', () => {
  const fixture = JSON.parse(
    readFileSync(join(__dirname, '../maintenance/portrait-audit-sample.json'), 'utf8'),
  ) as {
    version: number;
    knownGood: string[];
    missing: string[];
    knownBad: string[];
    blocked: string[];
    commonNames: string[];
  };
  const ids = new Set(roster.map((person) => person.id));
  assert.equal(fixture.version, 1);
  assert.ok(fixture.knownGood.length >= 10);
  assert.ok(fixture.missing.length >= 10);
  assert.ok(fixture.knownBad.length >= 10);
  assert.ok(fixture.blocked.length > 0);
  assert.ok(fixture.commonNames.length > 0);
  for (const id of Object.values(fixture).flatMap((value) => (Array.isArray(value) ? value : [])))
    assert.ok(ids.has(id), `fixture references unknown ID ${id}`);
  for (const id of fixture.missing)
    assert.equal(
      roster.find((person) => person.id === id)?.portrait,
      undefined,
      `${id} is not currently missing a portrait`,
    );
});

test('portrait provenance is ID-keyed and records reproducible identity evidence', () => {
  const ledger = JSON.parse(
    readFileSync(join(__dirname, '../maintenance/portrait-provenance.json'), 'utf8'),
  ) as {
    version: number;
    entries: Record<
      string,
      {
        outcome: string;
        retrievedAt: string;
        identitySignals: string[];
        pageUrl?: string;
        imageUrl?: string;
        sourceType?: string;
        confidence?: string;
      }
    >;
  };
  const ids = new Set(roster.map((person) => person.id));
  assert.equal(ledger.version, 1);
  for (const [id, entry] of Object.entries(ledger.entries)) {
    assert.ok(ids.has(id), `provenance references unknown ID ${id}`);
    assert.ok(['found', 'not_found', 'protected', 'needs_review'].includes(entry.outcome));
    assert.ok(!Number.isNaN(Date.parse(entry.retrievedAt)), `${id} has invalid retrieval date`);
    assert.ok(Array.isArray(entry.identitySignals));
    if (entry.outcome === 'found' || entry.outcome === 'needs_review') {
      assert.match(entry.pageUrl ?? '', /^https?:\/\//);
      assert.match(entry.imageUrl ?? '', /^https?:\/\//);
      assert.ok(
        [
          'official_faculty',
          'personal_homepage',
          'lab_site',
          'university_news',
          'authoritative_academic',
          'scholar_profile',
          'linkedin_profile',
        ].includes(entry.sourceType ?? ''),
      );
      assert.ok(['HIGH', 'MEDIUM', 'LOW'].includes(entry.confidence ?? ''));
      assert.ok(entry.identitySignals.length >= 2);
    }
  }
});

test('roster is a non-empty array', () => {
  assert.ok(Array.isArray(roster));
  assert.ok(roster.length > 0);
});

test('health subfields are the only derived field subdivisions', () => {
  for (const person of roster) {
    const subfield = healthSubfieldOf(person);
    if (subfield !== null) assert.ok(HEALTH_SUBFIELDS.includes(subfield));
  }
  assert.ok(roster.some((person) => healthSubfieldOf(person) === 'Clinical Medicine'));
});

test('maintenance-only verification timestamps are not exposed publicly', () => {
  for (const p of roster as unknown as Record<string, unknown>[]) {
    assert.equal(p.lastVerifiedAt, undefined);
  }
});

test('the field filter offers all seventeen broad fields', () => {
  assert.equal(FIELDS.length, 17);
});

test('every entry maps to one of the broad fields', () => {
  for (const p of roster) {
    assert.ok(
      FIELDS.includes(fieldOf(p.department, p.university, p.researchAreas)),
      `department "${p.department}" (for ${p.name}) does not match any FIELDS rule`,
    );
  }
});

test('Economics departments classify as Business & Economics', () => {
  assert.equal(fieldOf('Economics'), 'Business & Economics');
  assert.equal(fieldOf('Economics, Finance and Insurance'), 'Business & Economics');
});

test('business-school departments outrank generic science/CIS keywords they happen to contain', () => {
  // Real business-school department names combine an unambiguous business term with a generic
  // word that also has its own FIELD_RULES entry; the business term should still win.
  assert.equal(fieldOf('Accounting and Information Systems'), 'Business & Economics');
  assert.equal(fieldOf('Business Analytics and Data Science'), 'Business & Economics');
  assert.equal(fieldOf('Finance, Insurance, Real Estate and Law'), 'Business & Economics');
});

test('Health Sciences still outranks Business & Economics for health-policy departments', () => {
  assert.equal(fieldOf('Health Management and Policy'), 'Health Sciences');
});

test('Shizuoka Mathematical and Systems Engineering maps to Engineering', () => {
  assert.equal(
    fieldOf('Department of Mathematical and Systems Engineering', 'Shizuoka University'),
    'Engineering',
  );
  assert.equal(fieldOf('Department of Mathematical and Systems Engineering'), 'Mathematics');
});

test('JAIST Knowledge Science and Osaka SANKEN reasoning lab map to computing', () => {
  assert.equal(
    fieldOf('School of Knowledge Science', 'Japan Advanced Institute of Science and Technology'),
    'Computer & Information Sciences',
  );
  assert.equal(fieldOf('School of Knowledge Science'), 'Others');
  assert.equal(
    fieldOf('SANKEN, Department of Reasoning for Intelligence', 'Osaka University'),
    'Computer & Information Sciences',
  );
});

test('Information Studies defaults to computing but UCLA GSEIS stays Education', () => {
  assert.equal(
    fieldOf('Information Studies', 'University of California, Los Angeles'),
    'Education',
  );
  // Same bare department string elsewhere is genuinely ambiguous without knowing the school, so
  // it falls into the catch-all rather than being guessed.
  assert.equal(fieldOf('Information Studies'), 'Computer & Information Sciences');
  assert.equal(fieldOf('Information Science and Technology'), 'Computer & Information Sciences');
  assert.equal(fieldOf('IST'), 'Computer & Information Sciences');
});

test('university libraries map to Computer & Information Sciences', () => {
  assert.equal(
    fieldOf('University Libraries', 'Stony Brook University'),
    'Computer & Information Sciences',
  );
});

test('FIELDS is alphabetically ordered with the Others catch-all last', () => {
  const withoutOthers = FIELDS.slice(0, -1);
  assert.deepEqual(withoutOthers, [...withoutOthers].sort());
  assert.equal(FIELDS.at(-1), 'Others');
});

test('fieldOf tolerates a missing department instead of throwing', () => {
  assert.equal(fieldOf(undefined, 'Some University'), 'Others');
  assert.equal(fieldOf(), 'Others');
});

test('generic clinical-specialty department names classify as Health Sciences', () => {
  assert.equal(fieldOf('Anesthesiology'), 'Health Sciences');
  assert.equal(fieldOf('Orthopaedics'), 'Health Sciences');
  assert.equal(fieldOf('Division of Digestive Diseases'), 'Health Sciences');
  assert.equal(fieldOf('Gastroenterology and Hepatology'), 'Health Sciences');
  assert.equal(fieldOf('Diabetes, Endocrinology and Metabolism'), 'Health Sciences');
});

test('institution-specific overrides resolve department names that carry no field keyword', () => {
  assert.equal(fieldOf('Strategy', 'INSEAD'), 'Business & Economics');
  assert.equal(fieldOf('Strategy'), 'Others');
  assert.equal(
    fieldOf('Clinical Science', 'Kaiser Permanente Bernard J. Tyson School of Medicine'),
    'Health Sciences',
  );
  assert.equal(
    fieldOf('Clinical and Administrative Sciences', 'Xavier University of Louisiana'),
    'Health Sciences',
  );
});

test('the roster has no unmapped Others entries in the current snapshot', () => {
  const unmapped = roster
    .filter((p) => sectorOf(p) === 'academia')
    .filter((p) => fieldOf(p.department, p.university, p.researchAreas) === 'Others');
  assert.deepEqual(
    unmapped.map((p) => `${p.name} (${p.department} | ${p.university})`),
    [],
  );
});

test('rank labels combine the stored career level with the track', () => {
  assert.equal(canonicalRank({ track: 'Tenure-line', rank: 'Professor' }), 'Professor');
  assert.equal(canonicalRank({ track: 'Tenure-line', rank: 'Lecturer' }), 'Lecturer');
  assert.equal(canonicalRank({ track: 'Tenure-line', rank: 'Senior Lecturer' }), 'Senior Lecturer');
  assert.equal(
    canonicalRank({ track: 'Clinical', rank: 'Assistant Professor' }),
    'Assistant Clinical Professor',
  );
  assert.equal(canonicalRank({ track: 'Clinical', rank: 'Professor' }), 'Clinical Professor');
  assert.equal(
    canonicalRank({ track: 'Teaching', rank: 'Associate Professor' }),
    'Associate Teaching Professor',
  );
  assert.equal(canonicalRank({ track: 'Teaching', rank: 'Senior Lecturer' }), 'Senior Lecturer');
  assert.equal(canonicalRank({ track: 'Teaching' }), 'Teaching');
  assert.equal(canonicalRank({ track: 'Research', rank: 'Researcher' }), 'Researcher');
  assert.equal(
    canonicalRank({ track: 'Research', rank: 'Assistant Professor' }),
    'Assistant Research Professor',
  );
  assert.equal(canonicalRank({ track: 'Emeritus', rank: 'Professor' }), 'Professor Emeritus');
  assert.equal(canonicalRank({ track: 'Emeritus' }), 'Emeritus');
});

test('unmatched departments map to Others', () => {
  assert.equal(fieldOf('Military Science'), 'Others');
});

test('History maps to Humanities', () => {
  assert.equal(fieldOf('History'), 'Humanities');
  assert.equal(fieldOf('Asian Languages and Cultures'), 'Humanities');
});

test('Law maps to Law & Public Affairs', () => {
  assert.equal(fieldOf('Law'), 'Law & Public Affairs');
});

test('Cinema and Photography map to Arts & Design', () => {
  assert.equal(fieldOf('Cinema and Media Studies'), 'Arts & Design');
  assert.equal(fieldOf('Photography'), 'Arts & Design');
});

test('Ethnic and area studies map to Social & Behavioral Sciences, not Humanities', () => {
  assert.equal(fieldOf('Ethnic Studies'), 'Social & Behavioral Sciences');
  assert.equal(fieldOf('American Ethnic Studies'), 'Social & Behavioral Sciences');
  assert.equal(fieldOf('Asian American Studies'), 'Social & Behavioral Sciences');
  assert.equal(fieldOf('Global and International Studies'), 'Social & Behavioral Sciences');
});

test('"History of Art and Visual Culture" at CCA maps to Arts & Design, not Humanities', () => {
  // Bare "History" would otherwise win via the Humanities rule; the override keys on the
  // specific department+university pair rather than a generic "art history" regex.
  assert.equal(
    fieldOf('History of Art and Visual Culture', 'California College of the Arts'),
    'Arts & Design',
  );
});

test('buildFunFacts returns a non-empty list of fact strings covering the roster', () => {
  const facts = buildFunFacts(roster);
  assert.ok(Array.isArray(facts));
  assert.ok(facts.length > 5);
  for (const f of facts) assert.equal(typeof f, 'string');
  // Every fact should read as a place, never mislabel DC as a "state".
  assert.ok(!facts.some((f) => /\bDC\b.*\bstate\b/i.test(f)));
});

test('buildFunFacts reports structural roster observations rather than name-based trivia', () => {
  const facts = buildFunFacts(roster);
  assert.ok(facts.some((f) => /distinct departments/.test(f)));
  assert.ok(facts.some((f) => /same-institution, same-field cluster/.test(f)));
  assert.ok(facts.some((f) => /largest international country groups/.test(f)));
});

test('field-balance observations name the fields computed from their input', () => {
  const sample = [
    ...Array.from({ length: 4 }, (_, index) => ({
      id: `hist-${index}`,
      name: `Historian ${index}`,
      university: `U${index}`,
      department: 'History',
      country: 'France',
    })),
    ...Array.from({ length: 4 }, (_, index) => ({
      id: `law-${index}`,
      name: `Lawyer ${index}`,
      university: `L${index}`,
      department: 'Law',
      country: 'France',
    })),
    ...Array.from({ length: 4 }, (_, index) => ({
      id: `art-${index}`,
      name: `Artist ${index}`,
      university: `A${index}`,
      department: 'Music',
      country: 'France',
    })),
  ];
  // Equal counts are ordered alphabetically so the wording is stable across roster edits.
  const fact = buildInternationalObservations(sample).find((value) =>
    value.includes('closely represented'),
  );
  assert.ok(fact, 'expected a "closely represented" observation');
  assert.match(fact, /Arts & Design \(4\).*Humanities \(4\).*Law & Public Affairs \(4\)/);
});

test('location observations do not silently remove United States entries from a continent', () => {
  const sample = [
    {
      id: 'us-1',
      name: 'US Person',
      university: 'US University',
      department: 'History',
      country: 'United States',
    },
    {
      id: 'ca-1',
      name: 'Canada Person',
      university: 'Canada University',
      department: 'History',
      country: 'Canada',
    },
  ];
  assert.match(buildLocationObservations(sample, 'North America')[0], /^2 entries/);
});

test('buildFunFacts includes only observations computed from roster fields', () => {
  const facts = buildFunFacts(roster);
  assert.ok(facts.some((f) => /California and Texas together contain/.test(f)));
  assert.ok(facts.some((f) => /international city clusters/.test(f)));
  assert.ok(facts.some((f) => /roster suggests a different .* balance/.test(f)));
  assert.ok(!facts.some((f) => /Vietnamese-American communities|Census|population hubs/.test(f)));
});

test('buildAwardsFunFacts reports major award categories and NSF CAREER holders', () => {
  const facts = buildAwardsFunFacts(roster);
  assert.ok(facts.some((f) => /NSF CAREER Award holders: \d+ across the database/.test(f)));
  assert.ok(facts.some((f) => /PECASE recipients: \d+ across the database/.test(f)));
  assert.ok(facts.some((f) => /MacArthur Fellows: \d+; Fields Medalists: \d+/.test(f)));
  assert.ok(
    facts.some((f) =>
      /Marquee honors represented: .*Fields Medal \(\d+\).*MacArthur Fellow \(\d+\)/.test(f),
    ),
  );
  assert.ok(facts.some((f) => /national-academy/.test(f)));
});

test('buildFieldCounts sums to the roster size and sorts descending', () => {
  const counts = buildFieldCounts(roster);
  assert.equal(
    counts.reduce((sum, [, c]) => sum + c, 0),
    roster.length,
  );
  for (let i = 1; i < counts.length; i++) assert.ok(counts[i - 1][1] >= counts[i][1]);
  assert.ok(counts.every(([field]) => FIELDS.includes(field)));
});

test('buildTopCountries defaults a missing country to United States and respects the limit', () => {
  const withMissingCountry = [
    { ...roster[0], country: undefined },
    { ...roster[1], country: 'Elsewhere' },
  ];
  const counts = buildTopCountries(withMissingCountry, 1);
  assert.equal(counts.length, 1);
  assert.ok(counts[0][0] === 'United States' || counts[0][0] === 'Elsewhere');
  const full = buildTopCountries(roster, 8);
  assert.ok(full.length <= 8);
  for (let i = 1; i < full.length; i++) assert.ok(full[i - 1][1] >= full[i][1]);
});

test('buildTrackCounts covers every track present and omits empty ones', () => {
  const counts = buildTrackCounts(roster);
  assert.equal(
    counts.reduce((sum, [, c]) => sum + c, 0),
    roster.length,
  );
  assert.ok(counts.every(([, count]) => count > 0));
  const tracksSeen = new Set(roster.map((p) => p.track));
  assert.equal(counts.length, tracksSeen.size);
});

test('buildTopUndergradInstitutions and buildPhdToFacultyPairings aggregate properly', () => {
  const topUg = buildTopUndergradInstitutions(roster, 5);
  assert.ok(Array.isArray(topUg));
  assert.ok(topUg.length <= 5);
  for (let i = 1; i < topUg.length; i++) assert.ok(topUg[i - 1][1] >= topUg[i][1]);

  const pairings = buildPhdToFacultyPairings(roster, 5);
  assert.ok(Array.isArray(pairings));
  assert.ok(pairings.length <= 5);
  for (const [phd, country, count] of pairings) {
    assert.equal(typeof phd, 'string');
    assert.equal(typeof country, 'string');
    assert.ok(count > 0);
  }
});

test('search is diacritic-insensitive in both directions', () => {
  const plain = filterRoster(roster, { query: 'Nguyen', field: 'all' });
  const accented = filterRoster(roster, { query: 'Nguyễn', field: 'all' });
  assert.equal(plain.length, accented.length);
  assert.ok(plain.length > 0);
});

test('state filter matches the exact state, by full name or postal abbreviation', () => {
  const people = (entries: Partial<RosterEntry>[]) =>
    entries.map(
      (entry, index) =>
        ({ id: `vp-${index}`, name: `P ${index}`, university: 'U', ...entry }) as RosterEntry,
    );
  const sample = people([
    { state: 'Virginia' },
    { state: 'West Virginia' },
    { state: 'Nevada' },
    { state: 'Pennsylvania' },
    { state: 'VA' },
    { state: 'WA', country: 'Australia' },
  ]);
  assert.deepEqual(
    filterRoster(sample, { state: 'Virginia' }).map((p) => p.id),
    ['vp-0', 'vp-4'],
  );
  assert.deepEqual(
    filterRoster(sample, { state: 'VA' }).map((p) => p.id),
    ['vp-0', 'vp-4'],
  );
  assert.deepEqual(
    filterRoster(sample, { state: 'Washington' }).map((p) => p.id),
    [],
  );
});

test('search matches on simplified rank, not just name/university/location/area', () => {
  const result = filterRoster(roster, { query: 'Teaching', field: 'all' });
  assert.ok(result.length > 0);
  assert.ok(result.some((p) => canonicalRank(p) === 'Teaching'));
});

test('scoped search restricts results to the requested roster attribute', () => {
  const tai = filterRoster(roster, {
    query: 'Tai Tan Mai',
    searchScope: 'name',
    location: 'World',
  });
  assert.equal(tai.length, 1);
  assert.equal(tai[0].name, 'Tai Tan Mai');

  const professors = filterRoster(roster, {
    query: 'Professor',
    searchScope: 'rank',
    location: 'World',
  });
  assert.ok(professors.length > 0);
  assert.ok(
    professors.every(
      (person) =>
        /professor/i.test(person.rank || '') || /professor/i.test(canonicalRank(person) ?? ''),
    ),
  );

  const engineering = filterRoster(roster, {
    query: 'Engineering',
    searchScope: 'field',
    location: 'World',
  });
  assert.ok(engineering.length > 0);
  assert.ok(
    engineering.every(
      (person) =>
        fieldOf(person.department, person.university, person.researchAreas) === 'Engineering',
    ),
  );

  const research = filterRoster(roster, {
    query: 'Machine Learning',
    searchScope: 'research',
    location: 'World',
  });
  assert.ok(research.length > 0);
  assert.ok(
    research.every((person) =>
      person.researchAreas?.some((area) => /machine learning/i.test(area)),
    ),
  );

  const honors = filterRoster(roster, {
    query: 'NSF CAREER',
    searchScope: 'honors',
    location: 'World',
  });
  assert.ok(honors.length > 0);
  assert.ok(
    honors.every((person) => person.honors?.some((honor) => /NSF CAREER/i.test(honor.name))),
  );

  const undergrads = filterRoster(roster, {
    query: 'Boise State University',
    searchScope: 'undergrad',
    location: 'World',
  });
  assert.ok(undergrads.length > 0);
  assert.ok(
    undergrads.every((person) => /Boise State University/i.test(person.undergradInstitution ?? '')),
  );
});

test('searching an honor name lists professors who hold that honor', () => {
  const career = filterRoster(roster, { query: 'NSF CAREER', field: 'all' });
  assert.ok(career.length > 0);
  assert.ok(career.every((p) => p.honors?.some((honor) => honor.name === 'NSF CAREER Award')));

  const fellow = filterRoster(roster, { query: 'IEEE Fellow', field: 'all' });
  assert.ok(fellow.length > 0);
  assert.ok(fellow.every((p) => p.honors?.some((honor) => honor.name === 'IEEE Fellow')));
});

test('connection keyword search finds connected roster members by relationship type', () => {
  // Expected sets come from public/relationships.json, so a new relationship batch doesn't need a
  // test edit; the fixed ids below pin a few known people to each scope.
  const rosterIds = new Set(roster.map((person) => person.id));
  const idsOf = (types: string[]) =>
    new Set(
      relationships.relationships
        .filter((relationship) => types.includes(relationship.type))
        .flatMap((relationship) => [relationship.sourceId, relationship.targetId])
        .filter((id) => rosterIds.has(id)),
    );
  const search = (query: string) =>
    new Set(
      filterRoster(roster, { query, searchScope: 'connection', relationships }).map(
        (person) => person.id,
      ),
    );

  const connected = search('');
  assert.deepEqual(
    connected,
    idsOf([...new Set(relationships.relationships.map((relationship) => relationship.type))]),
  );
  for (const id of ['vp-0004', 'vp-0015', 'vp-0062', 'vp-0531', 'vp-1860'])
    assert.ok(connected.has(id), `${id} is connected`);

  const coauthors = search('co-author');
  assert.deepEqual(coauthors, idsOf(['coauthor']));
  for (const id of ['vp-0015', 'vp-0018', 'vp-0531', 'vp-1860'])
    assert.ok(coauthors.has(id), `${id} is a coauthor`);
  assert.ok(!coauthors.has('vp-0004'), 'vp-0004 has only advisor relationships');

  const mentors = search('mentor/advise');
  assert.deepEqual(
    mentors,
    idsOf(['doctoral-advisor', 'masters-advisor', 'undergraduate-advisor', 'postdoctoral-mentor']),
  );
  for (const id of ['vp-0004', 'vp-0062', 'vp-1730'])
    assert.ok(mentors.has(id), `${id} is in an advising relationship`);
});

test('searching a name without middle initials still finds the professor', () => {
  const result = filterRoster(roster, { query: 'van vu', field: 'all', location: 'World' });
  assert.ok(result.some((person) => person.name === 'Van H. Vu'));
});

test('a two-word name search does not match terms scattered across unrelated fields', () => {
  const result = filterRoster(roster, { query: 'Quan Nguyen', field: 'all', location: 'World' });
  assert.ok(result.some((person) => person.name === 'Quan Nguyen'));
  // Every hit must contain both terms within one field (e.g. the name itself), not "nguyen" in
  // the name plus an unrelated "quan" substring incidental to some other field such as a
  // "Quantum ..." research area.
  for (const person of result) {
    const fields = [
      displayName(person.name),
      person.university,
      person.department,
      ...(person.researchAreas ?? []),
    ]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.toLowerCase());
    assert.ok(
      fields.some((field) => field.includes('quan') && field.includes('nguyen')),
      `${person.name} matched without both terms in one field`,
    );
  }
});

test('multi-word search matches on word boundaries instead of mid-word substrings or field joins', () => {
  const sonLe = filterRoster(roster, { query: 'son le', field: 'all', location: 'World' });
  const sonLeNames = sonLe.map((p) => displayName(p.name));
  assert.ok(sonLeNames.includes('Son Le'));
  assert.ok(sonLeNames.includes('Son Bang Le'));
  assert.equal(sonLeNames[0], 'Son Le', 'exact field matches rank ahead of longer names');
  // Must not match mid-word substrings like Clemson, Jacksonville, Emerson College,
  // Annandale-on-Hudson, Linh Le Thompson, or Chau Le Neason.
  assert.ok(
    sonLe.every((p) => !/clemson|jacksonville|emerson/i.test(`${p.university} ${p.city ?? ''}`)),
    `Unexpected non-name match for "son le": ${sonLe.map((p) => `${p.name} (${p.university})`).join(', ')}`,
  );
  assert.ok(
    !sonLeNames.includes('Linh Le Thompson') && !sonLeNames.includes('Chau Le Neason'),
    'must not match "son" inside Thompson/Neason',
  );

  // Scoped name search enforces the same word-boundary rule and also matches Vietnamese order.
  const scopedSonLe = filterRoster(roster, {
    query: 'son le',
    searchScope: 'name',
    location: 'World',
  });
  assert.ok(scopedSonLe.some((p) => displayName(p.name) === 'Son Le'));
  assert.ok(!scopedSonLe.some((p) => displayName(p.name) === 'Linh Le Thompson'));
  const scopedViSonLe = filterRoster(roster, {
    query: 'Lê Sơn',
    searchScope: 'name',
    location: 'World',
  });
  assert.ok(scopedViSonLe.some((p) => displayName(p.name) === 'Son Le'));

  // "an le" must not match "Tuan Le", cross-field joins ("An Huynh" + "Leeds"), or
  // "and learning" / "electrical and ...".
  const sample: Roster = [
    {
      ...roster[0],
      id: 'vp-90001',
      name: 'An Le',
      vietnameseName: 'Lê An',
      university: 'Example University',
      city: 'Boston',
      department: 'Mathematics',
      researchAreas: ['Algebra'],
    },
    {
      ...roster[0],
      id: 'vp-90002',
      name: 'Tuan Le',
      vietnameseName: 'Lê Tuấn',
      university: 'Example University',
      city: 'Boston',
      department: 'Electrical and Computer Engineering',
      researchAreas: ['Machine Learning'],
    },
    {
      ...roster[0],
      id: 'vp-90003',
      name: 'An Huynh',
      vietnameseName: 'Huỳnh An',
      university: 'Leeds Beckett University',
      city: 'Leeds',
      department: 'Education',
      researchAreas: ['Learning Analytics'],
    },
    {
      ...roster[0],
      id: 'vp-90004',
      name: 'Son Tran',
      vietnameseName: 'Trần Sơn',
      university: 'Clemson University',
      city: 'Jacksonville',
      department: 'Computer Science',
      researchAreas: ['Machine Learning'],
    },
  ];
  assert.deepEqual(
    filterRoster(sample, { query: 'an le', location: 'World' }).map((p) => p.id),
    ['vp-90001'],
  );
  assert.deepEqual(
    filterRoster(sample, { query: 'son le', location: 'World' }).map((p) => p.id),
    [],
  );
  // Multi-word abbreviation fallback still works when no whole-word match exists.
  assert.deepEqual(
    filterRoster(sample, { query: 'comp sci', location: 'World' }).map((p) => p.id),
    ['vp-90004'],
  );
});

test('Vietnamese đ/Đ folds to d in search, authoritative vietnameseName is preserved verbatim, and slugs transliterate accents', () => {
  const daiHoc = filterRoster(roster, {
    query: 'dai hoc bach khoa',
    searchScope: 'trained',
    location: 'World',
  });
  assert.ok(daiHoc.length > 0, 'ASCII "dai hoc bach khoa" matches Vietnamese Đại học Bách khoa');
  assert.equal(
    filterRoster(roster, { query: 'Đặng', searchScope: 'name', location: 'World' }).length,
    filterRoster(roster, { query: 'Dang', searchScope: 'name', location: 'World' }).length,
  );

  // Authoritative vietnameseName must not be altered by fallback mark injection.
  assert.equal(
    vietnameseName({
      ...roster[0],
      id: 'vp-90101',
      name: 'Anh Nhue Nguyen',
      vietnameseName: 'Nguyễn Đình Anh Nhuệ',
    }),
    'Nguyễn Đình Anh Nhuệ',
  );
  assert.equal(
    vietnameseName({
      ...roster[0],
      id: 'vp-90102',
      name: 'Ha My Pham',
      vietnameseName: 'Phạm Thị Ha My',
    }),
    'Phạm Thị Ha My',
  );
  // When "Nguyen" is a given name before another Vietnamese surname, keep the actual surname first.
  assert.equal(
    vietnameseName({
      ...roster[0],
      id: 'vp-90103',
      name: 'Nguyen Van Tran',
      vietnameseName: undefined,
      vietnameseNameInferred: undefined,
    }),
    'Trần Van Nguyen',
  );

  // Non-ASCII university names produce readable transliterated slugs.
  assert.equal(regionSlug('University of Würzburg'), 'university-of-wurzburg');
  assert.equal(
    regionSlug('École Polytechnique Fédérale de Lausanne'),
    'ecole-polytechnique-federale-de-lausanne',
  );
  assert.equal(
    regionSlug('Wrocław University of Science and Technology'),
    'wroclaw-university-of-science-and-technology',
  );
  assert.equal(regionSlug('University of Hawaiʻi at Mānoa'), 'university-of-hawaii-at-manoa');

  // Word boundaries in RESEARCH_AREA_RULES match AI/NLP/Networks at string edges.
  assert.equal(
    fieldOf('Research', 'Example Lab', ['Agentic AI', 'Trustworthy AI']),
    'Computer & Information Sciences',
  );
  assert.equal(
    fieldOf('Research', 'Example Lab', ['Wireless Networks']),
    'Computer & Information Sciences',
  );

  // Generic words like "Academy of Sciences" do not hide non-honor institutional matches.
  const academyHits = filterRoster(roster, { query: 'Academy of Sciences', location: 'World' });
  assert.ok(academyHits.some((p) => /Academy of Sciences/i.test(p.university)));

  // Non-U.S. state abbreviations (e.g. Australian WA) do not collide with U.S. states.
  const auWa: Roster = [
    { ...roster[0], id: 'vp-90104', country: 'Australia', state: 'WA' },
    { ...roster[0], id: 'vp-90105', country: 'United States', state: 'Washington' },
  ];
  assert.deepEqual(
    filterRoster(auWa, { country: 'Australia', state: 'WA' }).map((p) => p.id),
    ['vp-90104'],
  );

  // MD institutions participate in Vietnamese alma mater acronym search.
  const hmu = filterRoster(roster, { query: 'HMU', searchScope: 'trained', location: 'World' });
  assert.ok(hmu.some((p) => p.mdInstitution === 'Hanoi Medical University'));
});

test('filterRoster narrows by track and "all" leaves it unfiltered', () => {
  const tenureLine = filterRoster(roster, { query: '', field: 'all', track: 'Tenure-line' });
  assert.ok(tenureLine.length > 0);
  assert.ok(tenureLine.every((p) => p.track === 'Tenure-line'));

  const all = filterRoster(roster, { query: '', field: 'all', track: 'all' });
  assert.equal(all.length, roster.length);

  const omitted = filterRoster(roster, { query: '', field: 'all' });
  assert.equal(omitted.length, roster.length);
});

test('institution type is searchable and independently filterable', () => {
  const instituteEntry = {
    ...roster[0],
    id: 'vp-99999',
    name: 'Synthetic Institute Researcher',
    university: 'Example Research Institute',
    institutionType: 'Independent nonprofit research institute',
    track: 'Research',
  };
  const sample = [roster[0], instituteEntry];
  assert.deepEqual(
    filterRoster(sample, { institutionType: 'Independent nonprofit research institute' }),
    [instituteEntry],
  );
  assert.deepEqual(
    filterRoster(sample, { query: 'nonprofit research institute', searchScope: 'institution' }),
    [instituteEntry],
  );
});

test('duplicate-name university suffixes are hidden from display', () => {
  assert.equal(displayName('Chi Nguyen - University of Arizona'), 'Chi Nguyen');
  assert.equal(displayName('Chi L. Nguyen'), 'Chi L. Nguyen');
});

test('university display names use aliases and abbreviate a terminal University', () => {
  assert.equal(displayUniversity('Pennsylvania State University'), 'Penn State');
  assert.equal(displayUniversity('Penn State University'), 'Penn State');
  assert.equal(displayUniversity('Stanford University'), 'Stanford');
  assert.equal(displayUniversity('Princeton University'), 'Princeton');
  assert.equal(displayUniversity('Harvard University'), 'Harvard');
  assert.equal(displayUniversity('Massachusetts Institute of Technology'), 'MIT');
  assert.equal(displayUniversity('Penn State Harrisburg'), 'Penn State Harrisburg');
  assert.equal(displayUniversity('George Mason University'), 'George Mason Univ.');
  assert.equal(displayUniversity('Boston University'), 'Boston Univ.');
  assert.equal(displayUniversity('University of New Mexico'), 'University of New Mexico');
});

test('university suffixes are reserved for otherwise identical names', () => {
  const visibleCounts = new Map();
  for (const person of roster) {
    const visible = displayName(person.name);
    visibleCounts.set(visible, (visibleCounts.get(visible) ?? 0) + 1);
  }
  for (const person of roster.filter((entry) => entry.name.includes(' - '))) {
    assert.ok(visibleCounts.get(displayName(person.name)) > 1, person.name);
  }
});

test('LOCATIONS includes US, continents, and World', () => {
  assert.deepEqual(LOCATIONS, [
    'US',
    'North America',
    'South America',
    'Africa',
    'Asia',
    'Australasia',
    'Europe',
    'World',
  ]);
});

test('continentOf maps international countries correctly', () => {
  assert.equal(continentOf('United States'), 'North America');
  assert.equal(continentOf('Canada'), 'North America');
  assert.equal(continentOf('France'), 'Europe');
  assert.equal(continentOf('United Kingdom'), 'Europe');
  assert.equal(continentOf('Singapore'), 'Asia');
  assert.equal(continentOf('Japan'), 'Asia');
  assert.equal(continentOf('Australia'), 'Australasia');
  assert.equal(continentOf('New Zealand'), 'Australasia');
});

test('locationMatches filters by US, continent, and World', () => {
  const sampleUS = { name: 'Test US', country: 'United States' };
  const sampleCA = { name: 'Test CA', country: 'Canada' };
  const sampleFR = { name: 'Test FR', country: 'France' };
  const sampleSG = { name: 'Test SG', country: 'Singapore' };
  const sampleAU = { name: 'Test AU', country: 'Australia' };

  assert.ok(locationMatches(sampleUS, 'US'));
  assert.ok(!locationMatches(sampleCA, 'US'));
  assert.ok(locationMatches(sampleUS, 'North America'));
  assert.ok(locationMatches(sampleCA, 'North America'));
  assert.ok(locationMatches(sampleFR, 'Europe'));
  assert.ok(!locationMatches(sampleFR, 'Asia'));
  assert.ok(locationMatches(sampleSG, 'Asia'));
  assert.ok(locationMatches(sampleAU, 'Australasia'));
  assert.ok(locationMatches(sampleUS, 'World'));
  assert.ok(locationMatches(sampleFR, 'World'));
});

test('locationMatches filters by an exact country for the country dropdown', () => {
  const sampleUS = { country: 'United States' };
  const sampleFR = { country: 'France' };
  const sampleSG = { country: 'Singapore' };

  assert.ok(locationMatches(sampleFR, 'France'));
  assert.ok(!locationMatches(sampleSG, 'France'));
  assert.ok(locationMatches(sampleUS, 'United States'));
  assert.ok(!locationMatches(sampleFR, 'United States'));
});

test('unique helpers never contain undefined or null values', async () => {
  const {
    uniqueStates,
    uniqueCities,
    uniqueDepartments,
    uniqueCountries,
    uniqueResearchAreas,
    uniquePhdInstitutions,
    uniqueUndergradInstitutions,
    uniqueRanks,
  } = await import('../src/data.ts');
  const states = uniqueStates(roster);
  const cities = uniqueCities(roster);
  const depts = uniqueDepartments(roster);
  const countries = uniqueCountries(roster);
  const areas = uniqueResearchAreas(roster);
  const phds = uniquePhdInstitutions(roster);
  const undergrads = uniqueUndergradInstitutions(roster);
  const ranks = uniqueRanks(roster);

  const allNonEmptyStrings = (values: string[]) =>
    values.every((value) => typeof value === 'string' && value.length > 0);
  for (const [label, values] of Object.entries({
    states,
    cities,
    depts,
    countries,
    areas,
    phds,
    undergrads,
    ranks,
  })) {
    assert.ok(allNonEmptyStrings(values), `${label} contained a null, undefined, or empty entry`);
  }
});

test('looksSurnameFirst flags names stored in Vietnamese (surname-first) order', () => {
  // Bug this guards: several roster entries were once stored as "Tran Van Tho", "Dang Thuy Tram",
  // etc. instead of the roster's "First (Middle) Last" convention.
  assert.equal(looksSurnameFirst('Nguyen Van Test'), true);
  assert.equal(looksSurnameFirst('Tran Thi Hong'), true);
  assert.equal(looksSurnameFirst('Le Duc Anh'), true);
  // Already correct: given name first, recognized surname last.
  assert.equal(looksSurnameFirst('Thi Hong Tran'), false);
  assert.equal(looksSurnameFirst('ThanhVu H. Nguyen'), false);
  // A single token, or a name with a "- University" disambiguator, must not false-positive.
  assert.equal(looksSurnameFirst('Nguyen'), false);
  assert.equal(looksSurnameFirst('Thuan Nguyen - University of North Texas'), false);
  // Non-Vietnamese names are never flagged.
  assert.equal(looksSurnameFirst('John Smith'), false);
});

test('escapeHtml safely handles undefined, null, and special characters', async () => {
  const { escapeHtml } = await import('../src/utils.ts');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(''), '');
  assert.equal(
    escapeHtml('Hello & <World> "quotes"'),
    'Hello &amp; &lt;World&gt; &quot;quotes&quot;',
  );
});

test('roster data strictly satisfies roster.schema.json', async () => {
  const { Ajv2020 } = await import('ajv/dist/2020.js');
  const schema = JSON.parse(
    readFileSync(new URL('../public/roster.schema.json', import.meta.url), 'utf8'),
  );
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  assert.ok(validate(roster), JSON.stringify(validate.errors?.slice(0, 5)));
});

test('landmark and marquee faculty maintain their verified major honors', () => {
  const expectedMarqueeHonors: Array<{ name: string; requiredHonors: string[] }> = [
    {
      name: 'Viet Thanh Nguyen',
      requiredHonors: ['Pulitzer Prize for Fiction', 'MacArthur Fellow'],
    },
    {
      name: 'Bao Chau Ngo',
      requiredHonors: ['Fields Medal', 'Clay Research Award'],
    },
    {
      name: 'Son Thanh Dam',
      requiredHonors: ['ICTP Dirac Medal', 'National Academy of Sciences Member'],
    },
    {
      name: 'Jane X. Luu',
      requiredHonors: ['Kavli Prize in Astrophysics', 'Shaw Prize in Astronomy'],
    },
    {
      name: 'Thuc-Quyen Nguyen',
      requiredHonors: ['National Academy of Engineering Member', 'Wilhelm Exner Medal'],
    },
    {
      name: 'Chi Van Dang',
      requiredHonors: ['National Academy of Medicine Member'],
    },
  ];

  for (const { name, requiredHonors } of expectedMarqueeHonors) {
    const person = roster.find((p) => p.name === name);
    assert.ok(person, `Expected landmark faculty member "${name}" in roster`);
    const honorNames = new Set((person.honors || []).map((h) => h.name));
    for (const req of requiredHonors) {
      assert.ok(
        honorNames.has(req),
        `Expected ${name} to have honor "${req}", but current honors are: [${Array.from(honorNames).join(', ')}]`,
      );
    }
  }
});

test('roster satisfies schema and classification helpers categorize entries', async () => {
  const { Ajv2020 } = await import('ajv/dist/2020.js');
  const rosterData = JSON.parse(
    readFileSync(new URL('../public/data.json', import.meta.url), 'utf8'),
  );
  assert.ok(Array.isArray(rosterData));
  const schema = JSON.parse(
    readFileSync(new URL('../public/roster.schema.json', import.meta.url), 'utf8'),
  );
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  assert.ok(validate(rosterData), JSON.stringify(validate.errors?.slice(0, 5)));

  assert.equal(isLabEntry({ institutionType: 'Public research institute' }), true);
  assert.equal(isLabEntry({ institutionType: 'Corporate research lab' }), false);
  assert.equal(isLabEntry({ track: 'Government & Defense' }), true);
  assert.equal(isLabEntry({ institutionType: 'Policy & international organization' }), true);
  assert.equal(isCorporatePolicyEntry({ institutionType: 'Corporate research lab' }), true);
  assert.equal(
    isCorporatePolicyEntry({ institutionType: 'Policy & international organization' }),
    false,
  );
  assert.equal(isCorporatePolicyEntry({ track: 'Industry Research' }), true);
  assert.equal(isCorporatePolicyEntry({ institutionType: 'Public research institute' }), false);

  // Sector membership comes from institutionType and track alone; each person has exactly one.
  const corporate = {
    institutionType: 'Corporate research lab',
    track: 'Industry Research',
  } as const;
  const defense = {
    institutionType: 'Public research institute',
    track: 'Government & Defense',
  } as const;
  const institute = {
    institutionType: 'Public research institute',
    track: 'Research',
  } as const;
  const university = { track: 'Tenure-line' } as const;
  assert.deepEqual([corporate, defense, institute, university].map(sectorOf), [
    'industry',
    'labs',
    'labs',
    'academia',
  ]);
  // The sectors partition the roster, and the derived counts add up to it.
  const counts = { academia: 0, labs: 0, industry: 0 };
  for (const person of roster) counts[sectorOf(person)] += 1;
  assert.equal(counts.academia + counts.labs + counts.industry, roster.length);
  assert.ok(counts.academia > 0 && counts.labs > 0 && counts.industry > 0);
});

test('labs.html and industry.html redirect to the sector filter on the single directory page', () => {
  for (const sector of ['labs', 'industry']) {
    const html = readFileSync(new URL(`../${sector}.html`, import.meta.url), 'utf8');
    assert.match(html, new RegExp(`http-equiv="refresh" content="0; url=\\./\\?sector=${sector}"`));
    assert.match(html, new RegExp(`location\\.replace\\('\\./\\?sector=${sector}'`));
    assert.match(html, /name="robots" content="noindex"/);
    assert.doesNotMatch(html, /rel="canonical"/);
    assert.doesNotMatch(html, /data-roster/);
  }
});

test('lab and company teams take their field from research areas when the department maps to nothing', () => {
  assert.equal(
    fieldOf('Alignment Science', 'Anthropic', ['AI Alignment', 'AI Safety']),
    'Computer & Information Sciences',
  );
  assert.equal(
    fieldOf('Global Security Directorate', 'Lawrence Livermore National Laboratory', [
      'Countering WMD Threats',
      'Chemical and Biological Defense',
    ]),
    'Law & Public Affairs',
  );
  assert.equal(
    fieldOf('Science Directorate', undefined, ['Atmospheric Science']),
    'Earth & Environmental Sciences',
  );
  assert.equal(
    fieldOf('Computer Science', undefined, ['Monetary Policy']),
    'Computer & Information Sciences',
  );
  for (const person of roster.filter((p) => sectorOf(p) !== 'academia'))
    assert.notEqual(
      fieldOf(person.department, person.university, person.researchAreas),
      'Others',
      person.id,
    );
});
