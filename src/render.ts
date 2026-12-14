import {
  canonicalRank,
  countryFlag,
  displayName,
  displayUniversity,
  fieldOf,
  fieldPath,
  healthSubfieldOf,
  personPath,
  regionPath,
  type RosterEntry,
  sectorOf,
  vietnameseName,
} from './data.ts';
import { institutionNames } from './alma-mater.ts';
import { isFavorite } from './favorites-store.ts';
import { escapeHtml, isUnitedStates, safeHttpUrl } from './utils.ts';

export const SCHOLAR_ICON =
  '<path d="M12 3 1 9l11 6 9-4.91V17h2V9L12 3Z"/><path d="M5 12.18V16c0 1.66 3.13 3 7 3s7-1.34 7-3v-3.82l-7 3.82-7-3.82Z"/>';
export const PROFILE_ICON =
  '<path d="M12 3 3 9v2h18V9L12 3Zm-7 10v6h2v-6H5Zm6 0v6h2v-6h-2Zm6 0v6h2v-6h-2ZM3 21h18v-2H3v2Z"/>';
export const PERSONAL_SITE_ICON = '<path d="m12 3-9 8h3v10h5v-6h2v6h5V11h3l-9-8Z"/>';
export const LINKEDIN_ICON =
  '<path d="M6.94 5a2 2 0 1 1-4-.02 2 2 0 0 1 4 .02ZM7 8.48H3V21h4V8.48Zm6.32 0H9.34V21h3.94v-6.57c0-3.66 4.77-4 4.77 0V21H22v-7.93c0-6.17-7.06-5.94-8.68-2.91V8.48Z"/>';
export const STAR_ICON =
  '<path d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/>';

export function fieldDropdownLabel(field = '') {
  return field
    .replace(/\bSciences\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatLocation(person: RosterEntry) {
  const parts = [];
  if (person.city) parts.push(person.city);
  if (person.state && person.state !== person.city) parts.push(person.state);
  if (person.country && !isUnitedStates(person.country) && person.country !== person.city) {
    parts.push(person.country);
  }
  return parts.join(', ');
}

interface EntryIconLinkOptions {
  className: string;
  href: string;
  label: string;
  title: string;
  icon: string;
}

function entryIconLink({ className, href, label, title, icon }: EntryIconLinkOptions) {
  const safeHref = safeHttpUrl(href);
  if (!safeHref) return '';
  return ` <a class="${className}" href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(label)}" title="${escapeHtml(title)}"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg></a>`;
}

export function applyFavoriteToggle(button: HTMLButtonElement, favorited: boolean) {
  button.classList.toggle('is-favorite', favorited);
  button.setAttribute('aria-pressed', favorited ? 'true' : 'false');
  const label = favorited ? 'Remove from favorites' : 'Add to favorites';
  button.setAttribute('aria-label', label);
  button.title = label;
}

function displaySchools(value: string): string {
  return institutionNames(value).map(displayUniversity).join('; ');
}

// The PhD line; full labels (profile pages) also name the doctoral advisors when known.
function phdLine(person: RosterEntry, withAdvisors: boolean): string | undefined {
  const advisors = withAdvisors && person.phdAdvisors?.length ? person.phdAdvisors : undefined;
  const advisorText = advisors
    ? `advisor${advisors.length > 1 ? 's' : ''}: ${advisors.join(', ')}`
    : undefined;
  if (!person.phdInstitution) return advisorText && `PhD ${advisorText}`;
  const degree = [displaySchools(person.phdInstitution), person.phdYear].filter(Boolean).join(', ');
  return `PhD: ${degree}${advisorText ? ` (${advisorText})` : ''}`;
}

export function formatEducationDetails(person: RosterEntry, { fullLabels = false } = {}): string[] {
  const postdocPrefix = fullLabels ? 'Postdoctoral training' : 'Postdoc';
  const undergradPrefix = fullLabels ? 'Undergraduate' : 'Undergrad';
  return [
    person.postdocInstitution && `${postdocPrefix}: ${displaySchools(person.postdocInstitution)}`,
    phdLine(person, fullLabels),
    person.msInstitution && `MS: ${displaySchools(person.msInstitution)}`,
    person.mdInstitution && `MD: ${displaySchools(person.mdInstitution)}`,
    person.undergradInstitution &&
      `${undergradPrefix}: ${[displaySchools(person.undergradInstitution), person.undergradYear].filter(Boolean).join(', ')}`,
  ].filter(Boolean) as string[];
}

const MAX_CARD_TOPICS = 3;

// Labels every card in a sector would repeat, since the Sector filter already says them.
const SECTOR_IMPLIED: Record<string, { track?: string; institutionType?: string }> = {
  industry: { track: 'Industry Research', institutionType: 'Corporate research lab' },
};

export function renderRosterEntry(
  person: RosterEntry,
  baseUrl = '/',
  countryHubAvailable = true,
  activeSector = 'all',
  favorites?: ReadonlySet<string>,
) {
  const visibleName = displayName(person.name);
  const nativeName = vietnameseName(person);
  const implied = SECTOR_IMPLIED[activeSector] ?? {};
  // Outside academia nearly every rank is the catch-all "Researcher" (the exact title lives on the
  // linked profile), so it is noise there; the institution-type and track tags say more.
  const rank = canonicalRank(person);
  const shownRank = rank === 'Researcher' && sectorOf(person) !== 'academia' ? undefined : rank;
  const entryMeta = [
    shownRank,
    person.department,
    displayUniversity(person.university),
    formatLocation(person),
  ]
    .filter(Boolean)
    .join(' · ');
  const personField = fieldOf(person.department, person.university, person.researchAreas);
  const healthSubfield = personField === 'Health Sciences' ? healthSubfieldOf(person) : null;
  const fieldLabel = `${fieldDropdownLabel(personField)}${healthSubfield ? ` (${healthSubfield})` : ''}`;
  const fieldTag =
    personField === 'Others'
      ? `<span class="tag tag-field">${escapeHtml(fieldLabel)}</span>`
      : `<a class="tag tag-field tag-link" href="${escapeHtml(`${baseUrl}${fieldPath(personField)}`)}" title="Explore ${escapeHtml(personField)} discipline hub">${escapeHtml(fieldLabel)}</a>`;
  // The role line already names Teaching, Clinical, Research, and Emeritus appointments when shown,
  // so the track chip only appears when it adds something (e.g. Research on Gov & Labs cards where
  // the catch-all "Researcher" rank was hidden above).
  const trackInRole = Boolean(person.track && shownRank?.includes(person.track));
  const trackTag =
    !person.track || trackInRole || person.track === implied.track
      ? ''
      : `<span class="tag tag-track${person.track === 'Emeritus' ? ' tag-emeritus' : person.track === 'Deceased' ? ' tag-deceased' : ''}">${person.track === 'Emeritus' ? '🎓 Emeritus' : person.track === 'Deceased' ? '🏛️ Deceased' : escapeHtml(person.track)}</span>`;
  const institutionTypeTag =
    person.institutionType &&
    person.institutionType !== 'University' &&
    person.institutionType !== implied.institutionType
      ? `<span class="tag tag-institution-type">${escapeHtml(person.institutionType)}</span>`
      : '';
  const confirmationTag =
    person.confirmed === false
      ? '<span class="tag tag-unconfirmed" title="Reliable evidence supports this appointment, but an official current institutional profile was unavailable when it was added.">Unconfirmed</span>'
      : '';
  // Cards show the first few research areas; the profile page and search cover the rest.
  const researchAreas = person.researchAreas ?? [];
  const hiddenAreas = researchAreas.slice(MAX_CARD_TOPICS);
  const topicTags =
    researchAreas
      .slice(0, MAX_CARD_TOPICS)
      .map((area) => `<span class="tag tag-topic">${escapeHtml(area)}</span>`)
      .join('') +
    (hiddenAreas.length
      ? `<span class="tag tag-topic tag-more" title="${escapeHtml(hiddenAreas.join(', '))}">+${hiddenAreas.length}</span>`
      : '');
  const honors = (person.honors ?? [])
    .map((honor) => {
      const label = `${escapeHtml(honor.name)}${honor.year ? ` (${escapeHtml(String(honor.year))})` : ''}`;
      const safeSource = safeHttpUrl(honor.source);
      return safeSource
        ? `<a class="honor-link" href="${escapeHtml(safeSource)}" target="_blank" rel="noopener noreferrer">${label}</a>`
        : `<span class="honor-link">${label}</span>`;
    })
    .join(' · ');
  const portrait = person.portrait
    ? `<img class="entry-portrait" src="${escapeHtml(`${baseUrl}${person.portrait}`)}" alt="" width="64" height="80" loading="lazy" decoding="async">`
    : `<img class="entry-portrait entry-portrait-placeholder" src="${escapeHtml(`${baseUrl}default-portrait.svg`)}" alt="" width="64" height="80" loading="lazy" decoding="async">`;
  const educationDetails = formatEducationDetails(person);
  const institutionLabel =
    person.institutionType && person.institutionType !== 'University'
      ? 'institution'
      : 'university';
  const profileSourceLabel =
    person.confirmed === false ? 'Verification source' : `Official ${institutionLabel} profile`;
  const profileIcon = person.profileUrl
    ? entryIconLink({
        className: 'profile-link',
        href: person.profileUrl,
        label: `${visibleName} ${profileSourceLabel.toLowerCase()}`,
        title: profileSourceLabel,
        icon: PROFILE_ICON,
      })
    : '';
  const personalSiteIcon = person.websiteUrl
    ? entryIconLink({
        className: 'personal-site-link',
        href: person.websiteUrl,
        label: `${visibleName} website`,
        title: 'Website',
        icon: PERSONAL_SITE_ICON,
      })
    : '';
  const scholarIcon = person.scholarUrl
    ? entryIconLink({
        className: 'scholar-link',
        href: person.scholarUrl,
        label: `${visibleName} on Google Scholar`,
        title: 'Google Scholar',
        icon: SCHOLAR_ICON,
      })
    : '';
  const linkedinIcon = person.linkedinUrl
    ? entryIconLink({
        className: 'linkedin-link',
        href: person.linkedinUrl,
        label: `${visibleName} on LinkedIn`,
        title: 'LinkedIn',
        icon: LINKEDIN_ICON,
      })
    : '';
  const favorited = favorites ? favorites.has(person.id) : isFavorite(person.id);
  const favoriteLabel = favorited ? 'Remove from favorites' : 'Add to favorites';
  const favoriteToggle = `<button type="button" class="favorite-toggle${favorited ? ' is-favorite' : ''}" data-id="${escapeHtml(person.id)}" aria-pressed="${favorited ? 'true' : 'false'}" aria-label="${favoriteLabel}" title="${favoriteLabel}"><svg viewBox="0 0 24 24" aria-hidden="true">${STAR_ICON}</svg></button>`;

  const countryTarget =
    person.country && !['United States', 'US', 'USA'].includes(person.country)
      ? person.country
      : 'United States';
  const countryTargetUrl = countryHubAvailable
    ? `${baseUrl}${regionPath(countryTarget)}`
    : `${baseUrl}?loc=${encodeURIComponent(countryTarget === 'United States' ? 'US' : countryTarget)}`;
  const locRel = countryHubAvailable ? '' : ' rel="nofollow"';
  const locBadge = `<a class="loc-badge-link" href="${escapeHtml(countryTargetUrl)}"${locRel} title="${countryHubAvailable ? 'Explore' : 'Filter'} ${escapeHtml(person.country || 'United States')} directory"><span class="loc-badge"><span class="country-flag" aria-hidden="true">${countryFlag(person.country)}</span></span></a>`;

  return `
    <div class="entry entry-with-portrait">
      ${portrait}
      <div class="entry-content">
        <div class="entry-name-row">
          <a class="entry-name" href="${escapeHtml(`${baseUrl}${personPath(person.id)}`)}">${escapeHtml(visibleName)}</a>
          <span class="entry-vietnamese-name">(${escapeHtml(nativeName)})</span>
          <span class="entry-links">${locBadge}${profileIcon}${personalSiteIcon}${scholarIcon}${linkedinIcon}${favoriteToggle}</span>
        </div>
        <div class="entry-meta">${escapeHtml(entryMeta)}</div>
        ${educationDetails.length ? `<div class="entry-details">${educationDetails.map((value) => escapeHtml(value)).join('; ')}</div>` : ''}
        ${honors ? `<div class="entry-honors"><span class="honors-label">Honors:</span> ${honors}</div>` : ''}
        <div class="tags">${fieldTag}${trackTag}${institutionTypeTag}${confirmationTag}${topicTags}</div>
      </div>
    </div>
  `;
}
