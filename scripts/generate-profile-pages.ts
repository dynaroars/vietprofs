import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import {
  canonicalRank,
  continentOf,
  countryFlag,
  displayName,
  fieldOf,
  fieldPath,
  fieldRegionPath,
  FIELDS,
  hasEnoughPeopleForIndexedHub,
  hasEnoughPeopleForRosterHub,
  personPath,
  regionPath,
  ROSTER_CONTINENTS,
  sectorOf,
  universityPath,
  vietnameseName,
  withUpdates,
  type Roster,
  type RosterEntry,
  type RosterUpdates,
} from '../src/data.ts';
import {
  almaMaterInfo,
  almaMaterPath,
  degreeInstitutions,
  institutionNames,
  vietnameseAlmaMaters,
} from '../src/alma-mater.ts';
import { missingFields, REQUESTABLE_FIELDS } from '../src/missing-fields.ts';
import {
  formatEducationDetails,
  formatLocation,
  LINKEDIN_ICON,
  PERSONAL_SITE_ICON,
  PROFILE_ICON,
  SCHOLAR_ICON,
  STAR_ICON,
} from '../src/render.ts';
import { renderSeeAlso } from '../src/see-also.ts';
import { renderAddFab } from '../src/add-fab.ts';
import { renderShareMenu } from '../src/share.ts';
import { escapeHtml, formatRosterDate } from '../src/utils.ts';
import { runPool } from './lib/utils.ts';
import {
  connectionsFor,
  isDirectionalRelationship,
  validateRelationshipDatabase,
  type RelationshipDatabase,
} from '../src/relationships.ts';

const siteUrl = 'https://vietprofs.roars.dev';
const root = resolve(import.meta.dirname, '..');
const development = process.argv.includes('--dev');
const output = resolve(root, development ? 'public' : 'dist');
const peopleDir = resolve(output, 'people');
const fieldsDir = resolve(output, 'fields');
const regionsDir = resolve(output, 'regions');
const universitiesDir = resolve(output, 'universities');
const alumniDir = resolve(output, 'alumni');
const viDir = resolve(output, 'vi');

const assetVersion: Record<'css' | 'share', string> = { css: '', share: '' };

async function loadAssetVersions() {
  const hash = async (file: string) =>
    createHash('sha256')
      .update(await readFile(resolve(root, 'public', file)))
      .digest('hex')
      .slice(0, 10);
  assetVersion.css = await hash('profile.css');
  assetVersion.share = await hash('share.js');
}

const absoluteUrl = (path: string) => `${siteUrl}/${path}`;

function redirectPage(from: string, to: RosterEntry) {
  const target = personPath(to.id).split('/').pop()!;
  const canonical = absoluteUrl(personPath(to.id));
  const shown = displayName(to.name);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(shown)} | VietProfs</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${canonical}">
<meta http-equiv="refresh" content="0; url=${target}">
</head>
<body><p>This profile moved to <a href="${target}">${escapeHtml(shown)}</a> (${escapeHtml(from)} is now ${escapeHtml(to.id)}).</p></body>
</html>`;
}

function renderPageHead(opts: {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType: 'profile' | 'website';
  ogImage: string;
  ogImageDims: string;
  ogImageAlt: string;
  twitterCard: 'summary' | 'summary_large_image';
  rootPrefix: string;
  jsonLd: string;
  robots?: string;
}): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="${escapeHtml(opts.description)}">
  <meta name="robots" content="${escapeHtml(opts.robots ?? 'index, follow')}">
  <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#15181c" media="(prefers-color-scheme: dark)">
  <link rel="canonical" href="${opts.canonicalUrl}">
  <meta property="og:type" content="${opts.ogType}">
  <meta property="og:site_name" content="VietProfs">
  <meta property="og:title" content="${escapeHtml(opts.title)}">
  <meta property="og:description" content="${escapeHtml(opts.description)}">
  <meta property="og:url" content="${opts.canonicalUrl}">
  <meta property="og:image" content="${escapeHtml(opts.ogImage)}">${opts.ogImageDims}
  <meta property="og:image:alt" content="${escapeHtml(opts.ogImageAlt)}">
  <meta name="twitter:card" content="${opts.twitterCard}">
  <meta name="twitter:title" content="${escapeHtml(opts.title)}">
  <meta name="twitter:description" content="${escapeHtml(opts.description)}">
  <meta name="twitter:image" content="${escapeHtml(opts.ogImage)}">
  <meta name="twitter:image:alt" content="${escapeHtml(opts.ogImageAlt)}">
  <link rel="icon" type="image/svg+xml" href="${opts.rootPrefix}vietprofs-bamboo-v.svg">
  <link rel="apple-touch-icon" href="${opts.rootPrefix}vietprofs-bamboo-v-512.png">
  <link rel="manifest" href="${opts.rootPrefix}manifest.webmanifest">
  <title>${escapeHtml(opts.title)}</title>
  <script type="application/ld+json">${opts.jsonLd.replace(/</g, '\\u003c')}</script>
  <link rel="stylesheet" href="${opts.rootPrefix}profile.css?v=${assetVersion.css}">
</head>`;
}

const RELATED_LIMIT = 6;

interface RelatedContext {
  byUniversity: ReadonlyMap<string, RosterEntry[]>;
  byField: ReadonlyMap<string, RosterEntry[]>;
  universityHubs: ReadonlySet<string>;
  fieldHubs: ReadonlySet<string>;
  alumniHubs: ReadonlyMap<string, string>;
  duplicateNameUniversity: ReadonlySet<string>;
}

function pairHash(a: string, b: string) {
  let hash = 2166136261;
  for (const char of `${a}|${b}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

function sharedAreaCount(a: RosterEntry, b: RosterEntry) {
  const areas = new Set((a.researchAreas ?? []).map((area) => area.toLowerCase()));
  return (b.researchAreas ?? []).filter((area) => areas.has(area.toLowerCase())).length;
}

function pickRelated(
  person: RosterEntry,
  candidates: RosterEntry[],
  extraScore: (other: RosterEntry) => number,
) {
  return candidates
    .filter((other) => other.id !== person.id)
    .map((other) => ({
      other,
      score: extraScore(other) * 100 + sharedAreaCount(person, other),
      tie: pairHash(person.id, other.id),
    }))
    .sort((a, b) => b.score - a.score || a.tie - b.tie)
    .slice(0, RELATED_LIMIT)
    .map(({ other }) => other);
}

function relatedList(people: RosterEntry[], detail: (other: RosterEntry) => string) {
  return `<ul>${people
    .map((other) => {
      const text = detail(other);
      return `<li><a href="../${personPath(other.id)}">${escapeHtml(displayName(other.name))}</a>${text ? ` (${escapeHtml(text)})` : ''}</li>`;
    })
    .join('')}</ul>`;
}

function relatedSections(person: RosterEntry, field: string, context: RelatedContext) {
  const universityPeople = context.byUniversity.get(person.university) ?? [];
  const sameUniversity = pickRelated(person, universityPeople, (other) =>
    Number(Boolean(person.department) && other.department === person.department),
  );
  const universityLink = context.universityHubs.has(person.university)
    ? `<p class="section-note"><a href="../${universityPath(person.university)}">All ${universityPeople.length} at ${escapeHtml(person.university)}</a></p>`
    : '';
  const fieldPeople = (context.byField.get(field) ?? []).filter(
    (other) => other.university !== person.university,
  );
  const sameField = pickRelated(person, fieldPeople, (other) =>
    Number((other.country || 'United States') === (person.country || 'United States')),
  );
  const fieldLink = context.fieldHubs.has(field)
    ? `<p class="section-note"><a href="../${fieldPath(field)}">All ${(context.byField.get(field) ?? []).length} in ${escapeHtml(field)}</a></p>`
    : '';
  return [
    sameUniversity.length
      ? `<section class="man-section related-section"><h2>${sectorOf(person) === 'academia' ? 'SAME UNIVERSITY' : 'SAME ORGANIZATION'}</h2>${relatedList(sameUniversity, (other) => [canonicalRank(other), other.department].filter(Boolean).join(', '))}${universityLink}</section>`
      : '',
    sameField.length
      ? `<section class="man-section related-section"><h2>SAME FIELD</h2>${relatedList(sameField, (other) => [canonicalRank(other), other.university].filter(Boolean).join(', '))}${fieldLink}</section>`
      : '',
  ].join('');
}

const TRACK_SECTION: Record<string, number> = {
  'Tenure-line': 1,
  Teaching: 2,
  Research: 3,
  Clinical: 4,
  'Admin and Staff': 5,
  Emeritus: 6,
  Deceased: 7,
  'Industry Research': 8,
  'Policy & Think Tank': 9,
  'Government & Defense': 10,
};

function indefiniteArticle(phrase: string): 'a' | 'an' {
  if (/^(?:uni|use|eur|one)/i.test(phrase)) return 'a';
  return /^[aeiou]/i.test(phrase) ? 'an' : 'a';
}

function joinNaturalList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
}

function buildProfileSummary(
  person: RosterEntry,
  name: string,
  nativeName: string,
  locationText: string,
): { summary: string; metaDescription: string } {
  const rank = canonicalRank(person);
  const verb = person.track === 'Deceased' ? 'was' : 'is';
  const nativeSuffix = nativeName && nativeName !== name ? ` (${nativeName})` : '';
  const deptClause =
    person.department && person.department !== person.university ? ` in ${person.department}` : '';
  const orgClause = person.university ? ` at ${person.university}` : '';
  const locClause = locationText ? ` (${locationText})` : '';
  const roleSentence = rank
    ? /^Emeritus$/i.test(rank)
      ? `${name}${nativeSuffix} ${verb} Emeritus${deptClause}${orgClause}${locClause}.`
      : `${name}${nativeSuffix} ${verb} ${indefiniteArticle(rank)} ${rank}${deptClause}${orgClause}${locClause}.`
    : `${name}${nativeSuffix} ${verb}${deptClause}${orgClause}${locClause}.`;

  const sentences = [roleSentence];
  if (person.researchAreas?.length) {
    sentences.push(`Research areas include ${joinNaturalList(person.researchAreas.slice(0, 4))}.`);
  }
  if (person.phdInstitution) {
    sentences.push(
      `Earned a PhD from ${person.phdInstitution}${person.phdYear ? ` (${person.phdYear})` : ''}.`,
    );
  } else if (person.mdInstitution) {
    sentences.push(`Earned an MD from ${person.mdInstitution}.`);
  } else if (person.undergradInstitution) {
    sentences.push(
      `Studied at ${person.undergradInstitution}${person.undergradYear ? ` (${person.undergradYear})` : ''}.`,
    );
  }
  if (person.honors?.length) {
    const honorLabels = person.honors
      .slice(0, 2)
      .map((honor) => (honor.year ? `${honor.name} (${honor.year})` : honor.name));
    sentences.push(`Recognized with ${joinNaturalList(honorLabels)}.`);
  }

  const summary = sentences.join(' ');
  let metaDescription = roleSentence;
  for (const extra of sentences.slice(1)) {
    const candidate = `${metaDescription} ${extra}`;
    if (candidate.length <= 210) metaDescription = candidate;
    else break;
  }
  return { summary, metaDescription };
}

function profilePage(
  person: RosterEntry,
  availableCountryHubs: ReadonlySet<string>,
  relationships: RelationshipDatabase,
  rosterById: ReadonlyMap<string, RosterEntry>,
  related: RelatedContext,
) {
  const site = '../';
  const sector = sectorOf(person);
  const isIndustry = sector !== 'academia';
  const sectorParam = sector === 'academia' ? '' : `sector=${sector}&`;
  const sectionLabel = `PROFILE(${TRACK_SECTION[person.track || ''] || 1})`;
  const name = displayName(person.name);
  const nativeName = vietnameseName(person);
  const basePath = personPath(person.id);
  const canonicalUrl = absoluteUrl(basePath);
  const needsDeptInTitle =
    Boolean(person.university && person.department) &&
    related.duplicateNameUniversity.has(`${name}|${person.university}`);
  const title = person.university
    ? needsDeptInTitle
      ? `${name} (${person.department}) — ${person.university} | VietProfs`
      : `${name} — ${person.university} | VietProfs`
    : `${name} — VietProfs`;
  const ogImage = person.portrait ? absoluteUrl(person.portrait) : absoluteUrl('vietprofs-og.png');
  const ogImageAlt = person.portrait
    ? `Portrait of ${name}`
    : 'VietProfs — Global Directory of Vietnamese Researchers & Scientists';
  const ogImageDims = person.portrait
    ? ''
    : '\n  <meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="630">';
  const twitterCard = person.portrait ? 'summary' : 'summary_large_image';
  const role = [canonicalRank(person), person.department, person.university]
    .filter(Boolean)
    .join(', ');
  const locationText = formatLocation(person);
  const { summary: summaryParagraph, metaDescription: description } = buildProfileSummary(
    person,
    name,
    nativeName,
    locationText,
  );
  const portrait = person.portrait
    ? `<img class="portrait" src="${site}${escapeHtml(person.portrait)}" alt="Portrait of ${escapeHtml(name)}" width="240" height="300">`
    : `<img class="portrait portrait-placeholder" src="${site}default-portrait.svg" alt="No portrait on file yet for ${escapeHtml(name)}" width="240" height="300">`;
  const personField = fieldOf(person.department, person.university, person.researchAreas);
  const research = person.researchAreas?.length
    ? `<section class="man-section"><h2>RESEARCH</h2><ul>${person.researchAreas.map((area) => `<li><a href="${escapeHtml(`${site}?${sectorParam}q=${encodeURIComponent(area)}`)}" rel="nofollow" class="research-area-link">${escapeHtml(area)}</a></li>`).join('')}</ul></section>`
    : '';
  const education = formatEducationDetails(person, { fullLabels: true });
  const alumniLinks = vietnameseAlmaMaters(person)
    .filter((school) => related.alumniHubs.has(school))
    .map((school) => {
      const info = almaMaterInfo(school);
      const label = info?.short ?? school;
      return `<a href="../${related.alumniHubs.get(school)}" title="${escapeHtml([school, info?.vi].filter(Boolean).join(' · '))}">${escapeHtml(label)} alumni</a>`;
    });
  const educationSection = education.length
    ? `<section class="man-section"><h2>EDUCATION</h2><ul>${education.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>${alumniLinks.length ? `<p class="section-note">${alumniLinks.join(' · ')}</p>` : ''}</section>`
    : '';
  const honors = person.honors?.length
    ? `<section class="man-section"><h2>HONORS</h2><ul>${person.honors.map((honor) => `<li>${honor.source ? `<a href="${escapeHtml(honor.source)}" rel="noopener noreferrer">` : ''}${escapeHtml(honor.name)}${honor.year ? ` (${honor.year})` : ''}${honor.source ? '</a>' : ''}</li>`).join('')}</ul></section>`
    : '';
  const links = [
    person.profileUrl && {
      label:
        person.confirmed === false
          ? 'Verification source'
          : person.institutionType && person.institutionType !== 'University'
            ? 'Official institution profile'
            : 'Official university profile',
      href: person.profileUrl,
      icon: PROFILE_ICON,
    },
    person.websiteUrl && { label: 'Website', href: person.websiteUrl, icon: PERSONAL_SITE_ICON },
    person.scholarUrl && { label: 'Google Scholar', href: person.scholarUrl, icon: SCHOLAR_ICON },
    person.linkedinUrl && { label: 'LinkedIn', href: person.linkedinUrl, icon: LINKEDIN_ICON },
  ].filter(Boolean) as { label: string; href: string; icon: string }[];
  const linkSection = links.length
    ? `<section class="man-section"><h2>SOURCES</h2><nav class="links" aria-label="External profiles">${links.map(({ label, href, icon }) => `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>${escapeHtml(label)}</a>`).join('')}</nav></section>`
    : '';
  const evidenceLinks = (sources: string[]) =>
    `<span class="connection-sources">${sources.map((source, index) => `<a href="${escapeHtml(source)}" target="_blank" rel="noopener noreferrer">${sources.length === 1 ? 'evidence' : `evidence ${index + 1}`}</a>`).join(', ')}</span>`;
  const roleRank = (label: string) =>
    /^Doctoral advisor/.test(label)
      ? 0
      : /advisor|mentor\b/i.test(label)
        ? 1
        : /advisee|mentee/i.test(label)
          ? 2
          : 3;
  type ConnectionItem = {
    key: string;
    name: string;
    rank: number;
    person: string;
    relations: string[];
  };
  const items = new Map<string, ConnectionItem>();
  for (const { relationship, otherId, label } of connectionsFor(person.id, relationships)) {
    const other = rosterById.get(otherId);
    if (!other) continue;
    const otherName = displayName(other.name);
    const item = items.get(otherId) ?? {
      key: otherId,
      name: otherName,
      rank: 3,
      person: `<a class="connection-person" href="../${personPath(other.id)}">${escapeHtml(otherName)}</a>`,
      relations: [],
    };
    item.rank = Math.min(item.rank, roleRank(label));
    item.relations.push(
      `<span class="connection-kind">${escapeHtml(label)}</span>: ${evidenceLinks(relationship.sources)}`,
    );
    items.set(otherId, item);
  }
  const connectionItems = [...items.values()].sort(
    (a, b) => a.rank - b.rank || a.name.localeCompare(b.name),
  );
  const connectionSection = connectionItems.length
    ? `<section class="man-section"><h2>CONNECTIONS</h2><ul class="connection-list">${connectionItems
        .map(
          ({ person: who, relations }) =>
            `<li class="connection-item">${who} (${relations.join('; ')})</li>`,
        )
        .join('')}</ul></section>`
    : '';
  const editUrl = `${site}submit.html?edit=${encodeURIComponent(person.id)}`;
  const selfUrl = `${editUrl}&self=1`;
  const missing = missingFields(person);
  const missingSection = missing.length
    ? `<section class="man-section missing-section"><h2>MISSING</h2><p>Not on record yet: ${missing.map((field) => escapeHtml(REQUESTABLE_FIELDS[field])).join(', ')}. <a href="${escapeHtml(`${editUrl}&missing=${missing.join(',')}`)}" rel="nofollow">Know ${missing.length === 1 ? 'it' : 'any of them'}? Add ${missing.length === 1 ? 'it' : 'them'}</a></p></section>`
    : '';
  const favoriteToggle = `<button type="button" class="favorite-toggle profile-favorite-toggle" data-id="${escapeHtml(person.id)}" data-name="${escapeHtml(name)}" aria-pressed="false" aria-label="Add to favorites" title="Add to favorites"><svg viewBox="0 0 24 24" aria-hidden="true">${STAR_ICON}</svg></button>`;
  const profileScript = `<script type="module">
const KEY = 'vietprofs:favorites', RECENT_KEY = 'vietprofs:recent-profiles', id = ${JSON.stringify(person.id)};
const valid = (value) => typeof value === 'string' && /^vp-\\d{4,}$/.test(value);
const load = (key) => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value.filter(valid) : [];
  } catch { return []; }
};
try {
  localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...load(RECENT_KEY).filter((value) => value !== id)].slice(0, 8)));
} catch {}
const button = document.querySelector('.favorite-toggle[data-id]');
if (button) {
  const status = document.getElementById('profile-save-status');
  const apply = (favorited) => {
    button.classList.toggle('is-favorite', favorited);
    button.setAttribute('aria-pressed', String(favorited));
    const label = favorited ? 'Remove from favorites' : 'Add to favorites';
    button.setAttribute('aria-label', label);
    button.title = label;
  };
  apply(load(KEY).includes(id));
  button.addEventListener('click', () => {
    const current = load(KEY);
    const next = current.includes(id) ? current.filter((value) => value !== id) : [...current, id];
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
      apply(next.includes(id));
      status.textContent = '';
      status.hidden = true;
    } catch {
      status.hidden = false;
      status.textContent = 'Favorites could not be saved. Allow browser storage and try again.';
    }
  });
}
const rawDetails = document.querySelector('.raw-record');
if (rawDetails) {
  let rawLoaded = false;
  rawDetails.addEventListener('toggle', async () => {
    if (!rawDetails.open || rawLoaded) return;
    rawLoaded = true;
    const code = rawDetails.querySelector('code');
    if (!code) return;
    try {
      const [rosterRes, updatesRes] = await Promise.all([
        fetch('../data.json'),
        fetch('../updates.json').catch(() => null),
      ]);
      const list = await rosterRes.json();
      const updates = updatesRes && updatesRes.ok ? await updatesRes.json() : {};
      const entry = list.find((item) => item.id === id);
      if (entry) {
        if (updates[id]) entry.lastUpdatedAt = updates[id];
        code.textContent = JSON.stringify(entry, null, 2);
      } else {
        code.textContent = 'Record not found.';
      }
    } catch {
      rawLoaded = false;
      code.textContent = 'Could not load raw record.';
    }
  });
}
</script>`;
  const sameAs = [
    person.profileUrl,
    person.websiteUrl,
    person.scholarUrl,
    person.linkedinUrl,
  ].filter(Boolean) as string[];
  const alumniOf = degreeInstitutions(person).map((inst) => ({
    '@type': 'EducationalOrganization',
    name: inst,
  }));
  const employerType =
    sector === 'academia'
      ? 'EducationalOrganization'
      : person.track === 'Government & Defense' ||
          person.institutionType === 'Government & defense' ||
          person.institutionType === 'National laboratory'
        ? 'GovernmentOrganization'
        : 'Organization';
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Person',
        name,
        ...(nativeName && nativeName !== name ? { alternateName: nativeName } : {}),
        description,
        ...(person.portrait ? { image: ogImage } : {}),
        jobTitle: canonicalRank(person) || undefined,
        worksFor: {
          '@type': employerType,
          name: person.university,
          ...(person.department
            ? { department: { '@type': 'Organization', name: person.department } }
            : {}),
        },
        affiliation: {
          '@type': employerType,
          name: person.university,
          ...(person.department
            ? { department: { '@type': 'Organization', name: person.department } }
            : {}),
        },
        ...(person.researchAreas?.length ? { knowsAbout: person.researchAreas } : {}),
        ...(person.honors?.length ? { award: person.honors.map((h) => h.name) } : {}),
        ...(alumniOf.length ? { alumniOf } : {}),
        ...(sameAs.length ? { sameAs } : {}),
        url: canonicalUrl,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'VietProfs', item: `${siteUrl}/` },
          ...(related.fieldHubs.has(personField)
            ? [
                {
                  '@type': 'ListItem',
                  position: 2,
                  name: personField,
                  item: absoluteUrl(fieldPath(personField)),
                },
              ]
            : []),
          {
            '@type': 'ListItem',
            position: related.fieldHubs.has(personField) ? 3 : 2,
            name,
            item: canonicalUrl,
          },
        ],
      },
    ],
  });
  const countryTarget =
    person.country && !['United States', 'US', 'USA'].includes(person.country)
      ? person.country
      : 'United States';
  const countryUsesHub = !isIndustry && availableCountryHubs.has(countryTarget);
  const countryTargetUrl = countryUsesHub
    ? `../${regionPath(countryTarget)}`
    : `${site}?${sectorParam}loc=${encodeURIComponent(countryTarget === 'United States' ? 'US' : countryTarget)}`;
  const runningHomeHref = `${site}${sectorParam ? `?${sectorParam.slice(0, -1)}` : ''}`;
  const runningHomeRel = sectorParam ? ' rel="nofollow"' : '';

  return `${renderPageHead({
    title,
    description,
    canonicalUrl,
    ogType: 'profile',
    ogImage,
    ogImageDims,
    ogImageAlt,
    twitterCard,
    rootPrefix: site,
    jsonLd,
  })}
<body class="subpage">
  <div id="app">
    <main>
      <article class="man-page">
        <p class="man-running-head"><span>${sectionLabel}</span><span class="man-running-title"><a class="man-running-brand" href="${runningHomeHref}"${runningHomeRel} aria-label="VietProfs directory"><img class="brand-logo" src="${site}vietprofs-bamboo-v.svg" alt="" width="20" height="20"><span class="man-running-label">Profile Manual</span></a></span><span>${sectionLabel}</span></p>
        <section class="man-section name-section"><h2>NAME</h2><div class="identity profile-identity">${portrait}<div class="identity-details"><div class="name-heading"><div class="name-title"><h1>${escapeHtml(name)}</h1>${favoriteToggle}</div><div class="profile-actions" aria-label="Roster actions"><a class="self-claim-link" href="${escapeHtml(selfUrl)}" rel="nofollow">Is this you?</a></div></div><p id="profile-save-status" role="status" hidden></p><p class="native">${escapeHtml(nativeName)} <a class="loc-badge-link" href="${escapeHtml(countryTargetUrl)}"${countryUsesHub ? '' : ' rel="nofollow"'} title="Filter people in ${escapeHtml(countryTarget)}"><span class="loc-badge" title="${escapeHtml(countryTarget)}"><span class="country-flag" aria-hidden="true">${countryFlag(person.country)}</span></span></a></p><p class="record-id">${escapeHtml(person.id)}</p></div></div></section>
        <section class="man-section"><h2>SYNOPSIS</h2><p class="synopsis">${escapeHtml(role)}${locationText ? ` · ${escapeHtml(locationText)}` : ''}</p><p class="synopsis-summary">${escapeHtml(summaryParagraph)}</p><div class="tags">${related.fieldHubs.has(personField) ? `<a href="../${fieldPath(personField)}" class="tag" title="Explore ${escapeHtml(personField)} on VietProfs">${escapeHtml(personField)}</a>` : `<a href="${escapeHtml(`${site}?${sectorParam}field=${encodeURIComponent(personField)}`)}" rel="nofollow" class="tag" title="Filter by ${escapeHtml(personField)}">${escapeHtml(personField)}</a>`}${person.track ? `<a href="${escapeHtml(`${site}?${sectorParam}track=${encodeURIComponent(person.track)}`)}" rel="nofollow" class="tag${person.track === 'Emeritus' ? ' tag-emeritus' : person.track === 'Deceased' ? ' tag-deceased' : ''}" title="Filter by ${escapeHtml(person.track)}">${person.track === 'Emeritus' ? '🎓 Emeritus' : person.track === 'Deceased' ? '🏛️ Deceased' : escapeHtml(person.track)}</a>` : ''}${person.institutionType && person.institutionType !== 'University' ? `<a href="${escapeHtml(`${site}?${sectorParam}institutionType=${encodeURIComponent(person.institutionType)}`)}" rel="nofollow" class="tag" title="Filter by ${escapeHtml(person.institutionType)}">${escapeHtml(person.institutionType)}</a>` : ''}${person.confirmed === false ? '<span class="tag tag-unconfirmed">Unconfirmed</span>' : ''}</div></section>
        ${research}${educationSection}${honors}${connectionSection}${relatedSections(person, personField, related)}${linkSection}${missingSection}
        <section class="man-section"><h2>ROSTER METADATA</h2><dl class="roster-metadata"><div><dt>record</dt><dd>${escapeHtml(person.id)}</dd></div><div><dt>confirmation</dt><dd>${person.confirmed === false ? 'Unconfirmed — reliable non-official evidence' : 'Confirmed'}</dd></div><div><dt>last verified</dt><dd>${escapeHtml(formatRosterDate(person.lastUpdatedAt || ''))}</dd></div></dl><details class="raw-record"><summary>view raw record</summary><pre><code>Loading record…</code></pre></details></section>
        ${renderSeeAlso(site)}
      </article>
    </main>
    ${renderAddFab(editUrl)}
    ${profileScript}
  </div>
</body>
</html>`;
}

interface HubConfig {
  categoryType: 'Discipline' | 'Region' | 'Discipline × Region' | 'Institution' | 'Alma Mater';
  categoryName: string;
  categoryTitle: string;
  categorySubtitle: string;
  description: string;
  people: RosterEntry[];
  canonicalPath: string;
  interactiveUrl: string;
  otherCategories: { label: string; path: string }[];
  noteFor?: (person: RosterEntry) => string;
  field?: string;
  region?: string;
}

const COUNTRIES_WITH_ARTICLE = new Set([
  'United States',
  'United Kingdom',
  'Netherlands',
  'Philippines',
  'Czech Republic',
  'United Arab Emirates',
]);

const withArticle = (region: string) =>
  COUNTRIES_WITH_ARTICLE.has(region) ? `the ${region}` : region;

function isIndexableHub(hub: HubConfig): boolean {
  if (hub.categoryType === 'Discipline × Region') return false;
  if (hub.categoryType === 'Discipline') return true;
  return hasEnoughPeopleForIndexedHub(hub.people.length);
}

function categoryHubPage(config: HubConfig) {
  const canonicalUrl = absoluteUrl(config.canonicalPath);
  const title = `${config.categoryTitle} (${config.people.length}) — VietProfs`;
  const ogImage = absoluteUrl('vietprofs-og.png');
  const ogImageAlt =
    'VietProfs — Global Directory of Vietnamese Professors, Researchers & Scientists';
  const sectionLabel = 'HUB(7)';
  const rootPrefix = '../'.repeat(config.canonicalPath.split('/').length - 1);

  const sortedPeople = [...config.people].sort((a, b) =>
    displayName(a.name).localeCompare(displayName(b.name)),
  );
  const uniqueUniversities = new Set(config.people.map((p) => p.university).filter(Boolean));

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: title,
        description: config.description,
        url: canonicalUrl,
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: sortedPeople.length,
          itemListElement: sortedPeople.slice(0, 50).map((person, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            name: displayName(person.name),
            url: absoluteUrl(personPath(person.id)),
          })),
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'VietProfs', item: `${siteUrl}/` },
          ...(config.field
            ? [
                {
                  '@type': 'ListItem',
                  position: 2,
                  name: config.field,
                  item: absoluteUrl(fieldPath(config.field)),
                },
              ]
            : []),
          {
            '@type': 'ListItem',
            position: config.field ? 3 : 2,
            name: config.categoryName,
            item: canonicalUrl,
          },
        ],
      },
    ],
  });

  const rosterCountries = new Set(sortedPeople.map((person) => person.country || ''));
  const sharedCountry =
    rosterCountries.size === 1 ? [...rosterCountries][0] || undefined : undefined;
  const headingFlag = sharedCountry
    ? ` <span class="country-flag" title="${escapeHtml(sharedCountry)}">${countryFlag(sharedCountry)}</span>`
    : '';
  const rosterItems = sortedPeople
    .map((person) => {
      const name = displayName(person.name);
      const native = vietnameseName(person);
      const role = [
        canonicalRank(person),
        person.department,
        config.categoryType === 'Institution' ? '' : person.university,
      ]
        .filter(Boolean)
        .join(', ');
      const note = config.noteFor?.(person);
      const flag =
        person.country && !sharedCountry
          ? `<span class="country-flag" title="${escapeHtml(person.country)}">${countryFlag(person.country)}</span>`
          : '';
      return `<li class="hub-roster-item"><a class="hub-person-name" href="${rootPrefix}${personPath(person.id)}">${escapeHtml(name)}</a>${native && native !== name ? ` <span class="hub-person-native">(${escapeHtml(native)})</span>` : ''} <span class="hub-person-role">${escapeHtml(role)}</span>${note ? ` <span class="hub-person-note">${escapeHtml(note)}</span>` : ''}${flag ? ` ${flag}` : ''}</li>`;
    })
    .join('\n            ');

  const crossLinks = config.otherCategories
    .map((c) => `<a class="hub-crosslink" href="${rootPrefix}${c.path}">${escapeHtml(c.label)}</a>`)
    .join('\n            ');

  return `${renderPageHead({
    title,
    description: config.description,
    canonicalUrl,
    ogType: 'website',
    ogImage,
    ogImageDims:
      '\n  <meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="630">',
    ogImageAlt,
    twitterCard: 'summary_large_image',
    rootPrefix,
    jsonLd,
    robots: isIndexableHub(config) ? 'index, follow' : 'noindex, follow',
  })}
<body class="subpage hub-page">
  <div id="app">
    <main>
      <article class="man-page">
        <p class="man-running-head"><span>${sectionLabel}</span><span class="man-running-title"><a class="man-running-brand" href="${rootPrefix}" aria-label="VietProfs directory"><img class="brand-logo" src="${rootPrefix}vietprofs-bamboo-v.svg" alt="" width="20" height="20"><span class="man-running-label">Directory Hub</span></a></span><span>${sectionLabel}</span></p>
        <section class="man-section name-section">
          <h2>CATEGORY</h2>
          <div class="name-heading">
            <div class="name-title"><h1>${escapeHtml(config.categoryTitle)}${headingFlag}</h1></div>
            <div class="profile-actions">${renderShareMenu({ title: `${config.categoryTitle} — VietProfs`, url: canonicalUrl })}<a class="submission-link" href="${escapeHtml(`${rootPrefix}${config.interactiveUrl}`)}" rel="nofollow">Open in Interactive Directory</a></div>
          </div>
          <p class="native">${escapeHtml(config.categorySubtitle)}</p>
        </section>
        <section class="man-section">
          <h2>SYNOPSIS</h2>
          <p class="synopsis">${escapeHtml(config.description)}</p>
          <div class="tags">
            <span class="tag">${config.people.length} ${config.people.length === 1 ? 'Person' : 'People'}</span>
            ${config.categoryType === 'Institution' ? '' : `<span class="tag">${uniqueUniversities.size} ${uniqueUniversities.size === 1 ? 'Organization' : 'Organizations'}</span>`}
          </div>
        </section>
        <section class="man-section">
          <h2>ROSTER (${sortedPeople.length})</h2>
          <ul class="hub-roster-list">
            ${rosterItems}
          </ul>
        </section>
        <section class="man-section">
          <h2>SEE ALSO</h2>
          <nav class="hub-crosslinks" aria-label="Other categories">
            ${crossLinks}
          </nav>
        </section>
        <section class="man-section">
          <h2>ROSTER METADATA</h2>
          <dl class="roster-metadata">
            <div><dt>category</dt><dd>${escapeHtml(config.categoryType)} · ${escapeHtml(config.categoryName)}</dd></div>
            <div><dt>people count</dt><dd>${sortedPeople.length}</dd></div>
          </dl>
        </section>
      </article>
    </main>
    ${renderAddFab(`${rootPrefix}submit.html`)}
    <script src="${rootPrefix}share.js?v=${assetVersion.share}" defer></script>
  </div>
</body>
</html>`;
}

function renderIndexFallback(
  roster: RosterEntry[],
  fieldHubs: HubConfig[],
  regionHubs: HubConfig[],
  alumniHubs: HubConfig[],
  universityHubs: HubConfig[],
  countryCount: number,
  organizationCount: number,
): string {
  const hubItems = (hubs: HubConfig[], limit?: number) =>
    [...hubs]
      .filter(isIndexableHub)
      .sort((a, b) => b.people.length - a.people.length)
      .slice(0, limit ?? hubs.length)
      .map(
        (hub) =>
          `<li><a href="./${hub.canonicalPath}">${escapeHtml(hub.categoryName)} (${hub.people.length})</a></li>`,
      )
      .join('');
  return `<main class="prerendered-directory">
      <h1>VietProfs — Vietnamese Research Diaspora</h1>
      <p>Searchable directory of ${roster.length.toLocaleString('en-US')} Vietnamese and Vietnamese-diaspora professors, researchers, and scientists across ${countryCount} countries and ${organizationCount.toLocaleString('en-US')} universities, government and nonprofit laboratories, and corporate research labs worldwide.</p>
      <nav aria-label="Primary sections">
        <ul>
          <li><a href="./?sector=academia" rel="nofollow">Academia</a></li>
          <li><a href="./?sector=labs" rel="nofollow">Government, Defense &amp; Nonprofit Labs</a></li>
          <li><a href="./?sector=industry" rel="nofollow">Industry Research</a></li>
          <li><a href="./connections.html">Research Connections</a></li>
          <li><a href="./submit.html">Submit or Update an Entry</a></li>
          <li><a href="./vietprofs.pdf">Read the Paper (PDF)</a></li>
        </ul>
      </nav>
      <section><h2>Browse by Discipline</h2><nav aria-label="Browse by discipline"><ul>${hubItems(fieldHubs)}</ul></nav></section>
      <section><h2>Browse by Region</h2><nav aria-label="Browse by region"><ul>${hubItems(regionHubs)}</ul></nav></section>
      <section><h2>Browse by Alma Mater</h2><nav aria-label="Browse by alma mater"><ul>${hubItems(alumniHubs, 24)}</ul></nav></section>
      <section><h2>Top Universities &amp; Institutions</h2><nav aria-label="Top universities and institutions"><ul>${hubItems(universityHubs, 24)}</ul></nav></section>
    </main>`;
}

function renderConnectionsFallback(
  roster: RosterEntry[],
  relationships: RelationshipDatabase,
): string {
  const byId = new Map(roster.map((person) => [person.id, person]));
  const degreeCounts = new Map<string, number>();
  let mentorshipCount = 0;
  let collaborationCount = 0;
  for (const rel of relationships.relationships) {
    if (!byId.has(rel.sourceId) || !byId.has(rel.targetId)) continue;
    degreeCounts.set(rel.sourceId, (degreeCounts.get(rel.sourceId) ?? 0) + 1);
    degreeCounts.set(rel.targetId, (degreeCounts.get(rel.targetId) ?? 0) + 1);
    if (isDirectionalRelationship(rel.type)) mentorshipCount += 1;
    else collaborationCount += 1;
  }
  const topConnected = [...degreeCounts.entries()]
    .sort(
      (a, b) =>
        b[1] - a[1] ||
        displayName(byId.get(a[0])!.name).localeCompare(displayName(byId.get(b[0])!.name)),
    )
    .slice(0, 24)
    .map(([id, count]) => {
      const person = byId.get(id)!;
      return `<li><a href="./${personPath(id)}">${escapeHtml(displayName(person.name))}</a> — ${escapeHtml(person.university)} (${count} verified ${count === 1 ? 'connection' : 'connections'})</li>`;
    })
    .join('');
  return `<main class="prerendered-directory">
      <h1>Research Connections — VietProfs</h1>
      <p>Verified academic genealogy and collaboration network spanning ${relationships.relationships.length.toLocaleString('en-US')} documented connections (${mentorshipCount.toLocaleString('en-US')} advising and mentoring links and ${collaborationCount.toLocaleString('en-US')} coauthorship and research collaborations) among ${degreeCounts.size.toLocaleString('en-US')} Vietnamese-diaspora scholars on VietProfs.</p>
      <nav aria-label="Primary sections">
        <ul>
          <li><a href="./">Back to VietProfs Directory</a></li>
          <li><a href="./submit.html">Submit or Update an Entry</a></li>
        </ul>
      </nav>
      <section><h2>Most Connected Scholars</h2><ul>${topConnected}</ul></section>
    </main>`;
}

async function main() {
  await loadAssetVersions();
  const [roster, relationships, retiredIds] = await Promise.all([
    Promise.all([
      readFile(resolve(root, 'public/data.json'), 'utf8'),
      readFile(resolve(root, 'public/updates.json'), 'utf8'),
    ]).then(([data, updates]) =>
      withUpdates(JSON.parse(data) as Roster, JSON.parse(updates) as RosterUpdates),
    ),
    readFile(resolve(root, 'public/relationships.json'), 'utf8').then(
      (value) => JSON.parse(value) as RelationshipDatabase,
    ),
    readFile(resolve(root, 'maintenance/retired-ids.json'), 'utf8').then(
      (value) => JSON.parse(value) as Record<string, { replacedBy: string | null }>,
    ),
  ]);

  const ids = new Set<string>();
  for (const person of roster) {
    if (!person.id || ids.has(person.id))
      throw new Error(`Profile ID is missing or duplicated: ${person.name}`);
    ids.add(person.id);
  }
  const relationshipErrors = validateRelationshipDatabase(relationships, roster);
  if (relationshipErrors.length) {
    throw new Error(`Invalid public/relationships.json: ${relationshipErrors.join('; ')}`);
  }

  const countryCounts: Record<string, number> = {};
  for (const person of roster) {
    const country = person.country || 'United States';
    countryCounts[country] = (countryCounts[country] || 0) + 1;
  }
  const availableCountryHubs = new Set(
    Object.entries(countryCounts)
      .filter(([, count]) => hasEnoughPeopleForRosterHub(count))
      .map(([country]) => country),
  );
  const rosterById = new Map(roster.map((person) => [person.id, person]));

  await Promise.all([
    rm(peopleDir, { recursive: true, force: true }),
    rm(fieldsDir, { recursive: true, force: true }),
    rm(regionsDir, { recursive: true, force: true }),
    rm(universitiesDir, { recursive: true, force: true }),
    rm(alumniDir, { recursive: true, force: true }),
    rm(viDir, { recursive: true, force: true }),
  ]);

  const byUniversity = new Map<string, RosterEntry[]>();
  const byField = new Map<string, RosterEntry[]>();
  for (const person of roster) {
    if (person.university)
      byUniversity.set(person.university, [...(byUniversity.get(person.university) ?? []), person]);
    const field = fieldOf(person.department, person.university, person.researchAreas);
    byField.set(field, [...(byField.get(field) ?? []), person]);
  }
  const universityHubNames = [...byUniversity.keys()]
    .filter((university) => hasEnoughPeopleForRosterHub(byUniversity.get(university)!.length))
    .sort((a, b) => a.localeCompare(b));
  const universitySlugs = new Map<string, string>();
  for (const university of universityHubNames) {
    const path = universityPath(university);
    const clash = universitySlugs.get(path);
    if (clash)
      throw new Error(
        `University hub path collision: "${university}" and "${clash}" both map to ${path}`,
      );
    universitySlugs.set(path, university);
  }

  const DEGREE_STAGES = [
    ['undergradInstitution', 'undergradYear', 'Undergrad'],
    ['msInstitution', undefined, 'MS'],
    ['mdInstitution', undefined, 'MD'],
    ['phdInstitution', 'phdYear', 'PhD'],
    ['postdocInstitution', undefined, 'Postdoc'],
  ] as const;
  const byAlmaMater = new Map<string, RosterEntry[]>();
  for (const person of roster) {
    for (const school of vietnameseAlmaMaters(person))
      byAlmaMater.set(school, [...(byAlmaMater.get(school) ?? []), person]);
  }
  const alumniHubPaths = new Map(
    [...byAlmaMater]
      .filter(([, people]) => hasEnoughPeopleForRosterHub(people.length))
      .map(([school]) => [school, almaMaterPath(school)] as const),
  );
  const nameUniversityCounts = new Map<string, number>();
  for (const person of roster) {
    if (!person.university) continue;
    const key = `${displayName(person.name)}|${person.university}`;
    nameUniversityCounts.set(key, (nameUniversityCounts.get(key) ?? 0) + 1);
  }
  const duplicateNameUniversity = new Set(
    [...nameUniversityCounts.entries()].filter(([, count]) => count > 1).map(([key]) => key),
  );
  const related: RelatedContext = {
    alumniHubs: alumniHubPaths,
    byUniversity,
    byField,
    universityHubs: new Set(universityHubNames),
    fieldHubs: new Set(
      FIELDS.filter((field) => hasEnoughPeopleForRosterHub(byField.get(field)?.length ?? 0)),
    ),
    duplicateNameUniversity,
  };

  await mkdir(peopleDir, { recursive: true });
  await runPool(roster, 64, async (person) => {
    await writeFile(
      resolve(output, personPath(person.id)),
      profilePage(person, availableCountryHubs, relationships, rosterById, related),
    );
  });
  await runPool(
    Object.entries(retiredIds).flatMap(([id, { replacedBy }]) => {
      const target = replacedBy && rosterById.get(replacedBy);
      return target ? [{ id, target }] : [];
    }),
    64,
    async ({ id, target }) => {
      await writeFile(resolve(output, personPath(id)), redirectPage(id, target));
    },
  );

  const fieldHubs: HubConfig[] = FIELDS.map((field) => {
    const people = byField.get(field) ?? [];
    return {
      categoryType: 'Discipline' as const,
      categoryName: field,
      categoryTitle: `Vietnamese ${field} Researchers & Scholars`,
      categorySubtitle: `Vietnamese Researchers & Scholars in ${field}`,
      description: `Directory of ${people.length} Vietnamese and Vietnamese-diaspora professors, researchers, and scientists in ${field} across universities, labs, and industry worldwide.`,
      people,
      canonicalPath: fieldPath(field),
      interactiveUrl: `?field=${encodeURIComponent(field)}`,
      otherCategories: [],
    };
  }).filter((h) => hasEnoughPeopleForRosterHub(h.people.length));

  for (const hub of fieldHubs) {
    hub.otherCategories = fieldHubs
      .filter((other) => other !== hub)
      .map((other) => ({ label: other.categoryName, path: other.canonicalPath }));
  }

  const personCountry = (p: RosterEntry) => p.country || 'United States';
  const continentHubs: HubConfig[] = ROSTER_CONTINENTS.map((continent) => {
    const people = roster.filter((p) => continentOf(personCountry(p)) === continent);
    return {
      categoryType: 'Region' as const,
      categoryName: continent,
      categoryTitle: `Vietnamese Researchers & Scholars in ${continent}`,
      categorySubtitle: `Vietnamese Academic Diaspora in ${continent}`,
      description: `Directory of ${people.length} Vietnamese and Vietnamese-diaspora professors, researchers, and scientists across ${continent}.`,
      people,
      canonicalPath: regionPath(continent),
      interactiveUrl: `?loc=${encodeURIComponent(continent)}`,
      otherCategories: [],
    };
  }).filter((h) => hasEnoughPeopleForRosterHub(h.people.length));

  const countryHubs: HubConfig[] = [...availableCountryHubs]
    .sort((a, b) => a.localeCompare(b))
    .map((country) => {
      const people = roster.filter((p) => personCountry(p) === country);
      return {
        categoryType: 'Region' as const,
        categoryName: country,
        categoryTitle: `Vietnamese Researchers & Scholars in ${withArticle(country)}`,
        categorySubtitle: `Vietnamese Academic Diaspora in ${withArticle(country)}`,
        description: `Directory of ${people.length} Vietnamese and Vietnamese-diaspora professors, researchers, and scientists in ${withArticle(country)}.`,
        people,
        canonicalPath: regionPath(country),
        interactiveUrl: `?loc=${encodeURIComponent(country === 'United States' ? 'US' : country)}`,
        otherCategories: [],
      };
    });

  const allRegionHubs = [...continentHubs, ...countryHubs];
  for (const hub of allRegionHubs) {
    hub.otherCategories = allRegionHubs
      .filter((other) => other !== hub)
      .map((other) => ({ label: other.categoryName, path: other.canonicalPath }));
  }

  const intersectionHubs: HubConfig[] = allRegionHubs.flatMap((regionHub) => {
    const region = regionHub.categoryName;
    return fieldHubs.flatMap((fieldHub) => {
      const field = fieldHub.categoryName;
      const people = regionHub.people.filter(
        (p) => fieldOf(p.department, p.university, p.researchAreas) === field,
      );
      if (!hasEnoughPeopleForRosterHub(people.length)) return [];
      return [
        {
          categoryType: 'Discipline × Region' as const,
          categoryName: `${field} in ${region}`,
          categoryTitle: `Vietnamese ${field} Researchers & Scholars in ${withArticle(region)}`,
          categorySubtitle: `Vietnamese Researchers & Scholars in ${field} in ${withArticle(region)}`,
          description: `Directory of ${people.length} Vietnamese and Vietnamese-diaspora professors, researchers, and scientists in ${field} at universities, labs, and companies in ${withArticle(region)}.`,
          people,
          canonicalPath: fieldRegionPath(field, region),
          interactiveUrl: `?field=${encodeURIComponent(field)}&loc=${encodeURIComponent(region === 'United States' ? 'US' : region)}`,
          otherCategories: [
            { label: `Everyone in ${field}`, path: fieldPath(field) },
            { label: `Everyone in ${region}`, path: regionPath(region) },
          ],
          field,
          region,
        },
      ];
    });
  });

  for (const fieldHub of fieldHubs) {
    fieldHub.otherCategories.push(
      ...intersectionHubs
        .filter((hub) => hub.field === fieldHub.categoryName)
        .map((hub) => ({
          label: `${fieldHub.categoryName} in ${hub.region}`,
          path: hub.canonicalPath,
        })),
    );
  }
  for (const regionHub of allRegionHubs) {
    regionHub.otherCategories.push(
      ...intersectionHubs
        .filter((hub) => hub.region === regionHub.categoryName)
        .map((hub) => ({
          label: `${hub.field} in ${regionHub.categoryName}`,
          path: hub.canonicalPath,
        })),
    );
  }

  const universityHubs: HubConfig[] = universityHubNames.map((university) => {
    const people = byUniversity.get(university)!;
    const fieldLinks = [
      ...new Set(people.map((p) => fieldOf(p.department, p.university, p.researchAreas))),
    ]
      .filter((field) => related.fieldHubs.has(field))
      .sort((a, b) => a.localeCompare(b))
      .map((field) => ({ label: field, path: fieldPath(field) }));
    const countryLinks = [...new Set(people.map(personCountry))]
      .filter((country) => availableCountryHubs.has(country))
      .map((country) => ({ label: `Everyone in ${country}`, path: regionPath(country) }));
    return {
      categoryType: 'Institution' as const,
      categoryName: university,
      categoryTitle: `Vietnamese Researchers & Scholars at ${university}`,
      categorySubtitle: `Vietnamese-Diaspora People at ${university}`,
      description: `Directory of ${people.length} Vietnamese-diaspora people at ${university}.`,
      people,
      canonicalPath: universityPath(university),
      interactiveUrl: `?q=${encodeURIComponent(university)}`,
      otherCategories: [...fieldLinks, ...countryLinks],
    };
  });

  const alumniHubs: HubConfig[] = [...byAlmaMater]
    .filter(([, people]) => hasEnoughPeopleForRosterHub(people.length))
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([school, people]) => {
      const info = almaMaterInfo(school);
      const label = info?.short ? `${school} (${info.short})` : school;
      return {
        categoryType: 'Alma Mater' as const,
        categoryName: school,
        categoryTitle: `${info?.short ?? school} Alumni on VietProfs`,
        categorySubtitle: [label, info?.vi].filter(Boolean).join(' · '),
        description: `Directory of ${people.length} Vietnamese-diaspora faculty, researchers and scientists who studied at ${label}, with their degree paths and where they work today.`,
        people,
        canonicalPath: almaMaterPath(school),
        interactiveUrl: `?q=${encodeURIComponent(`Trained: ${info?.short ?? school}`)}`,
        otherCategories: [],
        noteFor: (person: RosterEntry) =>
          `· ${DEGREE_STAGES.filter(([field]) => institutionNames(person[field]).includes(school))
            .map(([, yearField, en]) => {
              const year = yearField ? person[yearField] : undefined;
              return `${en}${year ? ` ${year}` : ''}`;
            })
            .join(', ')}`,
      };
    });
  const alumniPaths = new Set<string>();
  for (const hub of alumniHubs) {
    if (alumniPaths.has(hub.canonicalPath))
      throw new Error(`Alumni hub path collision at ${hub.canonicalPath}`);
    alumniPaths.add(hub.canonicalPath);
  }
  for (const hub of alumniHubs) {
    hub.otherCategories = [...alumniHubs]
      .sort((a, b) => b.people.length - a.people.length)
      .filter((other) => other !== hub)
      .slice(0, 24)
      .map((other) => ({
        label: `${almaMaterInfo(other.categoryName)?.short ?? other.categoryName} alumni`,
        path: other.canonicalPath,
      }));
  }

  const allHubs = [
    ...fieldHubs,
    ...allRegionHubs,
    ...intersectionHubs,
    ...universityHubs,
    ...alumniHubs,
  ];
  await runPool(allHubs, 64, async (hub) => {
    const outputFile = resolve(output, hub.canonicalPath);
    await mkdir(dirname(outputFile), { recursive: true });
    await writeFile(outputFile, categoryHubPage(hub));
  });

  const countryCount = Object.keys(countryCounts).length;
  if (!development) {
    const indexPath = resolve(output, 'index.html');
    const builtIndex = await readFile(indexPath, 'utf8');
    const liveDescription = `Searchable directory of ${roster.length.toLocaleString('en-US')} Vietnamese professors, researchers, and scientists across ${countryCount} countries in academia, government and nonprofit labs, and industry worldwide.`;
    const replaceRequired = (source: string, pattern: string | RegExp, replacement: string) => {
      const next = source.replace(pattern, () => replacement);
      if (next === source) throw new Error(`Expected ${String(pattern)} in ${indexPath}`);
      return next;
    };
    let enrichedIndex = replaceRequired(
      builtIndex,
      /<meta name="description" content="[^"]*"\s*\/?>/,
      `<meta name="description" content="${escapeHtml(liveDescription)}" />`,
    );
    enrichedIndex = replaceRequired(
      enrichedIndex,
      /<meta property="og:description" content="[^"]*"\s*\/?>/,
      `<meta property="og:description" content="${escapeHtml(liveDescription)}" />`,
    );
    enrichedIndex = replaceRequired(
      enrichedIndex,
      /<meta name="twitter:description" content="[^"]*"\s*\/?>/,
      `<meta name="twitter:description" content="${escapeHtml(liveDescription)}" />`,
    );
    enrichedIndex = replaceRequired(
      enrichedIndex,
      '<div id="app"></div>',
      `<div id="app">\n    ${renderIndexFallback(roster, fieldHubs, allRegionHubs, alumniHubs, universityHubs, countryCount, byUniversity.size)}\n  </div>`,
    );
    await writeFile(indexPath, enrichedIndex);

    const connectionsPath = resolve(output, 'connections.html');
    const builtConnections = await readFile(connectionsPath, 'utf8');
    const enrichedConnections = builtConnections.replace(
      '<div id="app"></div>',
      () => `<div id="app">\n    ${renderConnectionsFallback(roster, relationships)}\n  </div>`,
    );
    if (enrichedConnections === builtConnections) {
      throw new Error(`Expected <div id="app"></div> in ${connectionsPath}`);
    }
    await writeFile(connectionsPath, enrichedConnections);

    const latestDateOf = (dates: Array<string | undefined>, fallback: string) =>
      dates
        .map((value) => value?.slice(0, 10))
        .filter((value): value is string => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value)))
        .sort()
        .at(-1) ?? fallback;
    const todayDate = new Date().toISOString().slice(0, 10);
    const latestRosterDate = latestDateOf(
      roster.map((person) => person.lastUpdatedAt),
      todayDate,
    );
    const connectionsDate = latestDateOf([relationships.updatedAt], latestRosterDate);
    const indexableHubs = allHubs.filter(isIndexableHub);

    const urlEntry = (loc: string, lastmod?: string) =>
      `  <url>\n    <loc>${escapeHtml(loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n  </url>`;
    const wrapUrlset = (entries: string[]) =>
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;

    const coreSitemap = wrapUrlset([
      `  <url>\n    <loc>${siteUrl}/</loc>\n    <lastmod>${latestRosterDate}</lastmod>\n  </url>`,
      `  <url>\n    <loc>${siteUrl}/connections.html</loc>\n    <lastmod>${connectionsDate}</lastmod>\n  </url>`,
    ]);
    const hubSitemap = wrapUrlset(
      indexableHubs.map((hub) =>
        urlEntry(
          absoluteUrl(hub.canonicalPath),
          latestDateOf(
            hub.people.map((person) => person.lastUpdatedAt),
            latestRosterDate,
          ),
        ),
      ),
    );
    const peopleSitemap = wrapUrlset(
      roster.map((person) =>
        urlEntry(absoluteUrl(personPath(person.id)), person.lastUpdatedAt?.slice(0, 10)),
      ),
    );

    const sitemapsDir = resolve(output, 'sitemaps');
    await rm(sitemapsDir, { recursive: true, force: true });
    await mkdir(sitemapsDir, { recursive: true });
    await Promise.all([
      writeFile(resolve(sitemapsDir, 'core.xml'), coreSitemap),
      writeFile(resolve(sitemapsDir, 'hubs.xml'), hubSitemap),
      writeFile(resolve(sitemapsDir, 'people.xml'), peopleSitemap),
    ]);

    const sitemapIndex = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <sitemap>\n    <loc>${siteUrl}/sitemaps/core.xml</loc>\n    <lastmod>${latestRosterDate}</lastmod>\n  </sitemap>\n  <sitemap>\n    <loc>${siteUrl}/sitemaps/hubs.xml</loc>\n    <lastmod>${latestRosterDate}</lastmod>\n  </sitemap>\n  <sitemap>\n    <loc>${siteUrl}/sitemaps/people.xml</loc>\n    <lastmod>${latestRosterDate}</lastmod>\n  </sitemap>\n</sitemapindex>\n`;
    await writeFile(resolve(output, 'sitemap.xml'), sitemapIndex);
  }

  console.log(
    `Generated ${roster.length} profile pages, ${fieldHubs.length} field hubs, ${allRegionHubs.length} region hubs, ${intersectionHubs.length} field-region hubs, ${universityHubs.length} university hubs, and ${alumniHubs.length} alumni hubs${development ? ', for development.' : ', and sitemap index.'}`,
  );
}

await main();
