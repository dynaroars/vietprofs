import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderFunFacts, renderGrowthHistory, renderHealthPanel } from '../src/insights.ts';
import { isVietnameseInstitution } from '../src/alma-mater.ts';
import { abbreviateInsightText } from '../src/utils.ts';
import { buildTopCities, filterRoster, type RosterEntry } from '../src/data.ts';

const sampleRoster: RosterEntry[] = [
  {
    id: 'vp-0001',
    name: 'Thanh Nguyen',
    university: 'Stanford University',
    department: 'Computer Science',
    city: 'Stanford',
    state: 'California',
    country: 'United States',
    profileUrl: 'https://cs.stanford.edu/tnguyen',
    portrait: 'portraits/0001-thanh-nguyen.webp',
    undergradInstitution: 'Hanoi University of Science and Technology',
    phdInstitution: 'Stanford University',
    phdYear: 2015,
  },
  {
    id: 'vp-0002',
    name: 'Hoa Tran',
    university: 'University of Cambridge',
    department: 'Economics',
    city: 'Cambridge',
    country: 'United Kingdom',
    profileUrl: 'https://cam.ac.uk/htran',
  },
];

test('renderHealthPanel renders the roster health tables without undefined or null', () => {
  const html = renderHealthPanel(sampleRoster, '/', true);
  assert.ok(html.includes('health-panel-dashboard'));
  assert.ok(html.includes('Data Health &amp; HTML Inventory'));
  assert.ok(html.includes('Generated HTML Inventory'));
  assert.ok(html.includes('6 pages'));
  assert.doesNotMatch(html, /Project Complexity|LoC|github-status-card|growth-chart/);
  assert.match(html, /href="\/connections\.html"/);
  assert.match(html, /href="\/submit\.html"/);
  assert.match(html, /href="\/404\.html"/);

  assert.ok(!html.includes('undefined'), 'health panel contains undefined');
  assert.ok(!html.includes('null'), 'health panel contains null');
  assert.ok(!html.includes('NaN'), 'health panel contains NaN');

  // Escapes baseUrl against attribute injection.
  const injected = renderHealthPanel(sampleRoster, '/"><img src=x>/', false);
  assert.ok(!injected.includes('"><img'));
});

test('renderGrowthHistory renders metrics, deltas, sparklines, and daily snapshots', () => {
  const history = [
    { date: '2026-10-01', count: 10, institutions: 5, codeLines: 1000 },
    { date: '2026-10-02', count: 12, institutions: 6, codeLines: 900 },
    { date: '2026-10-11', count: 20, institutions: 8, codeLines: 500 },
  ];
  const html = renderHealthPanel(sampleRoster, '/', true, history);
  assert.match(html, /Project &amp; Archive Growth History/);
  assert.match(html, /Roster records/);
  assert.match(html, /Codebase \(src\/ LOC\)/);
  assert.match(html, /-500 \(-50%\)/);
  assert.match(html, /class="sparkline"/);
  assert.match(html, /View all 3 daily snapshots/);
  assert.doesNotMatch(html, /\+-|NaN|undefined/);
  assert.equal(renderGrowthHistory([]), '');
  assert.equal(renderGrowthHistory(history.slice(0, 1)), '');
});

test('renderFunFacts renders global and regional stats tables cleanly', () => {
  const worldHtml = renderFunFacts(sampleRoster, { selectedLocation: 'World' });
  assert.match(worldHtml, /DIASPORA INSIGHTS/);
  assert.match(worldHtml, /Host Countries/);
  assert.match(worldHtml, /data-country="United States"/);
  assert.match(worldHtml, /data-field="Computer &amp; Information Sciences"/);
  assert.match(worldHtml, /Top Vietnamese Alma Maters/);
  assert.doesNotMatch(worldHtml, /undefined|NaN|world-map-svg/);

  const usHtml = renderFunFacts(sampleRoster, { selectedLocation: 'United States' });
  assert.match(usHtml, /U\.S\. States &amp; Territories/);
  assert.match(usHtml, /data-state="CA"/);
});

test('isVietnameseInstitution identifies Vietnamese alma maters and excludes overseas look-alikes', () => {
  assert.equal(isVietnameseInstitution('Hanoi University of Science and Technology'), true);
  assert.equal(isVietnameseInstitution('VNU University of Science'), true);
  assert.equal(isVietnameseInstitution('Stanford University'), false);
  assert.equal(isVietnameseInstitution('Tokyo University of Agriculture'), false);
  assert.equal(isVietnameseInstitution('UiT The Arctic University of Norway'), false);
  assert.equal(isVietnameseInstitution(undefined), false);
});

test('buildTopCities groups researchers by city across international state variants', () => {
  const mixedCities: RosterEntry[] = [
    {
      ...sampleRoster[0],
      id: 'vp-91010',
      city: 'Melbourne',
      state: 'Victoria',
      country: 'Australia',
    },
    { ...sampleRoster[0], id: 'vp-91011', city: 'Melbourne', state: 'VIC', country: 'Australia' },
    {
      ...sampleRoster[0],
      id: 'vp-91012',
      city: 'Melbourne',
      state: undefined,
      country: 'Australia',
    },
    { ...sampleRoster[0], id: 'vp-91013', city: 'Montreal', state: 'Quebec', country: 'Canada' },
    { ...sampleRoster[0], id: 'vp-91014', city: 'Montréal', state: 'QC', country: 'Canada' },
    {
      ...sampleRoster[0],
      id: 'vp-91015',
      city: 'Arlington',
      state: 'TX',
      country: 'United States',
    },
    {
      ...sampleRoster[0],
      id: 'vp-91016',
      city: 'Arlington',
      state: 'VA',
      country: 'United States',
    },
  ];
  const topCities = buildTopCities(mixedCities, 10);
  assert.equal(topCities.filter((c) => c.country === 'Australia').length, 1);
  assert.equal(topCities.find((c) => c.country === 'Australia')?.count, 3);
  assert.equal(topCities.filter((c) => c.country === 'Canada').length, 1);
  assert.equal(topCities.find((c) => c.country === 'Canada')?.count, 2);

  const melbourneMatches = filterRoster(mixedCities, { query: 'Melbourne', searchScope: 'city' });
  assert.equal(melbourneMatches.length, 3);

  assert.equal(abbreviateInsightText('Electrical & Computer Eng.'), 'ECE');
  assert.equal(abbreviateInsightText('Civil & Environmental Eng.'), 'CEE');
});
