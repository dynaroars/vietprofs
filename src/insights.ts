import {
  buildAwardsFunFacts,
  buildDecadeCounts,
  buildFieldCounts,
  buildInternationalObservations,
  buildLocationObservations,
  buildPhdToFacultyPairings,
  buildQualifiedObservations,
  buildRosterHtmlInventory,
  buildTopCities,
  buildTopCountries,
  buildTopPhdInstitutions,
  buildTopUndergradInstitutions,
  buildTopUniversities,
  buildTrackCounts,
  buildUsObservations,
  canonicalState,
  countBy,
  countryFlag,
  locationMatches,
  STATE_ABBR,
  uniqueCountries,
  type Roster,
} from './data.ts';
import { almaMaterInfo, canonicalAlmaMater, isVietnameseInstitution } from './alma-mater.ts';
import { deriveRosterStats } from './derived-stats.ts';
import type { StatsHistoryPoint } from './stats-history.ts';
import { escapeHtml, formatNumber, isUnitedStates } from './utils.ts';

function sharePct(count: number, total: number): string {
  return total > 0 ? `${((count / total) * 100).toFixed(1)}%` : '0.0%';
}

function tableSection(
  title: string,
  headers: [string, string, string],
  rows: string[],
  caption?: string,
): string {
  if (!rows.length) return '';
  return `
    <div class="insights-section">
      <h3 class="insights-heading">${escapeHtml(title)}</h3>
      ${caption ? `<p class="insights-caption">${escapeHtml(caption)}</p>` : ''}
      <div class="stats-table-wrapper">
        <table class="stats-table">
          <thead><tr><th>${escapeHtml(headers[0])}</th><th class="num-col">${escapeHtml(headers[1])}</th><th class="num-col">${escapeHtml(headers[2])}</th></tr></thead>
          <tbody>${rows.join('')}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderRankedTable(
  title: string,
  columnLabel: string,
  entries: [string, number][],
  total: number,
  attrsFor: (label: string) => string,
  formatLabel: (label: string) => string = escapeHtml,
  caption?: string,
): string {
  const rows = entries.map(
    ([label, count]) =>
      `<tr><td><button type="button" class="stats-link-btn" ${attrsFor(label)}>${formatLabel(label)}</button></td><td class="num-col">${formatNumber(count)}</td><td class="num-col">${sharePct(count, total)}</td></tr>`,
  );
  return tableSection(title, [columnLabel, 'Count', 'Share'], rows, caption);
}

function renderStatesTable(roster: Roster): string {
  const usRoster = roster.filter((p) => !p.country || isUnitedStates(p.country));
  const counts = countBy(usRoster, (p) => canonicalState(p.state, p.country));
  const top = counts.slice(0, 20);
  const total = usRoster.length;
  return renderRankedTable(
    'U.S. States & Territories',
    'State',
    top,
    total,
    (state) => `data-state="${escapeHtml(STATE_ABBR[state] ?? state)}"`,
    (state) =>
      `${escapeHtml(state)}${STATE_ABBR[state] ? ` <span class="stats-muted">(${escapeHtml(STATE_ABBR[state])})</span>` : ''}`,
    `Top ${top.length} of ${counts.length} states represented (${formatNumber(total)} U.S. entries). Click any state to filter.`,
  );
}

function renderCountriesTable(roster: Roster): string {
  const counts = buildTopCountries(roster, 20);
  const total = roster.length;
  const totalCountries = uniqueCountries(roster).length;
  return renderRankedTable(
    'Host Countries',
    'Country',
    counts,
    total,
    (country) => `data-country="${escapeHtml(country)}"`,
    (country) => `${countryFlag(country)} ${escapeHtml(country)}`,
    `Top ${counts.length} of ${totalCountries} countries. Click any country to filter.`,
  );
}

function renderDecadesTable(roster: Roster): string {
  const decades = buildDecadeCounts(roster);
  const totalWithYear = decades.reduce((sum, [, count]) => sum + count, 0);
  if (totalWithYear < 10) return '';
  const rows = decades.map(
    ([decade, count]) =>
      `<tr><td><button type="button" class="stats-link-btn decade-row-btn" data-search="${escapeHtml(decade)}" data-scope="phd">${escapeHtml(decade)}</button></td><td class="num-col">${formatNumber(count)}</td><td class="num-col">${sharePct(count, totalWithYear)}</td></tr>`,
  );
  return tableSection(
    'PhD Cohorts by Decade',
    ['Decade', 'Entries', 'Share'],
    rows,
    `${formatNumber(totalWithYear)} entries with a recorded PhD year. Click any decade to filter.`,
  );
}

function renderCitiesTable(roster: Roster, title = 'Top City & Metro Hubs'): string {
  const cities = buildTopCities(roster, 10);
  const total = roster.length;
  const rows = cities.map((hub) => {
    const stateAbbr = hub.state ? (STATE_ABBR[hub.state] ?? hub.state) : '';
    const place =
      hub.country === 'United States' && stateAbbr ? `${hub.city}, ${stateAbbr}` : hub.city;
    return `<tr><td><button type="button" class="stats-link-btn" data-search="${escapeHtml(hub.city)}" data-scope="city">${countryFlag(hub.country)} ${escapeHtml(place)}</button> <span class="stats-muted">(${hub.institutions} orgs)</span></td><td class="num-col">${formatNumber(hub.count)}</td><td class="num-col">${sharePct(hub.count, total)}</td></tr>`;
  });
  return tableSection(title, ['City', 'Count', 'Share'], rows);
}

function renderAlmaMaterOriginsTable(roster: Roster): string {
  const counts = new Map<string, number>();
  for (const person of roster) {
    const schools = new Set(
      [
        person.undergradInstitution,
        person.msInstitution,
        person.mdInstitution,
        person.phdInstitution,
        person.postdocInstitution,
      ]
        .filter((s): s is string => Boolean(s?.trim()))
        .map((s) => canonicalAlmaMater(s)),
    );
    for (const school of schools) {
      if (isVietnameseInstitution(school)) {
        counts.set(school, (counts.get(school) ?? 0) + 1);
      }
    }
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12);
  if (!top.length) return '';
  return renderRankedTable(
    'Top Vietnamese Alma Maters',
    'Institution',
    top,
    roster.length,
    (inst) => `data-search="${escapeHtml(inst)}" data-scope="trained"`,
    (inst) => {
      const info = almaMaterInfo(inst);
      return info?.short
        ? `${escapeHtml(info.short)} <span class="stats-muted">(${escapeHtml(inst)})</span>`
        : escapeHtml(inst);
    },
    'Unique alumni recorded across undergraduate, graduate, or postdoc stages.',
  );
}

function renderPairingsTable(roster: Roster): string {
  const pairings = buildPhdToFacultyPairings(roster, 8);
  if (!pairings.length) return '';
  const rows = pairings.map(
    ([phd, univ, count]) =>
      `<tr><td><button type="button" class="stats-link-btn" data-search="${escapeHtml(phd)}" data-scope="phd">${escapeHtml(phd)}</button></td><td><button type="button" class="stats-link-btn" data-search="${escapeHtml(univ)}" data-scope="university">${escapeHtml(univ)}</button></td><td class="num-col">${formatNumber(count)}</td></tr>`,
  );
  return tableSection(
    'Common PhD → Current Institution Paths',
    ['PhD Institution', 'Current Institution', 'Count'],
    rows,
  );
}

function renderObservations(facts: string[]): string {
  if (!facts.length) return '';
  return `
    <div class="insights-section">
      <h3 class="insights-heading">Roster Observations</h3>
      <ul class="insights-list">${facts.map((fact) => `<li>${escapeHtml(fact)}</li>`).join('')}</ul>
    </div>
  `;
}

function renderRegionBlock(opts: {
  badge: string;
  heading: string;
  roster: Roster;
  observations: string[];
  showStates: boolean;
  showCountries: boolean;
  academic: boolean;
  scope?: string;
}): string {
  const { badge, heading, roster, observations, showStates, showCountries, academic, scope } = opts;
  const total = roster.length;
  const orgCount = new Set(roster.map((p) => p.university).filter(Boolean)).size;
  const countryCount = uniqueCountries(roster).length;
  const hubsTitle = academic ? 'Top Universities' : 'Top Organizations';

  const geoTable = showStates
    ? renderStatesTable(roster)
    : showCountries
      ? renderCountriesTable(roster)
      : '';

  return `
    <section class="insights-section-block"${scope ? ` data-insights-scope="${escapeHtml(scope)}"` : ''}>
      <div class="insights-section-header">
        <span class="insights-badge">${escapeHtml(badge)}</span>
        <h2 class="insights-main-heading">${escapeHtml(heading)}</h2>
        <p class="insights-main-desc">${formatNumber(total)} records · ${formatNumber(orgCount)} organizations · ${formatNumber(countryCount)} ${countryCount === 1 ? 'country' : 'countries'}</p>
      </div>
      ${renderObservations(observations)}
      <div class="insights-tables-grid">
        ${geoTable}
        ${renderRankedTable(
          'Broad Fields',
          'Field',
          buildFieldCounts(roster),
          total,
          (field) => `data-field="${escapeHtml(field)}"`,
        )}
        ${renderRankedTable(
          hubsTitle,
          academic ? 'University' : 'Organization',
          buildTopUniversities(roster, 12),
          total,
          (org) => `data-search="${escapeHtml(org)}" data-scope="university"`,
        )}
        ${renderCitiesTable(roster)}
        ${renderRankedTable(
          'Appointment Tracks',
          'Track',
          buildTrackCounts(roster),
          total,
          (track) => `data-track="${escapeHtml(track)}"`,
        )}
        ${renderDecadesTable(roster)}
        ${renderRankedTable(
          'Top PhD Institutions',
          'PhD Institution',
          buildTopPhdInstitutions(roster, 10),
          total,
          (inst) => `data-search="${escapeHtml(inst)}" data-scope="phd"`,
        )}
        ${renderRankedTable(
          'Top Undergraduate Institutions',
          'Undergrad Institution',
          buildTopUndergradInstitutions(roster, 10),
          total,
          (inst) => `data-search="${escapeHtml(inst)}" data-scope="undergrad"`,
        )}
        ${renderAlmaMaterOriginsTable(roster)}
        ${renderPairingsTable(roster)}
      </div>
    </section>
  `;
}

export interface FunFactsOptions {
  selectedLocation?: string;
  academic?: boolean;
}

export function renderFunFacts(fullRoster: Roster, options: FunFactsOptions = {}): string {
  const { selectedLocation = 'World', academic = true } = options;
  const isSpecificRegion = Boolean(selectedLocation && selectedLocation !== 'World');
  const sections: string[] = [];

  if (isSpecificRegion) {
    const regionalRoster = fullRoster.filter((p) => locationMatches(p, selectedLocation));
    const observations =
      selectedLocation === 'United States'
        ? buildUsObservations(regionalRoster)
        : buildLocationObservations(regionalRoster, selectedLocation);
    sections.push(
      renderRegionBlock({
        badge: selectedLocation,
        heading: `${selectedLocation} Snapshot`,
        roster: regionalRoster,
        observations,
        showStates: selectedLocation === 'United States',
        showCountries:
          selectedLocation !== 'United States' && uniqueCountries(regionalRoster).length > 1,
        academic,
      }),
    );
  }

  const worldObservations = [
    ...buildInternationalObservations(fullRoster),
    ...buildQualifiedObservations(fullRoster),
    ...buildAwardsFunFacts(fullRoster),
  ];

  sections.push(
    renderRegionBlock({
      badge: 'DIASPORA INSIGHTS',
      heading: 'Global Roster Overview',
      roster: fullRoster,
      observations: worldObservations,
      showStates: false,
      showCountries: true,
      academic,
      scope: 'World',
    }),
  );

  return `<div class="insights-dashboard">${sections.join('')}</div>`;
}

const SPARK_BARS = '▁▂▃▄▅▆▇█';

function sparkline(values: number[], buckets = 24): string {
  if (values.length < 2) return '';
  const sampled =
    values.length <= buckets
      ? values
      : Array.from(
          { length: buckets },
          (_, i) => values[Math.round((i / (buckets - 1)) * (values.length - 1))],
        );
  const min = Math.min(...sampled);
  const max = Math.max(...sampled);
  const span = max - min;
  return sampled
    .map(
      (v) => SPARK_BARS[span === 0 ? 4 : Math.round(((v - min) / span) * (SPARK_BARS.length - 1))],
    )
    .join('');
}

const GROWTH_ROWS: ReadonlyArray<{ key: keyof Omit<StatsHistoryPoint, 'date'>; label: string }> = [
  { key: 'count', label: 'Roster records' },
  { key: 'institutions', label: 'Institutions' },
  { key: 'countries', label: 'Countries' },
  { key: 'portraits', label: 'Portraits' },
  { key: 'honors', label: 'Honors' },
  { key: 'codeLines', label: 'Codebase (src/ LOC)' },
];

export function renderGrowthHistory(history: StatsHistoryPoint[]): string {
  if (history.length < 2) return '';
  const firstDate = history[0].date;
  const lastDate = history[history.length - 1].date;
  const summaryRows = GROWTH_ROWS.flatMap(({ key, label }) => {
    const series = history
      .map((pt) => pt[key])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (series.length < 2) return [];
    const start = series[0];
    const latest = series[series.length - 1];
    const delta = latest - start;
    const sign = delta > 0 ? '+' : '';
    const pct = start > 0 ? ` (${sign}${Math.round((delta / start) * 100)}%)` : '';
    return [
      `<tr>
        <td>${escapeHtml(label)}</td>
        <td class="num-col">${formatNumber(start)}</td>
        <td class="num-col">${formatNumber(latest)}</td>
        <td class="num-col">${sign}${formatNumber(delta)}${pct}</td>
        <td class="sparkline-cell"><span class="sparkline" aria-hidden="true">${sparkline(series)}</span></td>
      </tr>`,
    ];
  });
  if (!summaryRows.length) return '';

  const dailyRows = [...history]
    .reverse()
    .map(
      (pt) => `<tr>
        <td>${escapeHtml(pt.date)}</td>
        <td class="num-col">${formatNumber(pt.count)}</td>
        <td class="num-col">${pt.institutions != null ? formatNumber(pt.institutions) : '—'}</td>
        <td class="num-col">${pt.countries != null ? formatNumber(pt.countries) : '—'}</td>
        <td class="num-col">${pt.portraits != null ? formatNumber(pt.portraits) : '—'}</td>
        <td class="num-col">${pt.honors != null ? formatNumber(pt.honors) : '—'}</td>
        <td class="num-col">${pt.codeLines != null ? formatNumber(pt.codeLines) : '—'}</td>
      </tr>`,
    )
    .join('');

  return `
    <div class="insights-section growth-history-section">
      <h3 class="insights-heading">Project &amp; Archive Growth History</h3>
      <p class="insights-caption">${escapeHtml(firstDate)} to ${escapeHtml(lastDate)} · ${formatNumber(history.length)} daily snapshots.</p>
      <div class="stats-table-wrapper">
        <table class="stats-table growth-table">
          <thead><tr><th>Metric</th><th class="num-col">Start</th><th class="num-col">Current</th><th class="num-col">Change</th><th>Trend</th></tr></thead>
          <tbody>${summaryRows.join('')}</tbody>
        </table>
      </div>
      <details class="raw-record">
        <summary>View all ${formatNumber(history.length)} daily snapshots</summary>
        <div class="stats-table-wrapper">
          <table class="stats-table">
            <thead><tr><th>Date</th><th class="num-col">Records</th><th class="num-col">Orgs</th><th class="num-col">Countries</th><th class="num-col">Portraits</th><th class="num-col">Honors</th><th class="num-col">src/ LOC</th></tr></thead>
            <tbody>${dailyRows}</tbody>
          </table>
        </div>
      </details>
    </div>
  `;
}

export function renderHealthPanel(
  roster: Roster,
  baseUrl = '/',
  includeHeader = false,
  statsHistory: StatsHistoryPoint[] = [],
): string {
  const stats = deriveRosterStats(roster);
  const htmlInventory = buildRosterHtmlInventory(roster);
  const safeBase = escapeHtml(baseUrl);

  const inventoryItems: Array<[string, number]> = [
    ['Individual profiles', htmlInventory.profiles],
    ['Discipline hubs', htmlInventory.fields],
    ['Region hubs', htmlInventory.regions],
    ['Field × region hubs', htmlInventory.intersections],
    ['Organization hubs', htmlInventory.universities],
    ['Alumni hubs', htmlInventory.alumni],
  ];

  return `
    <div class="health-panel-dashboard">
      ${
        includeHeader
          ? `<div class="insights-section-header">
              <span class="insights-badge">SYSTEM HEALTH</span>
              <h2 class="insights-main-heading">Data Health &amp; HTML Inventory</h2>
              <p class="insights-main-desc">${formatNumber(stats.total)} records tracked across generated static pages and metadata fields.</p>
            </div>`
          : ''
      }
      <div class="html-inventory-card">
        <div class="html-inventory-header">
          <div>
            <h3 class="html-inventory-title">Generated HTML Inventory</h3>
            <p class="insights-caption">Static profile pages paired with the interactive directory.</p>
          </div>
          <strong class="html-inventory-total">${formatNumber(htmlInventory.total)} pages</strong>
        </div>
        <div class="stats-table-wrapper">
          <table class="stats-table">
            <thead><tr><th>Page type</th><th class="num-col">Count</th></tr></thead>
            <tbody>
              ${inventoryItems
                .map(
                  ([label, count]) =>
                    `<tr class="html-inventory-item"><td>${escapeHtml(label)}</td><td class="num-col">${formatNumber(count)}</td></tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>
        <nav class="html-standalone-links" aria-label="Standalone HTML pages">
          <span>${htmlInventory.standalone} standalone:</span>
          <a href="${safeBase}index.html">Directory</a>
          <a href="${safeBase}connections.html">Connections</a>
          <a href="${safeBase}submit.html">Submit / Update</a>
          <a href="${safeBase}404.html">404</a>
        </nav>
      </div>

      <div class="insights-section">
        <h3 class="insights-heading">Metadata Completeness</h3>
        <div class="stats-table-wrapper">
          <table class="stats-table">
            <thead><tr><th>Field</th><th class="num-col">Records</th><th class="num-col">Coverage</th><th>Notes</th></tr></thead>
            <tbody>
              ${stats.completeness
                .map(
                  (m) =>
                    `<tr><td>${escapeHtml(m.label)}</td><td class="num-col">${formatNumber(m.count)} / ${formatNumber(m.total)}</td><td class="num-col">${m.percentage}%</td><td class="stats-muted">${escapeHtml(m.description)}</td></tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${
        stats.recentUpdatesCount.last30Days > 0
          ? `<p class="recent-updates-row"><strong>${formatNumber(stats.recentUpdatesCount.last30Days)} profiles</strong> updated or verified in the last 30 days (${formatNumber(stats.recentUpdatesCount.last7Days)} in the last 7 days). <a class="recent-updates-link" href="${safeBase}?sort=recent">Browse recently updated →</a></p>`
          : ''
      }
      ${renderGrowthHistory(statsHistory)}
    </div>
  `;
}
