import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  fieldPath,
  fieldRegionPath,
  fieldSlug,
  hasEnoughPeopleForIndexedHub,
  hasEnoughPeopleForRosterHub,
  personPath,
  regionPath,
  regionSlug,
  type Roster,
  universityPath,
} from '../src/data.ts';

const roster = JSON.parse(
  await readFile(new URL('../public/data.json', import.meta.url), 'utf8'),
) as Roster;

test('every roster entry has a unique, immutable static profile path', () => {
  const ids = roster.map((person) => person.id);
  assert.equal(new Set(ids).size, roster.length);
  for (const person of roster) {
    assert.match(person.id, /^vp-\d{4,}$/);
    assert.equal(personPath(person.id), `people/${person.id}.html`);
  }
});

test('discipline and region hub paths generate clean canonical filenames', () => {
  assert.equal(fieldSlug('Computer & Information Sciences'), 'computer-and-information-sciences');
  assert.equal(
    fieldPath('Computer & Information Sciences'),
    'fields/computer-and-information-sciences.html',
  );
  assert.equal(regionSlug('North America'), 'north-america');
  assert.equal(regionPath('North America'), 'regions/north-america.html');
  assert.equal(regionSlug('United States'), 'united-states');
  assert.equal(regionPath('United States'), 'regions/united-states.html');
  assert.equal(fieldRegionPath('Health Sciences', 'Japan'), 'regions/japan/health-sciences.html');
  assert.equal(
    universityPath('University of California, San Diego'),
    'universities/university-of-california-san-diego.html',
  );
  assert.equal(hasEnoughPeopleForRosterHub(2), false);
  assert.equal(hasEnoughPeopleForRosterHub(3), true);
  assert.equal(hasEnoughPeopleForIndexedHub(9), false);
  assert.equal(hasEnoughPeopleForIndexedHub(10), true);
});

test('generated profile pages use shared styles without page-specific CSS', async () => {
  const generator = await readFile(
    new URL('../scripts/generate-profile-pages.ts', import.meta.url),
    'utf8',
  );
  const stylesheet = await readFile(new URL('../public/profile.css', import.meta.url), 'utf8');
  const sourceStylesheet = await readFile(new URL('../src/style.css', import.meta.url), 'utf8');
  const sharedStylesheet = await readFile(new URL('../src/roars-ui.css', import.meta.url), 'utf8');
  assert.match(
    generator,
    /<link rel="stylesheet" href="\$\{opts\.rootPrefix\}profile\.css\?v=\$\{assetVersion\.css\}">/,
  );
  assert.doesNotMatch(generator, /<style>/);
  assert.equal(
    stylesheet,
    `${sharedStylesheet}\n${sourceStylesheet.replace("@import './roars-ui.css';\n", '')}`,
  );
  assert.match(generator, /class="submission-link"/);
  assert.match(generator, /renderAddFab\(editUrl\)/);
  assert.match(generator, /renderAddFab\(`\$\{rootPrefix\}submit\.html`\)/);
  assert.match(generator, /University hub path collision/);
  assert.match(generator, /class="brand-logo" src="\$\{site\}vietprofs-bamboo-v\.svg"/);
  assert.match(
    generator,
    /rel="icon" type="image\/svg\+xml" href="\$\{opts\.rootPrefix\}vietprofs-bamboo-v\.svg"/,
  );
  assert.match(
    sharedStylesheet,
    /:root\s*{[^}]*--bamboo-green: #2e9e64;[^}]*--bamboo-green-hover: #1d7a4c;/s,
  );
  assert.match(
    sourceStylesheet,
    /\.submission-link\s*{[^}]*background: var\(--bamboo-green\);[^}]*color: #ffffff;/s,
  );
  const submitStylesheet = await readFile(new URL('../src/submit.css', import.meta.url), 'utf8');
  assert.doesNotMatch(stylesheet, /\.growth-chart|\.submit-form|\.network-toolbar/);
  assert.match(
    submitStylesheet,
    /\.submit-btn\s*{[^}]*background: var\(--bamboo-green\);[^}]*color: #ffffff;/s,
  );
  assert.match(generator, /countryFlag/);
  assert.match(generator, /class="loc-badge"/);
  assert.match(generator, /class="country-flag"/);
  assert.match(generator, /class="man-page"/);
  assert.match(generator, /PROFILE_ICON/);
  assert.match(generator, /PERSONAL_SITE_ICON/);
  assert.match(generator, /SCHOLAR_ICON/);
  assert.match(generator, /LINKEDIN_ICON/);
  assert.match(generator, /<svg viewBox="0 0 24 24" aria-hidden="true">\$\{icon\}<\/svg>/);
  assert.match(generator, />SYNOPSIS</);
  assert.match(generator, />ROSTER METADATA</);
  const seeAlso = await readFile(new URL('../src/see-also.ts', import.meta.url), 'utf8');
  assert.match(generator, /renderSeeAlso\(site\)/);
  assert.match(seeAlso, />SEE ALSO</);
  assert.match(seeAlso, /connections\.html/);
  assert.match(generator, />CONNECTIONS</);
  assert.match(generator, /SAME UNIVERSITY/);
  assert.match(generator, /SAME ORGANIZATION/);
  assert.match(generator, />SAME FIELD</);
  assert.match(generator, />MISSING</);
  assert.match(generator, /missingFields\(person\)/);
  assert.match(generator, /Is this you\?/);
  assert.match(generator, /&self=1/);
  assert.match(generator, /connectionsFor/);
  assert.match(generator, /public\/relationships\.json/);
  assert.match(seeAlso, /class="links" aria-label="Other VietProfs destinations"/);
  assert.doesNotMatch(generator, /class="man-footer"|>ABOUT<|Report stale record|<footer>/);
  assert.match(generator, /view raw record/);
  assert.match(generator, /<span>\$\{sectionLabel\}<\/span>/);
  assert.ok(
    generator.indexOf('class="profile-actions"') < generator.indexOf('class="native"'),
    "profile actions should appear alongside the person's name",
  );
  assert.match(
    generator,
    /class="name-title"><h1>\$\{escapeHtml\(name\)\}<\/h1>\$\{favoriteToggle\}<\/div>/,
  );
});

test('share buttons preserve escaped fixed addresses and titles', async () => {
  const { renderShareMenu } = await import('../src/share.ts');
  const html = renderShareMenu({
    title: 'Ada & Bob on VietProfs',
    url: 'https://vietprofs.roars.dev/people/vp-0001.html',
  });
  assert.match(html, /data-share-url="https:\/\/vietprofs\.roars\.dev\/people\/vp-0001\.html"/);
  assert.match(html, /data-share-title="Ada &amp; Bob on VietProfs"/);
  assert.match(html, /<button type="button" class="share-toggle"/);
  assert.doesNotMatch(html, /<details|facebook|mastodon/);
  assert.doesNotMatch(renderShareMenu({ title: 'VietProfs' }), /data-share-url/);
});

test('missing-field prompts skip what an entry already has and gaps that are expected', async () => {
  const { missingFields } = await import('../src/missing-fields.ts');
  const base = {
    id: 'vp-9999',
    name: 'Test Person',
    university: 'U',
    department: 'D',
    city: 'C',
    country: 'United States',
    profileUrl: 'https://example.edu',
    researchAreas: [],
    track: 'Tenure-line',
  } as unknown as Roster[number];
  assert.deepEqual(missingFields(base), [
    'vietnameseName',
    'phdInstitution',
    'phdYear',
    'scholarUrl',
    'websiteUrl',
    'linkedinUrl',
  ]);
  assert.deepEqual(
    missingFields({
      ...base,
      vietnameseName: 'Tên',
      phdInstitution: 'MIT',
      phdYear: 2010,
      scholarUrl: 'x',
      websiteUrl: 'y',
      linkedinUrl: 'z',
    }),
    [],
  );
  assert.deepEqual(missingFields({ ...base, mdInstitution: 'Harvard' }), [
    'vietnameseName',
    'scholarUrl',
    'websiteUrl',
    'linkedinUrl',
  ]);
  assert.ok(!missingFields({ ...base, track: 'Deceased' }).includes('linkedinUrl'));
});

test('social preview cards and SEO metadata cover primary entry points', async () => {
  const bytes = await readFile(new URL('../public/vietprofs-og.png', import.meta.url));
  assert.deepEqual(bytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.equal(bytes.readUInt32BE(16), 1200, 'vietprofs-og.png width');
  assert.equal(bytes.readUInt32BE(20), 630, 'vietprofs-og.png height');

  for (const page of ['index.html', 'connections.html', 'submit.html']) {
    const html = await readFile(new URL(`../${page}`, import.meta.url), 'utf8');
    assert.match(
      html,
      /property="og:image" content="https:\/\/vietprofs\.roars\.dev\/vietprofs-og\.png"/,
    );
    assert.match(html, /property="og:image:width" content="1200"/);
    assert.match(html, /property="og:image:height" content="630"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
  }

  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(indexHtml, /property="og:site_name" content="VietProfs"/);
  assert.match(indexHtml, /"@type": "SearchAction"/);

  const generator = await readFile(
    new URL('../scripts/generate-profile-pages.ts', import.meta.url),
    'utf8',
  );
  assert.match(generator, /function renderIndexFallback/);
  assert.match(generator, /function renderConnectionsFallback/);
  assert.match(generator, /<loc>\$\{siteUrl\}\/connections\.html<\/loc>/);
  assert.match(generator, /<sitemapindex xmlns=/);
  assert.match(generator, /sitemaps\/core\.xml/);
  assert.match(generator, /sitemaps\/hubs\.xml/);
  assert.doesNotMatch(generator, /sitemaps\/people\.xml/);
  assert.match(generator, /noindex, follow/);
  assert.match(generator, /function buildProfileSummary/);
  assert.doesNotMatch(generator, /index\.html\?/);
  assert.doesNotMatch(generator, /<dt>build<\/dt>/);

  const robotsTxt = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8');
  assert.doesNotMatch(robotsTxt, /^Disallow: \/index\.html$/m);
  assert.doesNotMatch(robotsTxt, /^Disallow: \/\?$/m);
  assert.match(robotsTxt, /^Disallow: \/submit\.html\?$/m);
  assert.doesNotMatch(robotsTxt, /Disallow: \/\*\?\*/);

  for (const redirectPage of ['labs.html', 'industry.html']) {
    const html = await readFile(new URL(`../${redirectPage}`, import.meta.url), 'utf8');
    assert.match(html, /name="robots" content="noindex"/);
    assert.doesNotMatch(html, /rel="canonical"/);
  }

  const seeAlso = await readFile(new URL('../src/see-also.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(seeAlso, /index\.html/);
  assert.match(seeAlso, /rel="nofollow"/);
});
