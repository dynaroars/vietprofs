import './style.css';
import './directory.css';
import './stats-components.css';
import { KEYWORD_ALIASES } from './keywords.ts';
import { loadStatsHistory, type StatsHistoryPoint } from './stats-history.ts';
import {
  FIELDS,
  INSTITUTION_TYPES,
  LOCATION_LABELS,
  LOCATIONS,
  TRACKS,
  buildSearchIndex,
  continentOf,
  countryFlag,
  displayName,
  fieldOf,
  fieldPath,
  fieldRegionPath,
  filterRoster,
  hasEnoughPeopleForIndexedHub,
  hasEnoughPeopleForRosterHub,
  institutionTypeOf,
  loadRelationships,
  loadRoster,
  locationMatches,
  personPath,
  regionPath,
  ROSTER_CONTINENTS,
  SECTORS,
  SECTOR_LABELS,
  sectorOf,
  type Sector,
  universityPath,
  uniqueCities,
  uniqueCountries,
  uniqueDepartments,
  uniquePhdInstitutions,
  uniqueRanks,
  uniqueResearchAreas,
  uniqueStates,
  uniqueUndergradInstitutions,
  type Roster,
  type RosterEntry,
} from './data.ts';
import {
  almaMaterInfo,
  almaMaterPath,
  trainingInstitutions,
  vietnameseAlmaMaters,
} from './alma-mater.ts';
import { abbreviateInsightText, escapeHtml, isUnitedStates, showToast } from './utils.ts';
import { applyFavoriteToggle, fieldDropdownLabel, renderRosterEntry } from './render.ts';
import {
  clearRecentProfiles,
  loadFavorites,
  loadRecentProfiles,
  toggleFavorite,
} from './favorites-store.ts';
import { locationForQuery } from './filter-state.ts';
import { renderAddFab } from './add-fab.ts';
import { ICONS } from './see-also.ts';
import { renderShareMenu } from './share.ts';
import {
  createSearchController,
  focusQuietly,
  parseKeywordQuery as parseKeywordQueryShared,
  setupSearchHelp,
  shuffle,
} from './search-kit.ts';
import { setupBackToTop } from './back-to-top.ts';

const app = document.getElementById('app');

function pickRandomUnique<T>(values: readonly T[], count: number): T[] {
  return shuffle([...new Set(values)]).slice(0, count);
}

// One directory with three sectors. `all` (the default) shows everyone; the Sector filter narrows
// to one, and the track/employer filters depend on it. Module-level so the label helpers below can
// follow the selection.
type SectorChoice = 'all' | Sector;
let activeSector: SectorChoice = 'all';
// Hub pages and "institution" wording suit the default view and Academia; Gov & Labs and
// Industry say "organization" and don't link to the (all-entry) hubs.
const isAcademia = () => activeSector === 'all' || activeSector === 'academia';

function parseSector(value: string | null | undefined): SectorChoice {
  return SECTORS.find((sector) => sector === value) ?? 'all';
}

// Keyword prefixes let the single search box target one field directly (e.g. "Name: Nguyen"),
// without needing the scope dropdown. Aliases map several spellings to the same scope value the
// dropdown already uses, so both paths produce identical results.
// The organization keyword is sector-aware ("University:" only in Academia); every old prefix
// still parses through KEYWORD_ALIASES, and `type` (alias `institution`) is the separate institution-type scope.
const ORGANIZATION_LABELS: Record<SectorChoice, string> = {
  all: 'Organization',
  academia: 'University',
  labs: 'Organization',
  industry: 'Employer',
};
const ORGANIZATION_EXAMPLES: Record<SectorChoice, string> = {
  all: 'George Mason University',
  academia: 'George Mason University',
  labs: 'Argonne National Laboratory',
  industry: 'Google',
};
const TYPE_EXAMPLES: Record<SectorChoice, string> = {
  all: 'Corporate research lab',
  academia: 'University',
  labs: 'Public research institute',
  industry: 'Corporate research lab',
};
const TRACK_EXAMPLES: Record<SectorChoice, string> = {
  all: 'Tenure-line',
  academia: 'Tenure-line',
  labs: 'Government & Defense',
  industry: 'Industry Research',
};
const RANK_EXAMPLES: Record<SectorChoice, string> = {
  all: 'Researcher',
  academia: 'Associate Professor',
  labs: 'Researcher',
  industry: 'Researcher',
};
const KEYWORD_LABELS: Record<string, string> = {
  name: 'Name',
  get university() {
    return ORGANIZATION_LABELS[activeSector];
  },
  type: 'Type',
  track: 'Track',
  department: 'Department',
  rank: 'Rank',
  research: 'Research',
  honors: 'Honors',
  phd: 'PhD',
  undergrad: 'Ugrad',
  trained: 'Trained',
  city: 'City',
  connection: 'Connection',
};

const KEYWORD_ICONS: Record<string, string> = {
  name: '👤',
  university: '🏛️',
  type: '🏷️',
  track: '🧭',
  department: '🏢',
  rank: '🎓',
  research: '🔬',
  honors: '🏅',
  phd: '🎓',
  undergrad: '📚',
  trained: '🎒',
  city: '📍',
  connection: '🔗',
};

const KEYWORD_EXAMPLES: Record<string, string> = {
  name: 'ThanhVu Nguyen',
  get university() {
    return ORGANIZATION_EXAMPLES[activeSector];
  },
  get type() {
    return TYPE_EXAMPLES[activeSector];
  },
  get track() {
    return TRACK_EXAMPLES[activeSector];
  },
  department: 'Computer Science',
  get rank() {
    return RANK_EXAMPLES[activeSector];
  },
  research: 'Software Engineering',
  honors: 'NSF CAREER Award',
  phd: 'University of New Mexico',
  undergrad: 'Pennsylvania State University',
  trained: 'Stanford University',
  city: 'Boston',
  connection: 'co-author, mentorship',
};

function renderKeywordHelpItems(): string {
  return Object.entries(KEYWORD_LABELS)
    .map(
      ([scope, label]) =>
        `<li><code>${escapeHtml(label)}:</code> ${escapeHtml(KEYWORD_EXAMPLES[scope] ?? '')}</li>`,
    )
    .join('');
}

function parseKeywordQuery(raw: string): { scope: string; query: string } | null {
  const parsed = parseKeywordQueryShared(raw, (key) =>
    Object.hasOwn(KEYWORD_ALIASES, key) ? KEYWORD_ALIASES[key] : undefined,
  );
  return parsed ? { scope: parsed.key, query: parsed.query } : null;
}

const PAPER_ICON =
  'M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm7 1.5V9h5.5L13 3.5ZM8 13h8v1.5H8V13Zm0 3.5h8V18H8v-1.5Z';
const EXTERNAL = ' target="_blank" rel="noopener noreferrer"';

// Header links are icon-only; the label is the accessible name and the hover tooltip.
function siteNavLink(href: string, label: string, icon: string, attrs = ''): string {
  const name = escapeHtml(label);
  return `<a href="${escapeHtml(href)}"${attrs} aria-label="${name}" title="${name}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg></a>`;
}

function renderShell() {
  // Keep prerendered directory intro & hub links in the DOM while data.json loads so crawlers
  // (like Googlebot Smartphone) never snapshot an empty "Loading directory…" shell.
  const prerenderedBrowse = app.querySelector('.prerendered-directory')?.innerHTML ?? '';
  app.innerHTML = `
    <header>
      <div class="title-row">
        <h1><a class="home-link brand-link" href="${import.meta.env.BASE_URL}" id="home-link" title="A Public Directory of the Vietnamese Academic and Research Diaspora Worldwide"><img class="brand-logo" src="${import.meta.env.BASE_URL}vietprofs-bamboo-v.svg" alt="" width="56" height="56"><span>Vietnamese Research Diaspora</span></a></h1>
        <div class="header-icons">
          <a class="icon-link roars-link" href="https://roars.dev" target="_blank" rel="noopener noreferrer" aria-label="ROARS Lab website" title="ROARS Lab website"></a>
        </div>
      </div>
      <p class="site-updated">Updated <time datetime="${escapeHtml(__SITE_UPDATED__)}">${escapeHtml(__SITE_UPDATED_LABEL__)}</time></p>
    </header>
    <div class="controls">
      <div class="search-box">
        <div class="search-fields">
          <div class="search-input-shell">
            <button id="search-scope-chip" class="search-scope-chip" type="button" aria-label="Remove search scope" hidden>
              <span id="search-scope-chip-label"></span>
              <span class="search-scope-chip-remove" aria-hidden="true">×</span>
            </button>
            <button id="search-state-chip" class="search-scope-chip" type="button" aria-label="Remove state filter" hidden>
              <span id="search-state-chip-label"></span>
              <span class="search-scope-chip-remove" aria-hidden="true">×</span>
            </button>
            <input id="search" class="search-input" type="search" autocomplete="off" placeholder="Search by name, field, or organization" aria-label="Search" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="search-suggestion-panel" />
            <button type="button" id="search-help-btn" class="search-help-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="search-help-panel" aria-label="Search syntax help" title="Search syntax help"><span class="search-help-icon" aria-hidden="true">?</span></button>
          </div>
          <div id="search-suggestion-panel" class="search-suggestion-panel" role="listbox" hidden></div>
        </div>
        <div id="search-help-panel" class="search-help-panel" role="dialog" aria-label="Search syntax help" hidden>
          <p><strong>QUERY SYNTAX</strong></p>
          <p>Type a keyword prefix to search one field directly:</p>
          <ul>
            ${renderKeywordHelpItems()}
          </ul>
        </div>
      </div>
      <select id="sector-filter" class="field-select sector-select" aria-label="Filter by sector">
        <option value="all">All Sectors</option>
      </select>
      <select id="location-filter" class="field-select location-select" aria-label="Filter by location">
      </select>
      <select id="field-filter" class="field-select" aria-label="Filter by field">
        <option value="all">All Fields</option>
      </select>
      <select id="track-filter" class="field-select track-select" aria-label="Filter by track">
        <option value="all">All Tracks</option>
      </select>
      <select id="employer-filter" class="field-select employer-select" aria-label="Filter by employer" hidden>
        <option value="all">All Employers</option>
      </select>
      <select id="sort-order" class="field-select sort-select" aria-label="Sort order">
        <option value="random">Random Order</option>
        <option value="vp-newest">Recently Added</option>
        <option value="recent">Recently Updated</option>
        <option value="last-name">Last Name</option>
        <option value="first-name">First Name</option>
      </select>
    </div>
    <nav class="browser-shelf" id="browser-shelf" aria-label="Saved browser data" hidden></nav>
    <div class="examples" id="examples"></div>
    <div class="result-row">
      <p class="result-count" id="result-count" aria-live="polite"></p>
      <nav class="site-nav" aria-label="Site">
          ${siteNavLink('./?view=insights', 'Diaspora Insights & Pathways', ICONS.insights, ' data-view="insights" rel="nofollow"')}
          ${siteNavLink('connections.html', 'Research Connections', ICONS.connections)}
          ${siteNavLink('./?view=health', 'Data Health & Completeness', ICONS.health, ' data-view="health" rel="nofollow"')}
          ${siteNavLink(`${import.meta.env.BASE_URL}vietprofs.pdf`, 'Read the paper (PDF)', PAPER_ICON, EXTERNAL)}
          ${renderShareMenu({ title: 'VietProfs: Vietnamese scholars and scientists worldwide' })}
        </nav>
    </div>
    <div class="roster" id="roster"><p class="empty-state">Loading directory…</p></div>
    <section class="directory-browse" id="directory-browse" aria-label="Browse VietProfs directory">${prerenderedBrowse}</section>
    ${renderAddFab('submit.html')}
    <button type="button" id="back-to-top" class="back-to-top" aria-label="Back to top" title="Back to top" hidden>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M18 15l-6-6-6 6"/>
      </svg>
    </button>
  `;
}

// Tooltip copy shown on the track qualifier word in the result count — only rendered when every
// entry currently displayed shares one track; a mixed set (the "all tracks" default) drops the
// qualifier entirely rather than mislabeling a mixed roster as one or the other.
const TRACK_INFO: Record<string, { label: string; tooltip: string }> = {
  'Tenure-line': {
    label: 'tenure-line',
    tooltip:
      'On the tenure track or already tenured — not adjunct, visiting, teaching-only, research-track, or emeritus.',
  },
  Teaching: {
    label: 'teaching-track',
    tooltip:
      'A full-time, continuing/permanent non-tenure-track teaching appointment — not adjunct, visiting, postdoctoral, or affiliate.',
  },
  Research: {
    label: 'research-track',
    tooltip:
      'A stable faculty or faculty-equivalent research appointment — not a postdoctoral, visiting, or other temporary research role.',
  },
  Clinical: {
    label: 'clinical-track',
    tooltip:
      'A stable clinical faculty appointment — not adjunct, visiting, or other temporary clinical work.',
  },
  'Admin and Staff': {
    label: 'admin-and-staff',
    tooltip:
      'A senior academic leader (dean, provost, president) without a faculty rank on another track, or a faculty-status or senior permanent academic librarian or archivist — not an ordinary staff or temporary role.',
  },
  Emeritus: {
    label: 'emeritus',
    tooltip:
      'A formally conferred emeritus title after a tenure-line career — not just retirement without the conferred title.',
  },
  Deceased: {
    label: 'deceased',
    tooltip:
      'Deceased or historical scholars who held a qualifying university faculty or eligible research-institute appointment outside Vietnam.',
  },
  'Industry Research': {
    label: 'industry',
    tooltip:
      'A research scientist, research director, or senior technical contributor appointment at an industrial research laboratory or corporate R&D organization.',
  },
  'Policy & Think Tank': {
    label: 'policy & think tank',
    tooltip:
      'A fellow, researcher, or economist appointment at a policy research organization, think tank, or international institution.',
  },
  'Government & Defense': {
    label: 'gov & defense',
    tooltip:
      'A research scientist, engineer, or leader at a government agency, national laboratory, or defense research organization.',
  },
};

function trackQualifier(roster: Roster): string {
  const tracks = new Set(
    roster.map((p) => p.track).filter((track): track is string => Boolean(track)),
  );
  if (tracks.size !== 1) return '';
  const trackName = [...tracks][0] ?? '';
  const info = TRACK_INFO[trackName] ?? {
    label: trackName.toLowerCase(),
    tooltip: trackName,
  };
  return ` <span class="term" tabindex="0" data-tooltip="${escapeHtml(info.tooltip)}">${escapeHtml(info.label)}</span>`;
}

interface RenderOptions {
  field?: string;
  location?: string;
  hasIntersectionHub?: boolean;
  hasLocationHub?: boolean;
  availableRegionHubs?: ReadonlySet<string>;
}

interface OptionEntry {
  value: string;
  label: string;
}

function namePart(person: RosterEntry, part: 'first' | 'last'): string {
  const words = displayName(person.name).trim().split(/\s+/);
  return (part === 'first' ? words[0] : words.at(-1)) ?? '';
}

const enCollator = new Intl.Collator('en', { sensitivity: 'base' });

function sortRoster(roster: Roster, order: string): Roster {
  const favorites = new Set(loadFavorites());
  if (
    order !== 'last-name' &&
    order !== 'first-name' &&
    order !== 'vp-newest' &&
    order !== 'recent'
  ) {
    return [...roster].sort((a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id)));
  }
  const keyed = roster.map((person) => {
    const fav = Number(favorites.has(person.id));
    if (order === 'vp-newest') {
      return {
        person,
        fav,
        num: Number.parseInt(person.id.replace(/\D/g, ''), 10) || 0,
        primary: '',
        full: '',
      };
    }
    if (order === 'recent') {
      return {
        person,
        fav,
        num: Date.parse(person.lastUpdatedAt ?? '') || 0,
        primary: namePart(person, 'last'),
        full: displayName(person.name),
      };
    }
    return {
      person,
      fav,
      num: 0,
      primary: namePart(person, order === 'last-name' ? 'last' : 'first'),
      full: displayName(person.name),
    };
  });
  keyed.sort((a, b) => {
    if (b.fav !== a.fav) return b.fav - a.fav;
    if (order === 'vp-newest') return b.num - a.num;
    if (order === 'recent' && b.num !== a.num) return b.num - a.num;
    return enCollator.compare(a.primary, b.primary) || enCollator.compare(a.full, b.full);
  });
  return keyed.map((entry) => entry.person);
}

const ROSTER_BATCH_SIZE = 60;
let rosterObserver: IntersectionObserver | null = null;
let renderRosterSeq = 0;

function cancelRosterBatching() {
  renderRosterSeq++;
  if (rosterObserver) {
    rosterObserver.disconnect();
    rosterObserver = null;
  }
}

function renderRoster(
  roster: Roster,
  {
    field,
    location,
    hasIntersectionHub = false,
    hasLocationHub = false,
    availableRegionHubs = new Set<string>(),
  }: RenderOptions = {},
) {
  cancelRosterBatching();
  const rosterEl = document.getElementById('roster');
  const countEl = document.getElementById('result-count');
  const institutions = new Set(roster.map((p) => p.university)).size;
  const isFieldFiltered = Boolean(field && field !== 'all');
  const isLocationFiltered = Boolean(location && location !== 'World');
  const locationTargetName = location === 'US' ? 'United States' : (location ?? 'United States');
  const fieldTarget =
    isFieldFiltered && field !== 'Others' && isAcademia()
      ? `${import.meta.env.BASE_URL}${
          hasIntersectionHub && isLocationFiltered
            ? fieldRegionPath(field as string, locationTargetName)
            : fieldPath(field as string)
        }`
      : '';
  const fieldPhrase = isFieldFiltered
    ? fieldTarget
      ? ` in <a class="result-count-link" href="${escapeHtml(fieldTarget)}" title="Open ${escapeHtml(field as string)}${hasIntersectionHub && isLocationFiltered ? ` in ${escapeHtml(locationTargetName)}` : ''} hub">${escapeHtml(field as string)} ↗</a>`
      : ` in ${escapeHtml(field as string)}`
    : '';
  const locationTarget =
    isLocationFiltered && isAcademia()
      ? `${import.meta.env.BASE_URL}${regionPath(locationTargetName)}`
      : '';
  const rawLocationName =
    location === 'US'
      ? 'the United States'
      : location === 'World' || !location
        ? 'the World'
        : location;
  const locationPhrase =
    isLocationFiltered && hasLocationHub && isAcademia()
      ? `<a class="result-count-link" href="${escapeHtml(locationTarget)}" title="Open ${escapeHtml(rawLocationName)} region hub">${escapeHtml(rawLocationName)} ↗</a>`
      : escapeHtml(rawLocationName);
  const peopleLabel = roster.length === 1 ? 'person' : 'people';
  const orgWord =
    activeSector === 'academia'
      ? institutions === 1
        ? 'institution'
        : 'institutions'
      : institutions === 1
        ? 'organization'
        : 'organizations';
  countEl.innerHTML = `${roster.length}${trackQualifier(roster)} ${peopleLabel}${fieldPhrase} across ${institutions} ${orgWord} in ${locationPhrase}.`;

  if (roster.length === 0) {
    rosterEl.innerHTML = '<p class="empty-state">No matches. Try a different search or filter.</p>';
    return;
  }

  const favorites = new Set(loadFavorites());
  const renderCard = (person: RosterEntry) => {
    const countryTarget =
      person.country && !['United States', 'US', 'USA'].includes(person.country)
        ? person.country
        : 'United States';
    return renderRosterEntry(
      person,
      import.meta.env.BASE_URL,
      availableRegionHubs.has(countryTarget),
      activeSector,
      favorites,
    );
  };

  const seq = renderRosterSeq;
  let rendered = Math.min(ROSTER_BATCH_SIZE, roster.length);
  rosterEl.innerHTML = roster.slice(0, rendered).map(renderCard).join('');

  if (rendered >= roster.length) return;

  const sentinel = document.createElement('div');
  sentinel.id = 'roster-sentinel';
  sentinel.className = 'roster-sentinel';
  const loadMoreBtn = document.createElement('button');
  loadMoreBtn.type = 'button';
  loadMoreBtn.className = 'roster-load-more';
  const updateButtonLabel = () => {
    loadMoreBtn.textContent = `Show more (${rendered.toLocaleString()} of ${roster.length.toLocaleString()})`;
  };
  updateButtonLabel();
  sentinel.append(loadMoreBtn);
  rosterEl.append(sentinel);

  const appendNextBatch = () => {
    if (seq !== renderRosterSeq || rendered >= roster.length) return;
    const nextEnd = Math.min(rendered + ROSTER_BATCH_SIZE, roster.length);
    const html = roster.slice(rendered, nextEnd).map(renderCard).join('');
    sentinel.insertAdjacentHTML('beforebegin', html);
    rendered = nextEnd;
    if (rendered >= roster.length) {
      sentinel.remove();
      if (rosterObserver) {
        rosterObserver.disconnect();
        rosterObserver = null;
      }
    } else {
      updateButtonLabel();
      // Re-observe so continuous scrolling to the bottom keeps loading even if
      // the sentinel never leaves the 600px rootMargin.
      if (rosterObserver) {
        rosterObserver.unobserve(sentinel);
        rosterObserver.observe(sentinel);
      }
    }
  };

  loadMoreBtn.addEventListener('click', appendNextBatch);

  if (typeof IntersectionObserver !== 'undefined') {
    rosterObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          appendNextBatch();
        }
      },
      { rootMargin: '600px 0px' },
    );
    rosterObserver.observe(sentinel);
  }
}

function dailyShuffle<T>(items: readonly T[]): T[] {
  // Deterministic UTC-day seed so visitors and search crawlers see a stable default roster
  // throughout the day while still rotating fairly every day.
  const dayKey = new Date().toISOString().slice(0, 10);
  let seed = 2166136261;
  for (let i = 0; i < dayKey.length; i += 1) {
    seed ^= dayKey.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const nextRand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function init() {
  renderShell();

  let roster: Roster;
  const relationshipsPromise = loadRelationships();
  try {
    // Keep one randomized order for the day so the default directory view is fair without
    // reshuffling on every reload or crawl.
    const rawRoster = await loadRoster();
    roster = dailyShuffle(rawRoster);
  } catch {
    document.getElementById('roster').innerHTML =
      '<p class="empty-state">Could not load the roster. Please refresh the page or try again later.</p>';
    return;
  }
  let relationshipDatabase: Awaited<ReturnType<typeof loadRelationships>> = {
    version: 1,
    updatedAt: '',
    relationships: [],
  };
  const searchIndex = buildSearchIndex(roster);
  const fieldByPerson = new WeakMap<RosterEntry, string>(
    roster.map((person) => [
      person,
      fieldOf(person.department, person.university, person.researchAreas),
    ]),
  );
  const personFieldOf = (person: RosterEntry): string =>
    fieldByPerson.get(person) ??
    fieldOf(person.department, person.university, person.researchAreas);
  // Single O(N) tally for country, continent, field, track, organization, and alma mater counts used at startup.
  const allCountryCounts = new Map<string, number>();
  const allContinentCounts = new Map<string, number>();
  const fieldCounts = new Map<string, number>();
  const trackCounts = new Map<string, number>();
  const universityCounts = new Map<string, number>();
  const alumniCounts = new Map<string, number>();
  for (const person of roster) {
    const rawCountry = person.country || 'United States';
    const countryKey = isUnitedStates(rawCountry) ? 'US' : rawCountry;
    allCountryCounts.set(countryKey, (allCountryCounts.get(countryKey) ?? 0) + 1);
    const cont = continentOf(person.country);
    allContinentCounts.set(cont, (allContinentCounts.get(cont) ?? 0) + 1);
    const f = personFieldOf(person);
    fieldCounts.set(f, (fieldCounts.get(f) ?? 0) + 1);
    if (person.track) trackCounts.set(person.track, (trackCounts.get(person.track) ?? 0) + 1);
    if (person.university) {
      universityCounts.set(person.university, (universityCounts.get(person.university) ?? 0) + 1);
    }
    for (const school of vietnameseAlmaMaters(person))
      alumniCounts.set(school, (alumniCounts.get(school) ?? 0) + 1);
  }
  const availableRegionHubs = new Set<string>();
  for (const [key, count] of allCountryCounts) {
    if (hasEnoughPeopleForRosterHub(count)) {
      availableRegionHubs.add(key === 'US' ? 'United States' : key);
    }
  }
  for (const [cont, count] of allContinentCounts) {
    if (hasEnoughPeopleForRosterHub(count)) availableRegionHubs.add(cont);
  }

  const browseEl = document.getElementById('directory-browse');
  if (browseEl) {
    const base = import.meta.env.BASE_URL;
    const renderLinks = (items: Array<{ label: string; href: string }>) =>
      items
        .map(({ label, href }) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`)
        .join('');
    const fieldLinks = FIELDS.map((field) => ({
      field,
      count: fieldCounts.get(field) ?? 0,
    }))
      .filter(({ count }) => hasEnoughPeopleForIndexedHub(count))
      .sort((a, b) => b.count - a.count || a.field.localeCompare(b.field))
      .map(({ field, count }) => ({
        label: `${field} (${count})`,
        href: `${base}${fieldPath(field)}`,
      }));
    const regionLinks = [
      ...ROSTER_CONTINENTS.map((continent) => ({
        name: continent as string,
        count: allContinentCounts.get(continent) ?? 0,
      })),
      ...[...allCountryCounts.entries()].map(([key, count]) => ({
        name: key === 'US' ? 'United States' : key,
        count,
      })),
    ]
      .filter(({ count }) => hasEnoughPeopleForIndexedHub(count))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .map(({ name, count }) => ({
        label: `${name} (${count})`,
        href: `${base}${regionPath(name)}`,
      }));
    const alumniLinks = [...alumniCounts.entries()]
      .filter(([, count]) => hasEnoughPeopleForIndexedHub(count))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 24)
      .map(([school, count]) => ({
        label: `${almaMaterInfo(school)?.short ?? school} (${count})`,
        href: `${base}${almaMaterPath(school)}`,
      }));
    const universityLinks = [...universityCounts.entries()]
      .filter(([, count]) => hasEnoughPeopleForIndexedHub(count))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 24)
      .map(([university, count]) => ({
        label: `${university} (${count})`,
        href: `${base}${universityPath(university)}`,
      }));
    browseEl.innerHTML = `
      <h2 class="directory-browse-heading">Browse VietProfs</h2>
      <p class="directory-browse-intro"><strong>VietProfs</strong> is an open, verified directory of ${roster.length.toLocaleString('en-US')} Vietnamese and Vietnamese-diaspora scholars, researchers, and scientists across ${allCountryCounts.size} countries and ${universityCounts.size.toLocaleString('en-US')} universities, research institutes, and corporate labs worldwide.</p>
      <div class="directory-browse-groups">
        <div class="directory-browse-group">
          <h3>Disciplines</h3>
          <div class="directory-browse-links">${renderLinks(fieldLinks)}</div>
        </div>
        <div class="directory-browse-group">
          <h3>Regions</h3>
          <div class="directory-browse-links">${renderLinks(regionLinks)}</div>
        </div>
        <div class="directory-browse-group">
          <h3>Vietnamese Alma Maters</h3>
          <div class="directory-browse-links">${renderLinks(alumniLinks)}</div>
        </div>
        <div class="directory-browse-group">
          <h3>Top Organizations</h3>
          <div class="directory-browse-links">${renderLinks(universityLinks)}</div>
        </div>
        <div class="directory-browse-group">
          <h3>Resources</h3>
          <div class="directory-browse-links">
            <a href="${escapeHtml(`${base}connections.html`)}">Research Connections</a>
            <a href="${escapeHtml(`${base}submit.html`)}">Submit or Update an Entry</a>
            <a href="${escapeHtml(`${base}vietprofs.pdf`)}" target="_blank" rel="noopener noreferrer">Read the Paper (PDF)</a>
          </div>
        </div>
      </div>
    `;
  }

  const activeTracks = [
    ...new Set([
      ...TRACKS,
      ...roster.map((person) => person.track).filter((t): t is string => Boolean(t)),
    ]),
  ];

  // Matches everything filterRoster actually searches over (name, university, city, state, country,
  // department, rank, research areas, degree institutions, and honors) so a suggestion always yields at least one result.
  const nameSuggestionValues = [
    ...new Set(
      roster.flatMap((p) => {
        const name = displayName(p.name);
        const withoutInitials = name
          .replace(/\b[A-Z]\.\s*/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        return [name, withoutInitials];
      }),
    ),
  ].sort();
  const rankSuggestionValues = uniqueRanks(roster);
  const suggestionValues = [
    ...new Set([
      ...nameSuggestionValues,
      ...roster.map((p) => p.university),
      ...uniqueDepartments(roster),
      ...rankSuggestionValues,
      ...uniqueCities(roster),
      ...uniqueStates(roster),
      ...uniqueCountries(roster),
      ...uniqueResearchAreas(roster),
      ...uniquePhdInstitutions(roster),
      ...uniqueUndergradInstitutions(roster),
    ]),
  ].sort();
  const suggestionSources = new Map<string, string[]>([
    ['name', nameSuggestionValues],
    ['rank', rankSuggestionValues],
    ['field', FIELDS.filter((field) => (fieldCounts.get(field) ?? 0) > 0)],
    ['track', activeTracks.filter((track) => (trackCounts.get(track) ?? 0) > 0)],
    ['research', uniqueResearchAreas(roster)],
    [
      'honors',
      [
        ...new Set(
          roster
            .flatMap((p) =>
              (p.honors ?? []).flatMap((honor) => [honor.name, honor.organization ?? '']),
            )
            .filter(Boolean),
        ),
      ].sort(),
    ],
    ['university', [...new Set(roster.map((p) => p.university))].sort()],
    ['type', INSTITUTION_TYPES.filter((type) => roster.some((p) => institutionTypeOf(p) === type))],
    ['department', uniqueDepartments(roster)],
    ['phd', uniquePhdInstitutions(roster)],
    ['undergrad', uniqueUndergradInstitutions(roster)],
    ['trained', [...new Set(roster.flatMap(trainingInstitutions))].sort()],
    ['city', uniqueCities(roster)],
  ]);
  const searchInput = document.getElementById('search') as HTMLInputElement;
  // The full placeholder doesn't fit a phone-width box.
  const narrowScreen = window.matchMedia('(max-width: 560px)');
  const applySearchPlaceholder = () => {
    const rosterSize = roster
      .filter((p) => activeSector === 'all' || sectorOf(p) === activeSector)
      .length.toLocaleString('en-US');
    const orgWord = activeSector === 'academia' ? 'university' : 'organization';
    searchInput.placeholder = narrowScreen.matches
      ? `Search ${rosterSize} people`
      : `Search ${rosterSize} people by name, field, or ${orgWord}`;
  };
  applySearchPlaceholder();
  narrowScreen.addEventListener('change', applySearchPlaceholder);
  const searchScopeChip = document.getElementById('search-scope-chip') as HTMLButtonElement;
  const searchScopeChipLabel = document.getElementById('search-scope-chip-label') as HTMLElement;
  const searchStateChip = document.getElementById('search-state-chip') as HTMLButtonElement;
  const searchStateChipLabel = document.getElementById('search-state-chip-label') as HTMLElement;
  const suggestionPanel = document.getElementById('search-suggestion-panel') as HTMLElement;
  const browserShelf = document.getElementById('browser-shelf') as HTMLElement;
  const sectorSelect = document.getElementById('sector-filter') as HTMLSelectElement;
  const employerSelect = document.getElementById('employer-filter') as HTMLSelectElement;
  const locationSelect = document.getElementById('location-filter') as HTMLSelectElement;
  const fieldSelect = document.getElementById('field-filter') as HTMLSelectElement;
  const trackSelect = document.getElementById('track-filter') as HTMLSelectElement;
  const sortSelect = document.getElementById('sort-order') as HTMLSelectElement;
  const filterState = {
    state: '',
    insights: false,
    health: false,
    location: 'World',
    field: 'all',
    track: 'all',
    employer: 'all',
  };
  // Search box: a typed/pasted "Keyword: value" prefix becomes a removable scope chip
  // (createSearchController in the shared search-kit), with an in-page suggestion listbox.
  // An in-page listbox rather than a native <datalist>: browser-owned datalist popups can
  // flicker or close while the debounced search results update, especially in Chromium.
  const search = createSearchController({
    input: searchInput,
    scopeChip: searchScopeChip,
    scopeChipLabel: searchScopeChipLabel,
    suggestionPanel,
    keywordMeta: Object.fromEntries(
      Object.keys(KEYWORD_LABELS).map((scope) => [
        scope,
        {
          get label() {
            return KEYWORD_LABELS[scope] as string;
          },
          icon: KEYWORD_ICONS[scope],
        },
      ]),
    ),
    resolveKey: (key) => (Object.hasOwn(KEYWORD_ALIASES, key) ? KEYWORD_ALIASES[key] : undefined),
    // A common surname matches dozens of names; the panel scrolls, so list enough to reach them.
    maxSuggestions: 50,
    // Free text completes over everything filterRoster searches; scopes without their own list
    // (e.g. Connection) fall back to the same combined list.
    getSuggestions: (key) => suggestionSources.get(key) ?? suggestionValues,
    unscopedKey: 'all',
    showAllWhenEmpty: 20,
    formatQuery: (_key, label, query) => `${label}:${query ? ` ${query}` : ''}`,
    debounceMs: 150,
    onChange: () => update({ fromSearch: true }),
  });

  function renderStateFilterChip() {
    searchStateChip.hidden = !filterState.state;
    if (!filterState.state) {
      searchStateChipLabel.textContent = '';
      return;
    }
    searchStateChipLabel.textContent = `📍 ${filterState.state}`;
    searchStateChip.setAttribute('aria-label', `Remove ${filterState.state} state filter`);
  }

  function setSearchValue(raw: string) {
    search.setSearchValue(raw);
  }

  function clearSearch() {
    setSearchValue('');
  }

  function searchQueryValue() {
    return search.searchQueryValue();
  }

  // The scope chip remains the source of truth until the user removes it.
  function effectiveSearch() {
    const activeSearchScope = search.activeScope();
    if (activeSearchScope) {
      return { scope: activeSearchScope, query: searchInput.value, isKeyword: true };
    }
    const parsed = parseKeywordQuery(searchInput.value);
    return parsed
      ? { scope: parsed.scope, query: parsed.query, isKeyword: true }
      : { scope: 'all', query: searchInput.value, isKeyword: false };
  }

  function autoSelectLocationForQuery() {
    const { scope, query } = effectiveSearch();
    const nextLocation = locationForQuery(roster, searchIndex, {
      query,
      searchScope: scope,
      state: filterState.state,
      currentLocation: filterState.location,
      field: filterState.field,
      track: filterState.track,
      sector: activeSector,
      employer: activeSector === 'industry' ? filterState.employer : 'all',
      relationships: relationshipDatabase,
    });
    filterState.location = nextLocation;
    locationSelect.value = nextLocation;
  }

  function optionElement(value: string, label: string): HTMLOptionElement {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  }

  function setOptions(
    select: HTMLSelectElement,
    entries: OptionEntry[],
    selectedValue: string,
  ): void {
    select.replaceChildren(...entries.map(({ value, label }) => optionElement(value, label)));
    select.value = selectedValue;
    if (select.selectedIndex < 0) select.selectedIndex = 0;
  }

  function setLocationOptions(
    countryEntries: OptionEntry[],
    continentEntries: OptionEntry[],
    selectedValue: string,
  ): void {
    const groups: [string, OptionEntry[]][] = [
      ['By country/region', countryEntries],
      ['By continent', continentEntries],
    ];
    const groupElements = groups
      .filter(([, entries]) => entries.length > 0)
      .map(([label, entries]) => {
        const group = document.createElement('optgroup');
        group.label = label;
        group.append(
          ...entries.map(({ value, label: optionLabel }) => optionElement(value, optionLabel)),
        );
        return group;
      });
    locationSelect.replaceChildren(...groupElements);
    locationSelect.value = selectedValue;
    if (locationSelect.selectedIndex < 0) {
      const worldOption = locationSelect.querySelector(
        'option[value="World"]',
      ) as HTMLOptionElement | null;
      if (worldOption) {
        locationSelect.value = 'World';
      } else {
        locationSelect.selectedIndex = 0;
      }
    }
  }

  // Mirror CSRankings' two location sections: countries/regions represented in the
  // roster first, followed by the broader continent choices. World is the default.
  const countryOptions = [...allCountryCounts.keys()].sort(
    (a, b) => (allCountryCounts.get(b) ?? 0) - (allCountryCounts.get(a) ?? 0) || a.localeCompare(b),
  );
  const continentOptions = LOCATIONS.filter(
    (loc) => loc !== 'US' && (loc === 'World' || (allContinentCounts.get(loc) ?? 0) > 0),
  ).sort((a, b) => {
    const countA = a === 'World' ? roster.length : (allContinentCounts.get(a) ?? 0);
    const countB = b === 'World' ? roster.length : (allContinentCounts.get(b) ?? 0);
    return countB - countA || a.localeCompare(b);
  });
  const locationOptions = [...countryOptions, ...continentOptions];
  const locationLabel = (loc: string): string =>
    LOCATION_LABELS[loc] || `${countryFlag(loc)} ${loc}`;

  function filtersHaveResults(location: string, field: string, track: string): boolean {
    const employer = activeSector === 'industry' ? filterState.employer : 'all';
    return roster.some(
      (person) =>
        (activeSector === 'all' || sectorOf(person) === activeSector) &&
        (employer === 'all' || person.university === employer) &&
        locationMatches(person, location) &&
        (field === 'all' || personFieldOf(person) === field) &&
        (track === 'all' || person.track === track),
    );
  }

  const sortedFields = [...FIELDS].sort(
    (a, b) => (fieldCounts.get(b) ?? 0) - (fieldCounts.get(a) ?? 0) || a.localeCompare(b),
  );
  const sortedTracks = activeTracks
    .filter((track) => (trackCounts.get(track) ?? 0) > 0)
    .sort((a, b) => (trackCounts.get(b) ?? 0) - (trackCounts.get(a) ?? 0) || a.localeCompare(b));

  function updateDropdownCounts(pass = 0, prefilteredQuery?: Roster) {
    const { scope, query } = effectiveSearch();
    const currentLoc = filterState.location || 'World';
    const currentField = filterState.field || 'all';
    const currentTrack = filterState.track || 'all';
    const currentEmployer = activeSector === 'industry' ? filterState.employer || 'all' : 'all';

    // Run the expensive text/relationship filter once per update, then derive every dropdown's
    // counts from lightweight predicate passes over that subset.
    const queryMatches =
      prefilteredQuery ??
      filterRoster(searchIndex, {
        query,
        searchScope: scope,
        relationships: relationshipDatabase,
      });
    const stateMatches = filterState.state
      ? filterRoster(queryMatches, { state: filterState.state })
      : queryMatches;

    // Each dropdown counts against every other active filter, so its options only list what the
    // selection can still reach; Sector and Employer follow the same rule.
    const sectorContext = stateMatches.filter(
      (person) =>
        locationMatches(person, currentLoc) &&
        (currentField === 'all' || personFieldOf(person) === currentField) &&
        (currentTrack === 'all' || person.track === currentTrack),
    );
    const sectorCounts = new Map<Sector, number>();
    for (const person of sectorContext) {
      const s = sectorOf(person);
      sectorCounts.set(s, (sectorCounts.get(s) ?? 0) + 1);
    }
    setOptions(
      sectorSelect,
      [
        { value: 'all', label: `All Sectors (${sectorContext.length})` },
        ...SECTORS.map((sector) => ({
          value: sector,
          label: `${SECTOR_LABELS[sector]} (${sectorCounts.get(sector) ?? 0})`,
        })),
      ],
      activeSector,
    );
    employerSelect.hidden = activeSector !== 'industry';
    let settledEmployer = 'all';
    if (activeSector === 'industry') {
      const employerContext = sectorContext.filter((person) => sectorOf(person) === 'industry');
      const employerCounts = new Map<string, number>();
      for (const person of employerContext) {
        employerCounts.set(person.university, (employerCounts.get(person.university) ?? 0) + 1);
      }
      const employerEntries: OptionEntry[] = [
        { value: 'all', label: `All Employers (${employerContext.length})` },
        ...[...employerCounts]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .map(([employer, count]) => ({ value: employer, label: `${employer} (${count})` })),
      ];
      setOptions(employerSelect, employerEntries, currentEmployer);
      settledEmployer = employerSelect.value || 'all';
    }

    const matchesSectorAndEmployer = (person: RosterEntry) =>
      (activeSector === 'all' || sectorOf(person) === activeSector) &&
      (settledEmployer === 'all' || person.university === settledEmployer);

    const locationContext = queryMatches.filter(
      (person) =>
        matchesSectorAndEmployer(person) &&
        (currentField === 'all' || personFieldOf(person) === currentField) &&
        (currentTrack === 'all' || person.track === currentTrack),
    );
    const locCountryCounts = new Map<string, number>();
    const locContinentCounts = new Map<string, number>();
    for (const person of locationContext) {
      const c = person.country || 'United States';
      const countryKey = isUnitedStates(c) ? 'US' : c;
      locCountryCounts.set(countryKey, (locCountryCounts.get(countryKey) ?? 0) + 1);
      const cont = continentOf(person.country);
      locContinentCounts.set(cont, (locContinentCounts.get(cont) ?? 0) + 1);
    }
    const countryEntries: OptionEntry[] = [];
    for (const country of countryOptions) {
      const count = locCountryCounts.get(country) ?? 0;
      if (count > 0) {
        countryEntries.push({ value: country, label: `${locationLabel(country)} (${count})` });
      }
    }
    const continentEntries: OptionEntry[] = [];
    for (const continent of continentOptions) {
      const count =
        continent === 'World' ? locationContext.length : (locContinentCounts.get(continent) ?? 0);
      if (continent === 'World' || count > 0) {
        continentEntries.push({
          value: continent,
          label: `${locationLabel(continent)} (${count})`,
        });
      }
    }
    setLocationOptions(countryEntries, continentEntries, currentLoc);
    const settledLoc = locationSelect.value || 'World';

    const fieldContext = stateMatches.filter(
      (person) =>
        matchesSectorAndEmployer(person) &&
        locationMatches(person, settledLoc) &&
        (currentTrack === 'all' || person.track === currentTrack),
    );
    const ctxFieldCounts = new Map<string, number>();
    for (const person of fieldContext) {
      const f = personFieldOf(person);
      ctxFieldCounts.set(f, (ctxFieldCounts.get(f) ?? 0) + 1);
    }
    const fieldEntries: OptionEntry[] = [
      { value: 'all', label: `All Fields (${fieldContext.length})` },
    ];
    for (const field of sortedFields) {
      const count = ctxFieldCounts.get(field) ?? 0;
      if (count > 0) {
        fieldEntries.push({ value: field, label: `${fieldDropdownLabel(field)} (${count})` });
      }
    }
    setOptions(fieldSelect, fieldEntries, currentField);
    const settledField = fieldSelect.value || 'all';

    const trackContext = stateMatches.filter(
      (person) =>
        matchesSectorAndEmployer(person) &&
        locationMatches(person, settledLoc) &&
        (settledField === 'all' || personFieldOf(person) === settledField),
    );
    const ctxTrackCounts = new Map<string, number>();
    for (const person of trackContext) {
      if (person.track) {
        ctxTrackCounts.set(person.track, (ctxTrackCounts.get(person.track) ?? 0) + 1);
      }
    }
    const trackEntries: OptionEntry[] = [
      { value: 'all', label: `All Tracks (${trackContext.length})` },
    ];
    for (const track of sortedTracks) {
      const count = ctxTrackCounts.get(track) ?? 0;
      if (count > 0) {
        trackEntries.push({ value: track, label: `${track} (${count})` });
      }
    }
    setOptions(trackSelect, trackEntries, currentTrack);
    const settledTrack = trackSelect.value || 'all';

    filterState.employer = settledEmployer;
    filterState.location = settledLoc;
    filterState.field = settledField;
    filterState.track = settledTrack;

    // If a later dropdown fell back to its default (e.g. Track: Tenure-line after switching to
    // Sector: Industry), recompute once so earlier dropdowns aren't left empty against stale state.
    if (
      pass === 0 &&
      (settledEmployer !== currentEmployer ||
        settledLoc !== currentLoc ||
        settledField !== currentField ||
        settledTrack !== currentTrack)
    ) {
      updateDropdownCounts(1, queryMatches);
      return;
    }

    // A closed dropdown shows only its choice; the counts are for comparing options in the open list.
    for (const select of [sectorSelect, employerSelect, locationSelect, fieldSelect, trackSelect]) {
      const selected = select.selectedOptions[0];
      if (selected) selected.textContent = selected.textContent?.replace(/ \([\d,]+\)$/, '') ?? '';
    }
  }

  function initializeDropdowns() {
    updateDropdownCounts();
  }

  const sectorRoster = () => (activeSector === 'all' ? roster : roster.filter(sectorMatches));
  const sectorMatches = (person: RosterEntry) =>
    activeSector === 'all' || sectorOf(person) === activeSector;

  function updateDropdownHighlights() {
    sectorSelect.classList.toggle('is-active', activeSector !== 'all');
    employerSelect.classList.toggle('is-active', employerSelect.value !== 'all');
    locationSelect.classList.toggle('is-active', locationSelect.value !== 'World');
    fieldSelect.classList.toggle('is-active', fieldSelect.value !== 'all');
    trackSelect.classList.toggle('is-active', trackSelect.value !== 'all');
    sortSelect.classList.toggle('is-active', sortSelect.value !== 'random');
  }

  function setFilterValues({
    location,
    field = 'all',
    track = 'all',
    employer,
  }: {
    location: string;
    field?: string;
    track?: string;
    employer?: string;
  }) {
    if (['United States', 'USA'].includes(location)) location = 'US';
    if (employer !== undefined) filterState.employer = employer;
    const safeLocation =
      locationOptions.includes(location) &&
      roster.some((person) => locationMatches(person, location))
        ? location
        : 'World';
    const safeFilters = filtersHaveResults(safeLocation, field, track)
      ? { location: safeLocation, field, track }
      : { location: safeLocation, field: 'all', track: 'all' };
    filterState.location = safeFilters.location;
    filterState.field = safeFilters.field;
    filterState.track = safeFilters.track;
    locationSelect.value = safeFilters.location;
    fieldSelect.value = safeFilters.field;
    trackSelect.value = safeFilters.track;
    updateDropdownHighlights();
  }

  // Restores the directory from a URL, both on load and when Back/Forward returns to an entry.
  function applyUrlState(params: URLSearchParams) {
    // Institution type used to be a dropdown; old links with ?institutionType= become the keyword search.
    const requestedInstitutionType = params.get('institutionType') ?? '';
    if (params.has('q')) {
      setSearchValue(params.get('q') ?? '');
    } else if (INSTITUTION_TYPES.some((type) => type === requestedInstitutionType)) {
      setSearchValue(`${KEYWORD_LABELS.type}: ${requestedInstitutionType}`);
    } else {
      clearSearch();
    }
    activeSector = parseSector(params.get('sector'));
    sectorSelect.value = activeSector;
    refreshKeywordLabels();
    const requestedEmployer = params.get('employer') ?? 'all';
    const rawRequestedLocation = params.get('loc') ?? params.get('location');
    const requestedLocation =
      rawRequestedLocation && ['United States', 'USA'].includes(rawRequestedLocation)
        ? 'US'
        : rawRequestedLocation;
    filterState.state = params.get('state') ?? '';
    const requestedField = params.get('field') ?? '';
    // 'Academic staff' was renamed 'Admin and Staff'; keep old shared links working.
    const requestedTrack = (params.get('track') ?? '').replace(
      /^Academic staff$/,
      'Admin and Staff',
    );
    const requestedSort = params.get('sort') ?? '';
    let initialLocation = 'World';
    if (
      requestedLocation &&
      locationOptions.includes(requestedLocation) &&
      roster.some((p) => sectorMatches(p) && locationMatches(p, requestedLocation))
    ) {
      initialLocation = requestedLocation;
    }
    let initialField = 'all';
    if (
      FIELDS.includes(requestedField) &&
      roster.some((p) => sectorMatches(p) && personFieldOf(p) === requestedField)
    ) {
      initialField = requestedField;
    }
    filterState.health = params.get('view') === 'health';
    filterState.insights =
      !filterState.health &&
      (params.get('view') === 'insights' || requestedField === 'interesting');
    let initialTrack = 'all';
    if (
      TRACKS.some((track) => track === requestedTrack) &&
      roster.some((p) => p.track === requestedTrack && sectorMatches(p))
    ) {
      initialTrack = requestedTrack;
    }
    // Employer only applies within Industry; an unknown employer falls back to all.
    const initialEmployer =
      activeSector === 'industry' &&
      roster.some((p) => sectorOf(p) === 'industry' && p.university === requestedEmployer)
        ? requestedEmployer
        : 'all';
    employerSelect.value = initialEmployer;
    setFilterValues({
      location: initialLocation,
      field: initialField,
      track: initialTrack,
      employer: initialEmployer,
    });
    applySearchPlaceholder();
    sortSelect.value = ['random', 'last-name', 'first-name', 'vp-newest', 'recent'].includes(
      requestedSort,
    )
      ? requestedSort
      : 'random';
  }

  // Employer options must exist before the URL state can select one.
  setOptions(
    employerSelect,
    [
      { value: 'all', label: 'All Employers' },
      ...[...new Set(roster.filter((p) => sectorOf(p) === 'industry').map((p) => p.university))]
        .sort()
        .map((employer) => ({ value: employer, label: employer })),
    ],
    'all',
  );
  initializeDropdowns();
  applyUrlState(new URLSearchParams(window.location.search));

  const DIRECTORY_TITLE = document.title;
  const SITE_TITLE = 'VietProfs';
  const viewOf = (search: string) => new URLSearchParams(search).get('view') ?? '';
  // The first sync only normalizes the landing URL (e.g. legacy ?field=interesting); it never adds an entry.
  let historyReady = false;

  function syncUrl() {
    const next = new URLSearchParams();
    const searchQuery = searchQueryValue();
    if (searchQuery) next.set('q', searchQuery);
    if (activeSector !== 'all') next.set('sector', activeSector);
    if (activeSector === 'industry' && employerSelect.value !== 'all')
      next.set('employer', employerSelect.value);
    if (filterState.state) next.set('state', filterState.state);
    if (locationSelect.value !== 'World') next.set('loc', locationSelect.value);
    if (fieldSelect.value !== 'all') next.set('field', fieldSelect.value);
    if (trackSelect.value !== 'all') next.set('track', trackSelect.value);
    if (sortSelect.value !== 'random') next.set('sort', sortSelect.value);
    if (filterState.health) next.set('view', 'health');
    else if (filterState.insights) next.set('view', 'insights');
    const query = next.toString();
    const url = `${window.location.pathname}${query ? `?${query}` : ''}`;
    // Switching between the roster, Insights, and Health is a navigation the Back button should
    // undo; filter and search edits within a view only rewrite the current entry.
    if (historyReady && viewOf(window.location.search) !== viewOf(query)) {
      window.history.pushState(null, '', url);
    } else {
      window.history.replaceState(null, '', url);
    }
    historyReady = true;
    // Set after the history call so each entry (and bookmark) carries its own view's title.
    document.title = filterState.health
      ? `Data Health & Completeness — ${SITE_TITLE}`
      : filterState.insights
        ? `Diaspora Insights & Pathways — ${SITE_TITLE}`
        : DIRECTORY_TITLE;
  }

  window.addEventListener('popstate', () => {
    applyUrlState(new URLSearchParams(window.location.search));
    update();
  });

  function renderBrowserShelf() {
    const recent = loadRecentProfiles()
      .map((id) => roster.find((person) => person.id === id))
      .filter((person): person is RosterEntry => Boolean(person));
    browserShelf.replaceChildren();
    if (!recent.length) {
      browserShelf.hidden = true;
      return;
    }
    browserShelf.hidden = false;
    const group = document.createElement('div');
    group.className = 'browser-shelf-group';
    const heading = document.createElement('span');
    heading.textContent = 'Recent';
    const clearButton = document.createElement('button');
    clearButton.type = 'button';
    clearButton.className = 'browser-shelf-clear';
    clearButton.dataset.clearSaved = 'recent';
    clearButton.textContent = '×';
    clearButton.setAttribute('aria-label', 'Clear recent profiles');
    clearButton.title = 'Clear recent profiles';
    group.append(heading, document.createTextNode(' '), clearButton);
    recent.forEach((person) => {
      const link = document.createElement('a');
      link.className = 'browser-shelf-chip';
      link.href = `${import.meta.env.BASE_URL}${personPath(person.id)}`;
      link.textContent = displayName(person.name);
      group.append(link);
    });
    browserShelf.append(group);
  }

  // The organization keyword follows the sector: refresh the help list and any active chip.
  function refreshKeywordLabels() {
    const helpList = document.querySelector('#search-help-panel ul');
    if (helpList) helpList.innerHTML = renderKeywordHelpItems();
    if (search.activeScope() === 'university') {
      setSearchValue(`${KEYWORD_LABELS.university}: ${searchInput.value}`);
    }
  }

  let insightsMod: typeof import('./insights.ts') | null = null;
  let statsHistoryCache: StatsHistoryPoint[] | null = null;
  let specialViewSeq = 0;

  function renderSpecialView(kind: 'health' | 'insights') {
    cancelRosterBatching();
    const seq = ++specialViewSeq;
    const countEl = document.getElementById('result-count');
    const rosterEl = document.getElementById('roster');
    const draw = (mod: typeof import('./insights.ts'), history: StatsHistoryPoint[]) => {
      if (seq !== specialViewSeq) return;
      const scoped = sectorRoster();
      if (kind === 'health') {
        if (countEl) {
          countEl.textContent = 'Dataset health, metadata completeness, and verification metrics:';
        }
        if (rosterEl) {
          rosterEl.innerHTML = mod.renderHealthPanel(
            scoped,
            import.meta.env.BASE_URL,
            true,
            history,
          );
        }
      } else {
        const selected = locationSelect.value === 'US' ? 'United States' : locationSelect.value;
        if (countEl) {
          countEl.textContent =
            selected === 'World'
              ? 'Roster statistics and observations:'
              : `Roster statistics for ${locationLabel(locationSelect.value)} and global overview:`;
        }
        if (rosterEl) {
          rosterEl.innerHTML = mod.renderFunFacts(scoped, {
            selectedLocation: selected,
            academic: isAcademia(),
          });
        }
      }
    };
    if (insightsMod && (kind !== 'health' || statsHistoryCache !== null)) {
      draw(insightsMod, statsHistoryCache ?? []);
    } else {
      if (rosterEl) rosterEl.innerHTML = '';
      void Promise.all([
        insightsMod ? Promise.resolve(insightsMod) : import('./insights.ts'),
        kind === 'health' && statsHistoryCache === null
          ? loadStatsHistory()
          : Promise.resolve(statsHistoryCache ?? []),
      ])
        .then(([mod, history]) => {
          insightsMod = mod;
          if (kind === 'health') statsHistoryCache = history;
          draw(mod, history);
        })
        .catch(() => {
          if (seq === specialViewSeq && rosterEl) {
            rosterEl.innerHTML =
              '<p class="empty-state">Unable to load this view right now. Please refresh and try again.</p>';
          }
        });
    }
  }

  function update({ fromSearch = false } = {}) {
    applySearchPlaceholder();
    if (fromSearch) {
      filterState.state = '';
      filterState.insights = false;
      filterState.health = false;
      autoSelectLocationForQuery();
    }
    updateDropdownCounts();
    updateDropdownHighlights();
    renderStateFilterChip();
    if (filterState.health) {
      renderSpecialView('health');
      syncUrl();
      renderBrowserShelf();
      return;
    }
    if (filterState.insights) {
      renderSpecialView('insights');
      syncUrl();
      renderBrowserShelf();
      return;
    }
    specialViewSeq++;
    const { scope, query } = effectiveSearch();
    const filtered = filterRoster(searchIndex, {
      query,
      searchScope: scope,
      state: filterState.state,
      location: locationSelect.value,
      field: fieldSelect.value,
      track: trackSelect.value,
      sector: activeSector,
      employer: employerSelect.value,
      relationships: relationshipDatabase,
    });
    renderRoster(sortRoster(filtered, sortSelect.value), {
      field: fieldSelect.value,
      location: locationSelect.value,
      hasIntersectionHub:
        isAcademia() &&
        fieldSelect.value !== 'all' &&
        locationSelect.value !== 'World' &&
        hasEnoughPeopleForRosterHub(
          roster.filter(
            (person) =>
              personFieldOf(person) === fieldSelect.value &&
              locationMatches(person, locationSelect.value),
          ).length,
        ),
      hasLocationHub:
        isAcademia() &&
        locationSelect.value !== 'World' &&
        availableRegionHubs.has(
          locationSelect.value === 'US' ? 'United States' : locationSelect.value,
        ),
      availableRegionHubs,
    });
    syncUrl();
    renderBrowserShelf();
  }

  // Insights and Health are views of this page, so switch in place instead of reloading 2,000 entries.
  document.querySelector<HTMLElement>('.site-nav')?.addEventListener('click', (e) => {
    const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-view]');
    // Modified or middle clicks keep the browser's open-in-new-tab/window behavior.
    if (!link || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    clearSearch();
    filterState.health = link.dataset.view === 'health';
    filterState.insights = link.dataset.view === 'insights';
    update();
    window.scrollTo({ top: 0 });
  });

  browserShelf.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-clear-saved]');
    if (!button) return;
    try {
      if (button.dataset.clearSaved === 'recent') clearRecentProfiles();
    } catch {
      showToast('Recent profiles could not be cleared. Allow browser storage and try again.');
    }
    renderBrowserShelf();
  });

  function resetDirectory() {
    clearSearch();
    filterState.state = '';
    filterState.insights = false;
    filterState.health = false;
    activeSector = 'all';
    sectorSelect.value = 'all';
    employerSelect.value = 'all';
    refreshKeywordLabels();
    setFilterValues({ location: 'World', employer: 'all' });
    sortSelect.value = 'random';
    update();
  }

  setupSearchHelp({
    btn: document.getElementById('search-help-btn') as HTMLButtonElement,
    panel: document.getElementById('search-help-panel') as HTMLElement,
    onBeforeToggle: () => search.close(),
  });

  searchStateChip.addEventListener('click', () => {
    filterState.state = '';
    renderStateFilterChip();
    update();
  });

  sectorSelect.addEventListener('change', () => {
    activeSector = parseSector(sectorSelect.value);
    // Track, field, and location options re-filter to the new sector in update(); an option the
    // sector can't reach falls back to "All".
    if (activeSector !== 'industry') {
      filterState.employer = 'all';
      employerSelect.value = 'all';
    }
    filterState.state = '';
    filterState.insights = false;
    filterState.health = false;
    refreshKeywordLabels();
    update();
  });
  employerSelect.addEventListener('change', () => {
    filterState.employer = employerSelect.value || 'all';
    filterState.insights = false;
    filterState.health = false;
    update();
  });
  locationSelect.addEventListener('change', () => {
    filterState.location = locationSelect.value || 'World';
    filterState.state = '';
    filterState.insights = false;
    filterState.health = false;
    update();
  });
  fieldSelect.addEventListener('change', () => {
    filterState.field = fieldSelect.value || 'all';
    filterState.insights = false;
    filterState.health = false;
    update();
  });
  trackSelect.addEventListener('change', () => {
    filterState.track = trackSelect.value || 'all';
    filterState.insights = false;
    filterState.health = false;
    update({ fromSearch: false });
  });
  sortSelect.addEventListener('change', () => update({ fromSearch: false }));

  document.getElementById('home-link').addEventListener('click', (e) => {
    e.preventDefault(); // already on this page — reset in place instead of reloading
    resetDirectory();
  });

  // Delegated on the roster container itself (attached once) rather than per-entry/per-tile,
  // since renderRoster()/renderFunFacts() both replace its innerHTML wholesale on every update().
  document.getElementById('roster').addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const favorite = target.closest<HTMLButtonElement>('.favorite-toggle');
    if (favorite?.dataset.id) {
      try {
        applyFavoriteToggle(favorite, toggleFavorite(favorite.dataset.id));
      } catch {
        showToast('Favorites could not be saved. Allow browser storage and try again.');
      }
      return;
    }
    const stateBtn = target.closest<HTMLButtonElement>('[data-state]');
    if (stateBtn?.dataset.state) {
      clearSearch();
      filterState.state = stateBtn.dataset.state;
      filterState.insights = false;
      filterState.health = false;
      setFilterValues({ location: 'US' });
      update();
      return;
    }
    const countryBtn = target.closest<HTMLButtonElement>('[data-country]');
    if (countryBtn?.dataset.country) {
      const loc = ['United States', 'USA'].includes(countryBtn.dataset.country)
        ? 'US'
        : countryBtn.dataset.country;
      clearSearch();
      filterState.state = '';
      filterState.insights = false;
      filterState.health = false;
      setFilterValues({ location: locationOptions.includes(loc) ? loc : 'World' });
      update();
      return;
    }
    const filterBtn = target.closest<HTMLButtonElement>('[data-field], [data-track]');
    if (filterBtn) {
      clearSearch();
      filterState.state = '';
      filterState.insights = false;
      filterState.health = false;
      const inWorldScope = Boolean(filterBtn.closest('[data-insights-scope="World"]'));
      const baseLocation = inWorldScope ? 'World' : filterState.location;
      if (filterBtn.dataset.field) {
        setFilterValues({ location: baseLocation, field: filterBtn.dataset.field });
      } else if (filterBtn.dataset.track) {
        setFilterValues({ location: baseLocation, track: filterBtn.dataset.track });
      }
      update();
      return;
    }
    const rankedItem = target.closest<HTMLButtonElement>('[data-search]');
    if (rankedItem?.dataset.search) {
      const rankedScope = rankedItem.dataset.scope;
      setSearchValue(
        rankedScope && KEYWORD_LABELS[rankedScope]
          ? `${KEYWORD_LABELS[rankedScope]}: ${rankedItem.dataset.search}`
          : rankedItem.dataset.search,
      );
      filterState.insights = false;
      filterState.health = false;
      filterState.field = 'all';
      filterState.track = 'all';
      fieldSelect.value = 'all';
      trackSelect.value = 'all';
      if (rankedItem.closest('[data-insights-scope="World"]')) {
        filterState.location = 'World';
        filterState.state = '';
        update({ fromSearch: false });
      } else {
        update({ fromSearch: true });
      }
    }
  });

  setupBackToTop(document.getElementById('back-to-top'));

  const populatedFields = FIELDS.filter((field) => filtersHaveResults('World', field, 'all'));
  const populatedLocations = locationOptions.filter(
    (location) => !['US', 'World'].includes(location) && filtersHaveResults(location, 'all', 'all'),
  );
  type Example = { type: 'field' | 'track' | 'loc'; value: string; label: string };

  // A few plain filter suggestions; facts and stats live in Insights, Health, and Stats.
  const examples: Example[] = shuffle([
    ...pickRandomUnique(populatedFields, 1).map((value) => ({
      type: 'field' as const,
      value,
      label: abbreviateInsightText(fieldDropdownLabel(value)),
    })),
    ...pickRandomUnique(
      TRACKS.filter((track) => roster.some((person) => person.track === track)),
      1,
    ).map((value) => ({ type: 'track' as const, value, label: value })),
    ...pickRandomUnique(populatedLocations, 2).map((value) => ({
      type: 'loc' as const,
      value,
      label: value,
    })),
  ]);
  const examplesEl = document.getElementById('examples');
  examplesEl.replaceChildren();
  const label = document.createElement('span');
  label.className = 'examples-label';
  label.textContent = 'Try:';
  examplesEl.append(label);
  for (const ex of examples) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'example-chip';
    button.textContent = ex.label;
    if (ex.type === 'field') button.dataset.field = ex.value;
    if (ex.type === 'track') button.dataset.track = ex.value;
    if (ex.type === 'loc') button.dataset.loc = ex.value;
    examplesEl.append(button);
  }
  examplesEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.example-chip');
    if (!btn) return;
    filterState.state = '';
    if (btn.dataset.field) {
      clearSearch();
      filterState.insights = false;
      filterState.health = false;
      setFilterValues({ location: 'World', field: btn.dataset.field });
      update();
      return;
    }
    if (btn.dataset.track) {
      clearSearch();
      filterState.insights = false;
      filterState.health = false;
      setFilterValues({ location: 'World', track: btn.dataset.track });
      update();
      return;
    }
    if (btn.dataset.loc) {
      clearSearch();
      filterState.insights = false;
      filterState.health = false;
      setFilterValues({ location: btn.dataset.loc });
      update();
    }
  });

  // No autofocus on load: a focused search box swallows the browser's own keys (Firefox's '/'
  // and "'" quick find, Space/arrow scrolling), unless explicitly requested via ?focus=search.
  const shouldFocusSearch = new URLSearchParams(window.location.search).get('focus') === 'search';
  update();
  if (shouldFocusSearch) focusQuietly(searchInput);

  void relationshipsPromise.then((db) => {
    relationshipDatabase = db;
    if (!filterState.health && !filterState.insights) {
      const { scope, query } = effectiveSearch();
      if (scope === 'connection' || (scope === 'all' && query)) {
        update();
      }
    }
  });

  console.info(`%cVietProfs ${__BUILD_COMMIT__}`, 'color:#2e9e64;font-weight:bold;font-size:16px');
}

init();
