import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  renderHealthPanel,
  renderGrowthChart,
  renderCityHubs,
  renderDiasporaSnapshot,
  buildDiasporaSnapshotMarkdown,
  computeDiasporaSnapshot,
  renderDistributionCharts,
  relativeHeatTier,
} from '../src/insights.ts';
import { renderWorldMap } from '../src/world-map.ts';
import { abbreviateInsightText } from '../src/utils.ts';
import { buildTopCities, filterRoster, type RosterEntry } from '../src/data.ts';

const sampleRoster: RosterEntry[] = [
  {
    id: 'vp-0001',
    name: 'Thanh Nguyen',
    university: 'Stanford University',
    department: 'Computer Science',
    country: 'United States',
    profileUrl: 'https://cs.stanford.edu/tnguyen',
    portrait: 'portraits/0001-thanh-nguyen.webp',
    phdInstitution: 'Stanford University',
    phdYear: 2015,
  },
  {
    id: 'vp-0002',
    name: 'Hoa Tran',
    university: 'University of Cambridge',
    department: 'Economics',
    country: 'United Kingdom',
    profileUrl: 'https://cam.ac.uk/htran',
  },
];

test('relativeHeatTier assigns correct shading buckets relative to max', () => {
  assert.equal(relativeHeatTier(0, 100), 0);
  assert.equal(relativeHeatTier(5, 100), 1);
  assert.equal(relativeHeatTier(20, 100), 2);
  assert.equal(relativeHeatTier(50, 100), 3);
  assert.equal(relativeHeatTier(80, 100), 4);
});

test('renderHealthPanel renders the roster health dashboard without undefined or null', () => {
  const html = renderHealthPanel(sampleRoster, '/', true);
  assert.ok(html.includes('health-panel-dashboard'));
  assert.ok(html.includes('System Health &amp; Verification'));
  assert.ok(html.includes('Generated HTML Inventory'));
  assert.ok(html.includes('6 pages'));
  assert.doesNotMatch(html, /Project Complexity|LoC|github-status-card|growth-chart/);
  assert.match(html, /href="\/connections\.html"/);
  assert.match(html, /href="\/submit\.html"/);
  assert.match(html, /href="\/404\.html"/);

  assert.ok(!html.includes('undefined'), 'health panel contains undefined');
  assert.ok(!html.includes('null'), 'health panel contains null');
  assert.ok(!html.includes('NaN'), 'health panel contains NaN');
});

test('growth history switches metrics, handles declining code size, and spaces points by date', () => {
  const history = [
    { date: '2026-10-01', count: 10, codeLines: 1000 },
    { date: '2026-10-02', count: 12, codeLines: 900 },
    { date: '2026-10-11', count: 20, codeLines: 500 },
  ];
  const html = renderHealthPanel(sampleRoster, '/', true, history, 'codeLines');
  assert.match(html, /Project &amp; Archive Growth History/);
  assert.match(html, /data-metric="codeLines"/);
  assert.match(html, /-50%/);
  assert.doesNotMatch(html, /\+-|NaN|undefined|complexity-card/);
  assert.match(html, /cx="70.4"/);
  assert.equal((html.match(/class="growth-metric-btn/g) ?? []).length, 6);
  assert.match(renderGrowthChart(history), /data-metric="count"/);
  assert.equal(renderGrowthChart([]), '');
  assert.equal(renderGrowthChart(history.slice(0, 1)), '');
});

test('buildTopCities and renderCityHubs group researchers by city with institution counts', () => {
  const cityRoster: RosterEntry[] = [
    {
      id: 'vp-0010',
      name: 'An Nguyen',
      university: 'MIT',
      department: 'CS',
      city: 'Boston',
      state: 'Massachusetts',
      country: 'United States',
      track: 'Tenure-line',
      profileUrl: 'https://mit.edu/an',
    },
    {
      id: 'vp-0011',
      name: 'Binh Tran',
      university: 'Harvard University',
      department: 'Economics',
      city: 'Boston',
      state: 'Massachusetts',
      country: 'United States',
      track: 'Tenure-line',
      profileUrl: 'https://harvard.edu/bt',
    },
    {
      id: 'vp-0012',
      name: 'Chi Le',
      university: 'University of Melbourne',
      department: 'Physics',
      city: 'Melbourne',
      state: 'Victoria',
      country: 'Australia',
      track: 'Tenure-line',
      profileUrl: 'https://unimelb.edu.au/cl',
    },
  ];

  const hubs = buildTopCities(cityRoster, 5);
  assert.equal(hubs[0].city, 'Boston');
  assert.equal(hubs[0].count, 2);
  assert.equal(hubs[0].institutions, 2);

  const html = renderCityHubs(cityRoster);
  assert.match(html, /Boston, MA/);
  assert.match(html, /2 orgs/);
  assert.match(html, /data-scope="city"/);

  const cityMatches = filterRoster(cityRoster, { query: 'Boston', searchScope: 'city' });
  assert.equal(cityMatches.length, 2);
});

test('renderDiasporaSnapshot and buildDiasporaSnapshotMarkdown support English and Vietnamese', () => {
  const enHtml = renderDiasporaSnapshot(sampleRoster, 'en');
  assert.match(enHtml, /State of the Vietnamese Research Diaspora/);
  assert.match(enHtml, /data-snapshot-lang="vi"/);
  assert.doesNotMatch(enHtml, /undefined|NaN/);

  const viHtml = renderDiasporaSnapshot(sampleRoster, 'vi');
  assert.match(viHtml, /Toàn cảnh Cộng đồng Nghiên cứu Việt Nam ở Nước ngoài/);
  assert.match(viHtml, /Sao chép tóm tắt/);
  assert.doesNotMatch(viHtml, /undefined|NaN/);

  const mdEn = buildDiasporaSnapshotMarkdown(sampleRoster, 'en');
  assert.match(mdEn, /# State of the Vietnamese Research Diaspora/);
  const mdVi = buildDiasporaSnapshotMarkdown(sampleRoster, 'vi');
  assert.match(mdVi, /Tóm tắt Cộng đồng Nghiên cứu Việt Nam/);
});

test('insights charts, city aggregation, world map, and health escaping handle edge cases', () => {
  // Unsorted track counts (e.g. Industry sector) must never overflow bar widths above 100%.
  const industryRoster: RosterEntry[] = [
    { ...sampleRoster[0], id: 'vp-91001', track: 'Deceased' },
    { ...sampleRoster[0], id: 'vp-91002', track: 'Industry Research' },
    { ...sampleRoster[0], id: 'vp-91003', track: 'Industry Research' },
    { ...sampleRoster[0], id: 'vp-91004', track: 'Industry Research' },
  ];
  const distHtml = renderDistributionCharts(industryRoster, false);
  for (const match of distHtml.matchAll(/width:\s*([^;]+)%/g)) {
    const pct = Number(match[1]);
    assert.ok(pct >= 0 && pct <= 100, `Unexpected bar width ${pct}%`);
  }

  // renderHealthPanel escapes baseUrl against attribute injection.
  const injected = renderHealthPanel(sampleRoster, '/"><img src=x>/', false);
  assert.ok(!injected.includes('"><img'));

  // Non-U.S. cities merge across state variants & diacritics; U.S. cities stay distinct per state.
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
  assert.equal(computeDiasporaSnapshot(mixedCities).cities, 4);

  // World map highlights 'US' case-insensitively, recognizes Laos, and prefixes IDs when asked.
  const laosRoster: RosterEntry[] = [
    ...sampleRoster,
    { ...sampleRoster[0], id: 'vp-91017', country: 'Laos' },
  ];
  const mapHtml = renderWorldMap(laosRoster, 'US', 'regional-');
  assert.match(mapHtml, /id="regional-world-map-section"/);
  assert.match(mapHtml, /id="regional-map-country-us"[^>]*is-selected/);
  assert.match(mapHtml, /data-country="Laos"[^>]*data-count="1"/);

  // Insight text abbreviations handle trailing periods cleanly.
  assert.equal(abbreviateInsightText('Electrical & Computer Eng.'), 'ECE');
  assert.equal(abbreviateInsightText('Civil & Environmental Eng.'), 'CEE');
});
