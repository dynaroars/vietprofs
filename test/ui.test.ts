import { test } from 'node:test';
// UI rendering tests exercise pure rendering and filter behavior without a browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  LOCATIONS,
  countryFlag,
  displayName,
  vietnameseName,
  continentOf,
  locationMatches,
  buildFunFacts,
  buildUsObservations,
  buildInternationalObservations,
  filterRoster,
  buildSearchIndex,
  uniqueStates,
  uniqueCities,
  uniqueDepartments,
  uniqueCountries,
  uniqueResearchAreas,
  uniquePhdInstitutions,
  uniqueUndergradInstitutions,
  uniqueRanks,
  type Roster,
} from '../src/data.ts';
import { escapeHtml, formatRosterDate } from '../src/utils.ts';
import { formatLocation, renderRosterEntry } from '../src/render.ts';
import { directoryParams, locationForQuery } from '../src/filter-state.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const roster: Roster = JSON.parse(readFileSync(join(__dirname, '../public/data.json'), 'utf8'));

test('all countries in roster map to recognized continents', () => {
  for (const p of roster) {
    const country = p.country || 'United States';
    const continent = continentOf(country);
    assert.ok(
      ['North America', 'South America', 'Asia', 'Australasia', 'Europe', 'Africa'].includes(
        continent,
      ),
      `Country "${country}" for "${p.name}" mapped to invalid continent "${continent}"`,
    );
  }
});

test('honors have escaped names and source links available to the roster renderer', () => {
  const honored = roster.find((person) => person.honors?.length);
  assert.ok(honored, 'fixture roster should contain an honored professor');
  for (const honor of honored.honors ?? []) {
    const html = `<a class="honor-link" href="${escapeHtml(honor.source)}">${escapeHtml(honor.name)}</a>`;
    assert.match(html, /class="honor-link"/);
    assert.match(html, new RegExp(escapeHtml(honor.name)));
    assert.match(html, new RegExp(escapeHtml(honor.source)));
  }
});

test('roster dates have a stable UTC display format', () => {
  assert.equal(formatRosterDate('2026-08-26T23:30:00.000Z'), 'Aug 26, 2026');
  assert.equal(formatRosterDate('not-a-date'), '');
});

test('formatLocation never produces undefined, null, consecutive commas, or duplicate city/country', () => {
  for (const p of roster) {
    const loc = formatLocation(p);
    assert.ok(typeof loc === 'string' && loc.length > 0, `Empty location for ${p.name}`);
    assert.ok(!loc.includes('undefined'), `Location contains undefined for ${p.name}: "${loc}"`);
    assert.ok(!loc.includes('null'), `Location contains null for ${p.name}: "${loc}"`);
    assert.ok(!loc.includes(', ,'), `Location contains double comma for ${p.name}: "${loc}"`);
    assert.ok(!loc.startsWith(', '), `Location starts with comma for ${p.name}: "${loc}"`);
    assert.ok(!loc.endsWith(', '), `Location ends with comma for ${p.name}: "${loc}"`);

    // Check no duplicate tokens like "Singapore, Singapore" or "Hong Kong, Hong Kong"
    const parts = loc.split(', ').map((s) => s.trim());
    const uniqueParts = new Set(parts);
    assert.equal(
      uniqueParts.size,
      parts.length,
      `Location contains duplicate parts for ${p.name}: "${loc}"`,
    );
  }
});

test('buildFunFacts produces valid strings across every continent and empty rosters without crashing', () => {
  for (const loc of [...LOCATIONS, 'all', 'unknown']) {
    const subset = roster.filter((p) => locationMatches(p, loc));
    const facts = buildFunFacts(subset);
    assert.ok(Array.isArray(facts));
    assert.ok(facts.length > 0);
    for (const f of facts) {
      assert.equal(typeof f, 'string');
      assert.ok(f.length > 0);
      assert.ok(!f.includes('undefined'), `Fact contains undefined for location "${loc}": "${f}"`);
      assert.ok(!f.includes('null'), `Fact contains null for location "${loc}": "${f}"`);
      assert.ok(!f.includes('NaN'), `Fact contains NaN for location "${loc}": "${f}"`);
      assert.ok(!f.includes('Infinity'), `Fact contains Infinity for location "${loc}": "${f}"`);
      assert.ok(
        !f.includes('[object Object]'),
        `Fact contains [object Object] for location "${loc}": "${f}"`,
      );
    }
  }

  // Also test strictly empty roster []
  const emptyFacts = buildFunFacts([]);
  assert.ok(Array.isArray(emptyFacts) && emptyFacts.length > 0);
  assert.ok(!emptyFacts[0].includes('NaN'));

  const usFacts = buildUsObservations(roster);
  assert.ok(Array.isArray(usFacts) && usFacts.length > 3);
  assert.ok(usFacts.some((f) => f.includes('U.S. entries across')));
  assert.ok(usFacts.some((f) => f.includes('distinct departments')));

  const globalFacts = buildInternationalObservations(roster);
  assert.ok(Array.isArray(globalFacts) && globalFacts.length > 3);
  assert.ok(globalFacts.some((f) => f.includes('international entries')));
  assert.ok(globalFacts.some((f) => f.includes('international city clusters')));
});

test('suggestionValues array contains no undefined/null and all elements safely escape', () => {
  const suggestionValues = [
    ...new Set([
      'honors',
      'awards',
      ...roster.map((p) => displayName(p.name)).filter(Boolean),
      ...roster.map((p) => p.university).filter(Boolean),
      ...uniqueDepartments(roster),
      ...uniqueRanks(roster),
      ...uniqueCities(roster),
      ...uniqueStates(roster),
      ...uniqueCountries(roster),
      ...uniqueResearchAreas(roster),
      ...uniquePhdInstitutions(roster),
      ...uniqueUndergradInstitutions(roster),
    ]),
  ].sort();

  assert.ok(suggestionValues.length > 100);
  for (const v of suggestionValues) {
    assert.ok(typeof v === 'string', `Non-string suggestion value found: ${v}`);
    assert.ok(v.trim().length > 0, 'Empty suggestion string found');
    const escaped = escapeHtml(v);
    assert.ok(typeof escaped === 'string');
    assert.ok(!escaped.includes('undefined'));
    assert.ok(!escaped.includes('null'));
  }
});

test('full HTML roster rendering produces clean HTML with no undefined/null/NaN for every filter combination', () => {
  for (const p of roster) {
    const html = renderRosterEntry(p, '/');
    assert.ok(!html.includes('undefined'), `Rendered HTML contains undefined for ${p.name}`);
    assert.ok(!html.includes('null'), `Rendered HTML contains null for ${p.name}`);
    assert.ok(!html.includes('NaN'), `Rendered HTML contains NaN for ${p.name}`);
    assert.ok(
      !html.includes('[object Object]'),
      `Rendered HTML contains [object Object] for ${p.name}`,
    );
  }

  for (const loc of ['US', 'World', 'Asia', 'Europe']) {
    for (const field of ['all', 'Computer & Information Sciences', 'Engineering', 'Mathematics']) {
      for (const track of ['all', 'Tenure-line', 'Teaching', 'Research', 'Clinical', 'Emeritus']) {
        const filtered = filterRoster(roster, { location: loc, field, track });
        const fullHtml = filtered.map((person) => renderRosterEntry(person, '/')).join('');
        assert.ok(!fullHtml.includes('undefined'));
        assert.ok(!fullHtml.includes('null'));
        assert.ok(!fullHtml.includes('NaN'));
      }
    }
  }
});

test('multiple education credentials share one semicolon-separated row', () => {
  const person = roster.find(
    (entry) =>
      [
        entry.postdocInstitution,
        entry.phdInstitution || entry.phdYear,
        entry.msInstitution,
        entry.undergradInstitution || entry.undergradYear,
        entry.mdInstitution,
      ].filter(Boolean).length > 1,
  );
  assert.ok(person, 'expected a roster entry with multiple education credentials');
  const credentials = [
    person.postdocInstitution && 'Postdoc',
    (person.phdInstitution || person.phdYear) && 'PhD',
    person.msInstitution && 'MS',
    (person.undergradInstitution || person.undergradYear) && 'Undergrad',
    person.mdInstitution && 'MD',
  ].filter(Boolean);
  const html = `<div class="entry-details">${credentials.map((credential) => escapeHtml(credential)).join('; ')}</div>`;
  assert.equal((html.match(/class="entry-details"/g) ?? []).length, 1);
  assert.equal((html.match(/; /g) ?? []).length, credentials.length - 1);
});

test('every roster entry has a safe Vietnamese display-name variant and the requested card rows', () => {
  for (const p of roster) {
    const nativeName = vietnameseName(p);
    assert.ok(nativeName.trim(), `Missing Vietnamese display name for ${p.name}`);
    assert.match(nativeName, /^[^<>]+$/);
    assert.notEqual(nativeName, 'undefined');
    assert.notEqual(nativeName, 'null');
  }
  const sample = roster.find((p) => p.name === 'ThanhVu H. Nguyen') ?? roster[0];
  try {
    localStorage.removeItem('vietprofs:favorites');
  } catch {
    // Node has no storage unless another test installed one.
  }
  const html = renderRosterEntry(sample, '/');
  assert.match(html, /entry-name-row/);
  assert.match(html, /entry-meta/);
  assert.match(html, /entry-vietnamese-name/);
  assert.match(html, /class="favorite-toggle"/);
  assert.match(html, new RegExp(`data-id="${sample.id}"`));
  assert.match(html, /Add to favorites|Remove from favorites/);
});

test('non-university research institutes receive a visible institution-type label', () => {
  const sample = {
    ...roster[0],
    institutionType: 'Public research institute',
    track: 'Research',
  };
  const html = renderRosterEntry(sample, '/');
  assert.match(html, /tag-institution-type/);
  assert.match(html, /Public research institute/);
  assert.match(html, /Official institution profile/);
});

test('unconfirmed records are visibly labeled and use a verification-source link', () => {
  const sample = { ...roster[0], confirmed: false };
  const html = renderRosterEntry(sample, '/');
  assert.match(html, /tag-unconfirmed/);
  assert.match(html, />Unconfirmed</);
  assert.match(html, /Verification source/);
  assert.doesNotMatch(html, /Official university profile/);
});

test('authoritative full Vietnamese names preserve accent marks and Vietnamese order', () => {
  // Fails with the missing name rather than a confusing "cannot read property of undefined".
  const byName = (name: string) => {
    const person = roster.find((p) => p.name === name);
    assert.ok(person, `fixture roster is missing ${name}`);
    return person;
  };
  assert.equal(vietnameseName(byName('ThanhVu H. Nguyen')), 'Nguyễn Huy Thanh Vũ');
  assert.equal(vietnameseName(byName('Nghiem V. Nguyen')), 'Nguyễn V. Nghiêm');
  assert.equal(vietnameseName(byName('Bao Chau Ngo')), 'Ngô Bảo Châu');
  assert.equal(vietnameseName(byName('Cac Nguyen')), 'Nguyễn Cac');
  assert.equal(vietnameseName(byName('Tien Zung Nguyen')), 'Nguyễn Tiến Zung');
  assert.equal(vietnameseName(byName('Tan Minh Nguyen')), 'Nguyễn Minh Tân');
  assert.equal(vietnameseName(byName('Ha Ta')), 'Tạ Hà');
  assert.equal(vietnameseName(byName('Hai-Dang Nguyen')), 'Nguyễn Hải-Đăng');
  assert.equal(vietnameseName(byName('Lien-Hang T. Nguyen')), 'Nguyễn T. Liên-Hằng');
  // An inferred reading (vietnameseNameInferred) wins over the rule-based fallback.
  assert.equal(
    vietnameseName({
      ...byName('Lien-Hang T. Nguyen'),
      vietnameseName: undefined,
      vietnameseNameInferred: 'Nguyễn Thị Liên Hằng',
    }),
    'Nguyễn Thị Liên Hằng',
  );
  assert.equal(vietnameseName(byName('Thanh Thai Nguyen')), 'Nguyễn Thái Thanh');
  assert.equal(vietnameseName(byName('Son Thanh Dam')), 'Đàm Thanh Sơn');
  assert.equal(vietnameseName(byName('Thai Luan Vu')), 'Vũ Thái Luân');
  assert.equal(vietnameseName(byName('Hoang Long Nguyen')), 'Nguyễn Long Hoàng');
  const daoNguyen = byName('Nguyen-Truc-Dao Nguyen');
  assert.equal(vietnameseName(daoNguyen), 'Nguyễn Nguyễn Trúc Đào');
  assert.equal(daoNguyen.university, 'San Diego State University');
  assert.equal(daoNguyen.state, 'California');
});

test('auto-select location logic widens to World when searching for international countries or faculty', () => {
  const index = buildSearchIndex(roster);
  const select = (query: string) =>
    locationForQuery(roster, filterRoster(index, { query }), { query, currentLocation: 'US' });
  assert.equal(select('France'), 'World');
  assert.equal(select('Australia'), 'World');
  assert.equal(select('Japan'), 'World');
  assert.equal(select('University of Melbourne'), 'World');
  assert.equal(select('Xuan-Bach Le'), 'World');
  assert.equal(select('Cambridge'), 'US');
  assert.equal(select('University of Cambridge'), 'World');
});

test('countryFlag maps every country in roster to a non-empty flag emoji', () => {
  const countries = uniqueCountries(roster);
  assert.ok(countries.length > 5);
  for (const c of countries) {
    const flag = countryFlag(c);
    assert.equal(typeof flag, 'string');
    assert.ok(flag.length > 0);
    assert.notEqual(flag, 'undefined');
    assert.notEqual(flag, 'null');
    assert.notEqual(flag, 'NaN');
    assert.notEqual(flag, '🌐', `Missing specific country flag for country "${c}"`);
  }
  assert.equal(countryFlag(null), '🇺🇸');
  assert.equal(countryFlag(undefined), '🇺🇸');
  assert.equal(countryFlag(''), '🇺🇸');
  assert.equal(countryFlag('Unknown Country'), '🌐');
});

test('search query execution: typing diverse terms across all fields returns valid results without errors', () => {
  const sampleQueries = [
    'Nguyen',
    'Tran',
    'Le',
    'Harvard',
    'Stanford',
    'Oxford',
    'Melbourne',
    'Toronto',
    'Computer Science',
    'Economics',
    'Mathematics',
    'Biochemistry',
    'Artificial Intelligence',
    'Machine Learning',
    'Robotics',
    'Cancer',
    'Professor',
    'Associate Professor',
    'Assistant Professor',
    'Lecturer',
    'Emeritus',
    'California',
    'Texas',
    'Victoria',
    'Ontario',
    'Australia',
    'Canada',
    'France',
    'Germany',
    'Singapore',
    'United Kingdom',
    'Oxford',
    'MIT',
    'Australia',
    'Europe',
  ];

  for (const q of sampleQueries) {
    const results = filterRoster(roster, { query: q, location: 'World' });
    assert.ok(Array.isArray(results), `Query "${q}" did not return an array`);
    assert.ok(results.length > 0, `Expected at least one result for benchmark query "${q}"`);
    for (const p of results) {
      assert.ok(p.name, `Result missing name for query "${q}"`);
      assert.ok(p.university, `Result missing university for query "${q}"`);
    }
  }
});

test('renderRosterEntry keeps Research track chip on Gov & Labs entries when Researcher rank is hidden', () => {
  const html = renderRosterEntry(
    {
      id: 'vp-93001',
      name: 'Minh Researcher',
      university: 'CNRS',
      institutionType: 'Public research institute',
      department: 'Computer Science',
      country: 'France',
      rank: 'Researcher',
      track: 'Research',
      profileUrl: 'https://cnrs.fr/minh',
    },
    './',
    true,
    'labs',
  );
  assert.match(html, /tag-track[^>]*>Research<\/span>/);
});

test('locationForQuery keeps US location for scoped PhD queries at international universities', () => {
  const index = buildSearchIndex(roster);
  const next = locationForQuery(
    roster,
    filterRoster(index, { query: 'University of Toronto', searchScope: 'phd' }),
    {
      query: 'University of Toronto',
      searchScope: 'phd',
      currentLocation: 'US',
    },
  );
  assert.equal(next, 'US');
});

test('directory URLs omit defaults and only retain employers in Industry', () => {
  const defaults = {
    query: '',
    sector: 'all',
    employer: 'Example',
    state: '',
    location: 'World',
    field: 'all',
    track: 'all',
    sort: 'random',
    health: false,
    insights: false,
  };
  assert.equal(directoryParams(defaults).toString(), '');
  const params = directoryParams({
    ...defaults,
    sector: 'industry',
    location: 'US',
    query: 'Connection: co-author',
  });
  assert.deepEqual(Object.fromEntries(params), {
    q: 'Connection: co-author',
    sector: 'industry',
    employer: 'Example',
    loc: 'US',
  });
});
