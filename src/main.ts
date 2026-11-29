import './style.css';
import './directory.css';
import { KEYWORD_ALIASES } from './keywords.ts';
import { loadStatsHistory } from './stats-history.ts';
import {
  FIELDS,
  INSTITUTION_TYPES,
  LOCATION_LABELS,
  LOCATIONS,
  TRACKS,
  buildSearchIndex,
  canonicalRank,
  continentOf,
  countryFlag,
  displayName,
  fieldOf,
  fieldPath,
  fieldRegionPath,
  filterRoster,
  hasEnoughPeopleForRosterHub,
  institutionTypeOf,
  loadRelationships,
  loadRoster,
  locationMatches,
  personPath,
  regionPath,
  SECTORS,
  SECTOR_LABELS,
  sectorOf,
  type Sector,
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
import { abbreviateInsightText, escapeHtml, formatRosterDate, showToast } from './utils.ts';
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
  buildDiasporaSnapshotMarkdown,
  renderDiasporaSnapshot,
  renderFunFacts,
  renderGrowthChart,
  renderHealthPanel,
  type GrowthMetricKey,
} from './insights.ts';
import { renderPathwayResults, type PathwayStage } from './pathways.ts';
import type { Lang } from './i18n-vi.ts';
import {
  createCommandHandler,
  createSearchController,
  focusQuietly,
  hideCommandOutput as hideCommandOutputEl,
  parseKeywordQuery as parseKeywordQueryShared,
  setupSearchHelp,
} from './search-kit.ts';
import { setupBackToTop } from './back-to-top.ts';

const app = document.getElementById('app');

function shuffle<T>(values: readonly T[]): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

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
  trained: 'Hanoi University of Science and Technology',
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
  app.innerHTML = `
    <header>
      <div class="title-row">
        <h1><a class="home-link brand-link" href="${import.meta.env.BASE_URL}" id="home-link" title="A Public Directory of the Vietnamese Academic and Research Diaspora Worldwide"><img class="brand-logo" src="${import.meta.env.BASE_URL}vietprofs-bamboo-v.svg" alt="" width="56" height="56"><span>Vietnamese Research Diaspora</span></a></h1>
        <div class="header-icons">
          <a class="icon-link lang-link" href="${import.meta.env.BASE_URL}vi/" hreflang="vi" lang="vi" aria-label="Tiếng Việt" title="Xem VietProfs bằng tiếng Việt">VI</a>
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
          <p><strong>COMMANDS</strong></p>
          <p><code>help</code> · <code>query plan</code> · <code>clear</code></p>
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
    <output class="command-output" id="command-output" aria-live="polite" hidden></output>
    <div class="examples" id="examples"></div>
    <div class="result-row">
      <p class="result-count" id="result-count" aria-live="polite"></p>
      <nav class="site-nav" aria-label="Site">
          ${siteNavLink('index.html?view=insights', 'Diaspora Insights & Pathways', ICONS.insights, ' data-view="insights"')}
          ${siteNavLink('connections.html', 'Research Connections', ICONS.connections)}
          ${siteNavLink('index.html?view=health', 'Data Health & Completeness', ICONS.health, ' data-view="health"')}
          ${siteNavLink(`${import.meta.env.BASE_URL}vietprofs.pdf`, 'Read the paper (PDF)', PAPER_ICON, EXTERNAL)}
          ${renderShareMenu({ title: 'VietProfs: Vietnamese scholars and scientists worldwide' })}
        </nav>
    </div>
    <div class="roster" id="roster"></div>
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

function sortRoster(roster: Roster, order: string): Roster {
  const favorites = new Set(loadFavorites());
  const byName = (part: 'first' | 'last') => (a: RosterEntry, b: RosterEntry) =>
    namePart(a, part).localeCompare(namePart(b, part), 'en', { sensitivity: 'base' }) ||
    displayName(a.name).localeCompare(displayName(b.name), 'en', { sensitivity: 'base' });
  const bySelectedOrder =
    order === 'last-name'
      ? byName('last')
      : order === 'first-name'
        ? byName('first')
        : order === 'vp-newest'
          ? (a: RosterEntry, b: RosterEntry) =>
              (Number.parseInt(b.id.replace(/\D/g, ''), 10) || 0) -
              (Number.parseInt(a.id.replace(/\D/g, ''), 10) || 0)
          : order === 'recent'
            ? (a: RosterEntry, b: RosterEntry) =>
                (Date.parse(b.lastUpdatedAt ?? '') || 0) -
                  (Date.parse(a.lastUpdatedAt ?? '') || 0) || byName('last')(a, b)
            : () => 0;

  return [...roster].sort(
    (a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id)) || bySelectedOrder(a, b),
  );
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
      ? ` in <a class="result-count-link" href="${fieldTarget}" title="Open ${escapeHtml(field as string)}${hasIntersectionHub && isLocationFiltered ? ` in ${escapeHtml(locationTargetName)}` : ''} hub">${escapeHtml(field as string)} ↗</a>`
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
      ? `<a class="result-count-link" href="${locationTarget}" title="Open ${escapeHtml(rawLocationName)} region hub">${escapeHtml(rawLocationName)} ↗</a>`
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
  rosterEl.innerHTML = roster
    .map((person) => {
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
    })
    .join('');
}

async function init() {
  renderShell();

  let roster: Roster;
  const relationshipsPromise = loadRelationships();
  const statsHistoryPromise = loadStatsHistory();
  try {
    // Keep one randomized order for the session so the default directory view is less
    // predictable, without reshuffling every time a filter or search is changed.
    const rawRoster = await loadRoster();
    roster = shuffle(rawRoster);
  } catch {
    document.getElementById('roster').innerHTML =
      '<p class="empty-state">Could not load the roster. Please refresh the page or try again later.</p>';
    return;
  }
  const [relationshipDatabase, statsHistory] = await Promise.all([
    relationshipsPromise,
    statsHistoryPromise,
  ]);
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
  const regionHubCandidates = [
    ...new Set([
      ...LOCATIONS.filter((location) => location !== 'World').map((location) =>
        location === 'US' ? 'United States' : location,
      ),
      ...uniqueCountries(roster),
    ]),
  ];
  const availableRegionHubs = new Set(
    regionHubCandidates.filter((region) =>
      hasEnoughPeopleForRosterHub(filterRoster(roster, { location: region }).length),
    ),
  );

  const activeTracks = [
    ...new Set([
      ...TRACKS,
      ...roster.map((person) => person.track).filter((t): t is string => Boolean(t)),
    ]),
  ];

  // Matches everything filterRoster actually searches over (name, university, city, state, country,
  // department, rank, research areas, degree institutions, and honors) so a suggestion always yields at least one result.
  const suggestionValues = [
    ...new Set([
      ...roster.flatMap((p) => {
        const name = displayName(p.name);
        const withoutInitials = name
          .replace(/\b[A-Z]\.\s*/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        return [name, withoutInitials];
      }),
      ...roster.map((p) => p.university),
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
  const suggestionSources = new Map<string, string[]>([
    ['name', nameSuggestionValues],
    [
      'rank',
      [
        ...new Set(
          [...uniqueRanks(roster), ...roster.map((p) => canonicalRank(p) ?? '')].filter(Boolean),
        ),
      ].sort(),
    ],
    [
      'field',
      FIELDS.filter((field) =>
        roster.some((p) => fieldOf(p.department, p.university, p.researchAreas) === field),
      ),
    ],
    ['track', activeTracks.filter((track) => roster.some((p) => p.track === track))],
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
    [
      'trained',
      [
        ...new Set([
          ...uniqueUndergradInstitutions(roster),
          ...uniquePhdInstitutions(roster),
          ...roster.map((p) => p.msInstitution).filter((v): v is string => Boolean(v)),
          ...roster.map((p) => p.postdocInstitution).filter((v): v is string => Boolean(v)),
        ]),
      ].sort(),
    ],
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
  const commandOutput = document.getElementById('command-output') as HTMLOutputElement;
  let currentGrowthMetric: GrowthMetricKey = 'count';
  let queryPlan = '';
  const COMMAND_WORDS = new Set(['help', 'query plan', 'clear']);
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
    onChange: () => {
      if (
        !search.activeScope() &&
        COMMAND_WORDS.has(searchInput.value.trim().toLowerCase().replace(/^:/, ''))
      ) {
        return;
      }
      update({ fromSearch: true });
    },
    onClear: () => hideCommandOutput(),
    onCommand: (raw) => runCommand(raw),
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

  function hideCommandOutput() {
    hideCommandOutputEl(commandOutput);
  }

  function renderQueryPlan(matches: number, mode = 'roster') {
    const { scope, query } = effectiveSearch();
    queryPlan = [
      `mode=${mode}`,
      `scope=${scope}`,
      `query=${query.trim() ? JSON.stringify(query.trim()) : '*'}`,
      `location=${JSON.stringify(locationSelect.value)}`,
      `field=${JSON.stringify(fieldSelect.value)}`,
      `sector=${JSON.stringify(activeSector)}`,
      `track=${JSON.stringify(trackSelect.value)}`,
      filterState.state ? `state=${JSON.stringify(filterState.state)}` : '',
      `sort=${sortSelect.value}`,
      `matches=${matches}`,
    ]
      .filter(Boolean)
      .join('  ');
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
  const countryLocations = uniqueCountries(roster);
  const countryOptions = [
    'US',
    ...countryLocations.filter((country) => !['United States', 'US', 'USA'].includes(country)),
  ].filter((country) => roster.some((person) => locationMatches(person, country)));
  const countryCounts = new Map(
    countryOptions.map((country) => [
      country,
      roster.filter((person) => locationMatches(person, country)).length,
    ]),
  );
  countryOptions.sort(
    (a, b) => (countryCounts.get(b) ?? 0) - (countryCounts.get(a) ?? 0) || a.localeCompare(b),
  );
  const continentOptions = LOCATIONS.filter(
    (loc) =>
      loc !== 'US' && (loc === 'World' || roster.some((person) => locationMatches(person, loc))),
  );
  const continentCounts = new Map(
    continentOptions.map((continent) => [
      continent,
      continent === 'World'
        ? roster.length
        : roster.filter((person) => locationMatches(person, continent)).length,
    ]),
  );
  continentOptions.sort(
    (a, b) => (continentCounts.get(b) ?? 0) - (continentCounts.get(a) ?? 0) || a.localeCompare(b),
  );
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

  const fieldCounts = new Map<string, number>();
  const trackCounts = new Map<string, number>();
  for (const person of roster) {
    const f = personFieldOf(person);
    fieldCounts.set(f, (fieldCounts.get(f) ?? 0) + 1);
    if (person.track) trackCounts.set(person.track, (trackCounts.get(person.track) ?? 0) + 1);
  }
  const sortedFields = [...FIELDS].sort(
    (a, b) => (fieldCounts.get(b) ?? 0) - (fieldCounts.get(a) ?? 0) || a.localeCompare(b),
  );
  const sortedTracks = activeTracks
    .filter((track) => (trackCounts.get(track) ?? 0) > 0)
    .sort((a, b) => (trackCounts.get(b) ?? 0) - (trackCounts.get(a) ?? 0) || a.localeCompare(b));

  function updateDropdownCounts(pass = 0) {
    const { scope, query } = effectiveSearch();
    const currentLoc = filterState.location || 'World';
    const currentField = filterState.field || 'all';
    const currentTrack = filterState.track || 'all';
    const currentEmployer = activeSector === 'industry' ? filterState.employer || 'all' : 'all';

    // Each dropdown counts against every other active filter, so its options only list what the
    // selection can still reach; Sector and Employer follow the same rule.
    const sectorContext = filterRoster(searchIndex, {
      query,
      searchScope: scope,
      state: filterState.state,
      location: currentLoc,
      field: currentField,
      track: currentTrack,
      relationships: relationshipDatabase,
    });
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
    const employerContext = filterRoster(searchIndex, {
      query,
      searchScope: scope,
      state: filterState.state,
      location: currentLoc,
      field: currentField,
      track: currentTrack,
      sector: 'industry',
      relationships: relationshipDatabase,
    });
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
    employerSelect.hidden = activeSector !== 'industry';
    setOptions(employerSelect, employerEntries, currentEmployer);
    const settledEmployer = activeSector === 'industry' ? employerSelect.value || 'all' : 'all';

    const locationContext = filterRoster(searchIndex, {
      query,
      searchScope: scope,
      state: undefined,
      location: 'World',
      field: currentField,
      track: currentTrack,
      sector: activeSector,
      employer: settledEmployer,
      relationships: relationshipDatabase,
    });
    const locCountryCounts = new Map<string, number>();
    const locContinentCounts = new Map<string, number>();
    for (const person of locationContext) {
      const c = person.country || 'United States';
      const countryKey = ['United States', 'US', 'USA'].includes(c) ? 'US' : c;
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

    const fieldContext = filterRoster(searchIndex, {
      query,
      searchScope: scope,
      state: filterState.state,
      location: settledLoc,
      field: 'all',
      track: currentTrack,
      sector: activeSector,
      employer: settledEmployer,
      relationships: relationshipDatabase,
    });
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

    const trackContext = filterRoster(searchIndex, {
      query,
      searchScope: scope,
      state: filterState.state,
      location: settledLoc,
      field: settledField,
      track: 'all',
      sector: activeSector,
      employer: settledEmployer,
      relationships: relationshipDatabase,
    });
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
      updateDropdownCounts(1);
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

  let snapshotLang: Lang = 'en';
  let pathwayInstitution: string | undefined;
  let pathwayStage: PathwayStage | undefined;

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
    const countEl = document.getElementById('result-count');
    const rosterEl = document.getElementById('roster');
    if (filterState.health) {
      if (countEl) {
        countEl.textContent = 'Dataset health, metadata completeness, and verification metrics:';
      }
      if (rosterEl) {
        rosterEl.innerHTML = renderHealthPanel(
          sectorRoster(),
          import.meta.env.BASE_URL,
          true,
          statsHistory,
          currentGrowthMetric,
        );
      }
      renderQueryPlan(sectorRoster().length, 'health');
      syncUrl();
      renderBrowserShelf();
      return;
    }
    const scopedRoster = sectorRoster();
    const locRoster = scopedRoster.filter((p) => locationMatches(p, locationSelect.value));
    if (filterState.insights) {
      renderFunFacts(
        locRoster,
        locationLabel(locationSelect.value),
        locationSelect.value,
        scopedRoster,
        activeSector,
        {
          snapshotLang,
          pathwayInstitution,
          pathwayStage,
          baseUrl: import.meta.env.BASE_URL,
        },
      );
      renderQueryPlan(locRoster.length, 'insights');
      syncUrl();
      renderBrowserShelf();
      return;
    }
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
          filterRoster(roster, { field: fieldSelect.value, location: locationSelect.value }).length,
        ),
      hasLocationHub:
        isAcademia() &&
        locationSelect.value !== 'World' &&
        availableRegionHubs.has(
          locationSelect.value === 'US' ? 'United States' : locationSelect.value,
        ),
      availableRegionHubs,
    });
    renderQueryPlan(filtered.length);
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
    hideCommandOutput();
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

  const searchHelp = setupSearchHelp({
    btn: document.getElementById('search-help-btn') as HTMLButtonElement,
    panel: document.getElementById('search-help-panel') as HTMLElement,
    onBeforeToggle: () => search.close(),
  });

  // The shared help / query plan / clear commands; every other input is a search.
  const runSharedCommand = createCommandHandler({
    input: searchInput,
    getSearch: () => search,
    commandOutputEl: commandOutput,
    help: searchHelp,
    onUpdate: () => update({ fromSearch: true }),
    getQueryPlan: () => queryPlan,
    resetDirectory,
  });
  // The shared `help` reply mentions keyboard shortcuts, which this directory doesn't have.
  const runCommand = (raw: string): boolean => {
    const handled = runSharedCommand(raw);
    if (handled && raw.trim().toLowerCase().replace(/^:/, '') === 'help') {
      commandOutput.textContent = 'help: query prefixes and commands are listed above';
    }
    return handled;
  };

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
    const tile = target.closest<HTMLButtonElement>('.state-tile');
    if (tile) {
      clearSearch();
      filterState.state = tile.dataset.state || '';
      filterState.insights = false;
      filterState.health = false;
      setFilterValues({ location: 'US' }); // leaving the facts view to show filtered U.S. results
      update();
      return;
    }
    const breakdownItem = target.closest<HTMLButtonElement>('.ranked-item');
    if (breakdownItem?.dataset.filter && breakdownItem.dataset.value) {
      clearSearch();
      filterState.state = '';
      filterState.insights = false;
      filterState.health = false;
      const inWorldScope = Boolean(breakdownItem.closest('[data-insights-scope="World"]'));
      const baseLocation = inWorldScope ? 'World' : filterState.location;
      const { filter, value } = breakdownItem.dataset;
      if (filter === 'field') {
        setFilterValues({ location: baseLocation, field: value });
      } else if (filter === 'track') {
        setFilterValues({ location: baseLocation, track: value });
      } else if (filter === 'country') {
        setFilterValues({ location: value });
      }
      update();
      return;
    }
    const worldMapItem = target.closest<HTMLElement>(
      '.world-map-country, .world-map-pin, .world-map-chip',
    );
    if (worldMapItem?.dataset.country) {
      const country = worldMapItem.dataset.country;
      if (worldMapItem.dataset.count === '0') {
        showToast(`No roster entries are listed in ${country}.`);
        return;
      }
      clearSearch();
      filterState.state = '';
      filterState.insights = false;
      filterState.health = false;
      setFilterValues({ location: country });
      update();
      return;
    }
    const growthMetricBtn = target.closest<HTMLButtonElement>('.growth-metric-btn');
    if (growthMetricBtn && growthMetricBtn.dataset.metric) {
      currentGrowthMetric = growthMetricBtn.dataset.metric as GrowthMetricKey;
      const growthSection = document.getElementById('growth-section');
      if (growthSection) {
        growthSection.outerHTML = renderGrowthChart(statsHistory, currentGrowthMetric);
      }
      return;
    }
    const snapshotLangBtn = target.closest<HTMLButtonElement>('[data-snapshot-lang]');
    if (snapshotLangBtn?.dataset.snapshotLang) {
      snapshotLang = snapshotLangBtn.dataset.snapshotLang === 'vi' ? 'vi' : 'en';
      const snapshotEl = document.getElementById('diaspora-snapshot');
      if (snapshotEl) {
        snapshotEl.outerHTML = renderDiasporaSnapshot(sectorRoster(), snapshotLang);
      }
      return;
    }
    const copySnapshotBtn = target.closest<HTMLButtonElement>('[data-copy-snapshot]');
    if (copySnapshotBtn) {
      const lang: Lang = copySnapshotBtn.dataset.copySnapshot === 'vi' ? 'vi' : 'en';
      const markdown = buildDiasporaSnapshotMarkdown(sectorRoster(), lang);
      const failureMessage =
        lang === 'vi'
          ? 'Không thể sao chép tự động vào bộ nhớ tạm.'
          : 'Could not copy snapshot to clipboard.';
      if (!navigator.clipboard?.writeText) {
        showToast(failureMessage);
        return;
      }
      navigator.clipboard
        .writeText(markdown)
        .then(() =>
          showToast(
            lang === 'vi'
              ? 'Đã sao chép bản tóm tắt Markdown.'
              : 'Copied Markdown snapshot to clipboard.',
          ),
        )
        .catch(() => showToast(failureMessage));
      return;
    }
    const pathwayTrigger = target.closest<HTMLButtonElement>(
      '[data-pathway-inst], [data-pathway-stage], #pathway-explore-btn',
    );
    if (pathwayTrigger) {
      const input = document.getElementById('pathway-institution-input') as HTMLInputElement | null;
      const nextInst = (pathwayTrigger.dataset.pathwayInst ?? input?.value ?? '').trim();
      if (!nextInst) return;
      const nextStage =
        (pathwayTrigger.dataset.pathwayStage as PathwayStage | undefined) ??
        (pathwayTrigger.id === 'pathway-explore-btn' ? 'undergrad' : (pathwayStage ?? 'undergrad'));
      pathwayInstitution = nextInst;
      pathwayStage = nextStage;
      if (input) input.value = nextInst;
      document
        .querySelectorAll<HTMLButtonElement>('#pathway-explorer .pathway-chip')
        .forEach((chip) => {
          const active = (chip.dataset.pathwayInst ?? '').toLowerCase() === nextInst.toLowerCase();
          chip.classList.toggle('is-active', active);
          chip.setAttribute('aria-pressed', String(active));
        });
      const resultsEl = document.getElementById('pathway-results');
      if (resultsEl) {
        resultsEl.innerHTML = renderPathwayResults(
          sectorRoster(),
          pathwayInstitution,
          pathwayStage,
          import.meta.env.BASE_URL,
        );
      }
      return;
    }
    const rankedItem = target.closest<HTMLButtonElement>('[data-search]');
    if (rankedItem && rankedItem.dataset.search) {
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
      if (rankedItem.dataset.country) {
        const loc = ['United States', 'USA'].includes(rankedItem.dataset.country)
          ? 'US'
          : rankedItem.dataset.country;
        filterState.location = locationOptions.includes(loc) ? loc : 'World';
        filterState.state = rankedItem.dataset.state || '';
        update({ fromSearch: false });
      } else if (rankedItem.closest('[data-insights-scope="World"]')) {
        filterState.location = 'World';
        filterState.state = '';
        update({ fromSearch: false });
      } else {
        update({ fromSearch: true });
      }
    }
  });

  document.getElementById('roster').addEventListener('keydown', (event) => {
    const targetEl = event.target as HTMLElement;
    if (event.key === 'Enter' && targetEl.id === 'pathway-institution-input') {
      event.preventDefault();
      document.getElementById('pathway-explore-btn')?.click();
      return;
    }
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const country = targetEl.closest<SVGElement>('.world-map-country, .world-map-pin');
    if (!country) return;
    event.preventDefault();
    event.stopPropagation();
    country.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  document.getElementById('roster').addEventListener('change', (event) => {
    const targetEl = event.target as HTMLElement;
    if (targetEl.id === 'pathway-institution-input') {
      document.getElementById('pathway-explore-btn')?.click();
    }
  });

  // mousemove fires continuously while the pointer is over the insights dashboard, so the chart's
  // serialized point list is parsed once per <svg> element and cached against it rather than on
  // every event. The chart is re-rendered (new element) whenever the metric changes.
  type GrowthPoint = [number, string, number, string?, string?];
  const growthPointsCache = new WeakMap<SVGSVGElement, GrowthPoint[]>();
  function growthPointsOf(svg: SVGSVGElement): GrowthPoint[] {
    const cached = growthPointsCache.get(svg);
    if (cached) return cached;
    let parsed: GrowthPoint[] = [];
    try {
      parsed = JSON.parse(svg.dataset.points || '[]') as GrowthPoint[];
    } catch {
      parsed = [];
    }
    growthPointsCache.set(svg, parsed);
    return parsed;
  }

  // World map hover tooltip & highlight, plus growth chart crosshairs
  document.getElementById('roster').addEventListener('mousemove', (e) => {
    if (!filterState.insights && !filterState.health) return;
    const target = e.target as HTMLElement;

    const mapSection = target.closest<HTMLElement>('.world-map-section');
    document.querySelectorAll<HTMLElement>('.world-map-section').forEach((sec) => {
      if (sec !== mapSection) {
        sec.querySelector('.world-map-tooltip')?.setAttribute('hidden', '');
        sec.querySelectorAll('.is-hovered').forEach((el) => el.classList.remove('is-hovered'));
      }
    });

    if (mapSection) {
      const mapWrap = mapSection.querySelector<HTMLElement>('.world-map-svg-wrap');
      const tooltip = mapSection.querySelector<HTMLElement>('.world-map-tooltip');
      const countryEl = target.closest<HTMLElement | SVGElement>(
        '.world-map-country, .world-map-pin, .world-map-chip',
      );
      if (countryEl && countryEl.dataset.country) {
        const { country, count, flag, share } = countryEl.dataset;
        const numCount = parseInt(count || '0', 10);
        const isOrigin = country === 'Vietnam';

        mapSection
          .querySelectorAll('.world-map-country, .world-map-pin, .world-map-chip')
          .forEach((el) => {
            if (el.getAttribute('data-country') === country) {
              el.classList.add('is-hovered');
            } else {
              el.classList.remove('is-hovered');
            }
          });

        if (tooltip && mapWrap) {
          tooltip.innerHTML = `
            <div class="tooltip-header">
              <span class="tooltip-flag">${flag || '🌐'}</span>
              <span class="tooltip-title">${escapeHtml(country)}</span>
            </div>
            ${
              isOrigin
                ? `
              <div class="tooltip-stat"><strong>Origin</strong> of Vietnamese diaspora</div>
              <div class="tooltip-action">Heritage &amp; roots</div>
            `
                : `
              <div class="tooltip-stat">
                <strong>${numCount.toLocaleString()}</strong> ${numCount === 1 ? 'person' : 'people'}
                ${share ? `<span class="tooltip-share">(${share}% of diaspora)</span>` : ''}
              </div>
              <div class="tooltip-action">Click to filter roster by ${escapeHtml(country)}</div>
            `
            }
          `;
          tooltip.removeAttribute('hidden');
          const wrapRect = mapWrap.getBoundingClientRect();
          const mouseX = e.clientX - wrapRect.left;
          const mouseY = e.clientY - wrapRect.top;
          const left = Math.max(10, Math.min(wrapRect.width - 230, mouseX + 15));
          const top = Math.max(10, Math.min(wrapRect.height - 100, mouseY + 15));
          tooltip.style.left = `${left}px`;
          tooltip.style.top = `${top}px`;
        }
      } else {
        mapSection
          .querySelectorAll('.is-hovered')
          .forEach((el) => el.classList.remove('is-hovered'));
        if (tooltip) tooltip.setAttribute('hidden', '');
      }
    }
    // Growth chart hover
    const svg = target.closest?.('.growth-chart') as SVGSVGElement | null;
    document.querySelectorAll<SVGSVGElement>('.growth-chart').forEach((el) => {
      if (el !== svg) {
        el.querySelector('.growth-crosshair')?.setAttribute('hidden', '');
        el.parentElement?.querySelector('.growth-tooltip')?.setAttribute('hidden', '');
      }
    });
    if (!svg) return;
    const points = growthPointsOf(svg);
    if (!points.length) return;
    const rect = svg.getBoundingClientRect();
    const vbWidth = svg.viewBox.baseVal.width || 640;
    const x = ((e.clientX - rect.left) / rect.width) * vbWidth;
    let nearest = points[0];
    let bestDist = Math.abs(points[0][0] - x);
    for (const p of points) {
      const d = Math.abs(p[0] - x);
      if (d < bestDist) {
        bestDist = d;
        nearest = p;
      }
    }
    const [nx, date, val, unit, pluralUnit] = nearest;
    const unitLabel =
      val === 1 ? unit || svg.dataset.unit || 'item' : pluralUnit || svg.dataset.plural || 'items';
    const crosshair = svg.querySelector<SVGLineElement>('.growth-crosshair');
    if (crosshair) {
      crosshair.setAttribute('x1', String(nx));
      crosshair.setAttribute('x2', String(nx));
      crosshair.removeAttribute('hidden');
    }
    const tooltip = svg.parentElement?.querySelector<HTMLElement>('.growth-tooltip');
    if (tooltip) {
      tooltip.textContent = `${formatRosterDate(`${date}T00:00:00Z`)}: ${val.toLocaleString()} ${unitLabel}`;
      tooltip.removeAttribute('hidden');
      tooltip.style.left = `${(nx / vbWidth) * 100}%`;
    }
  });
  document.getElementById('roster').addEventListener('mouseleave', () => {
    document.querySelectorAll<SVGSVGElement>('.growth-chart').forEach((el) => {
      el.querySelector('.growth-crosshair')?.setAttribute('hidden', '');
      el.parentElement?.querySelector('.growth-tooltip')?.setAttribute('hidden', '');
    });

    document
      .querySelectorAll<HTMLElement>('.world-map-tooltip')
      .forEach((el) => el.setAttribute('hidden', ''));
    document
      .querySelectorAll(
        '.world-map-country.is-hovered, .world-map-pin.is-hovered, .world-map-chip.is-hovered',
      )
      .forEach((el) => el.classList.remove('is-hovered'));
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

  console.info(`%cVietProfs ${__BUILD_COMMIT__}`, 'color:#2e9e64;font-weight:bold;font-size:16px');
}

init();
