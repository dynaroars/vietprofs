import './style.css';
import './connections.css';
import './stats-components.css';
import { renderAddFab } from './add-fab.ts';
import { renderSeeAlso } from './see-also.ts';
import {
  cacheBusterQuery,
  escapeHtml,
  formatLocalTimestamp,
  formatNumber,
  safeHttpUrl,
} from './utils.ts';
import { normalizeText } from './search-kit.ts';
import { displayName, personPath, type Roster, type RosterEntry } from './data.ts';
import {
  analyzeMentorshipLineages,
  connectionPath,
  isDirectionalRelationship,
  RELATIONSHIP_LABELS,
  type AcademicRelationship,
  type RelationshipDatabase,
  type RelationshipType,
} from './relationships.ts';

const app = document.getElementById('app')!;
const base = import.meta.env.BASE_URL;

interface Edge {
  relationship: AcademicRelationship;
  source: RosterEntry;
  target: RosterEntry;
  searchText: string;
}

function runningHead(): string {
  return `<p class="man-running-head">
    <span>CONNECTIONS(1)</span>
    <span class="man-running-title"><a class="man-running-brand" href="${base}index.html" aria-label="VietProfs directory"><img class="brand-logo" src="${base}vietprofs-bamboo-v.svg" alt="" width="20" height="20"><span class="man-running-label">Research Connections</span></a></span>
    <span>CONNECTIONS(1)</span>
  </p>`;
}

function personLink(person: RosterEntry): string {
  return `<a href="${escapeHtml(`${base}${personPath(person.id)}`)}">${escapeHtml(displayName(person.name))}</a>`;
}

function edgeArrow(relationship: AcademicRelationship): string {
  return isDirectionalRelationship(relationship.type) ? '→' : '↔';
}

function renderMetrics(roster: Roster, database: RelationshipDatabase): string {
  const connected = new Set<string>();
  for (const r of database.relationships) {
    connected.add(r.sourceId);
    connected.add(r.targetId);
  }
  const typeCount = new Set(database.relationships.map((r) => r.type)).size;
  const rows: Array<[string, string, string]> = [
    [
      'Verified connections',
      formatNumber(database.relationships.length),
      `${typeCount} relationship type${typeCount === 1 ? '' : 's'}`,
    ],
    [
      'Connected people',
      formatNumber(connected.size),
      `of ${formatNumber(roster.length)} roster entries`,
    ],
    [
      'Doctoral advising links',
      formatNumber(database.relationships.filter((r) => r.type === 'doctoral-advisor').length),
      'Advisor → advisee, roster-to-roster',
    ],
    [
      'Coauthor links',
      formatNumber(database.relationships.filter((r) => r.type === 'coauthor').length),
      'Two or more shared works',
    ],
  ];
  return `<div class="stats-table-wrapper"><table class="stats-table"><tbody>${rows
    .map(
      ([label, value, detail]) =>
        `<tr><td>${escapeHtml(label)}</td><td class="num-col"><strong>${escapeHtml(value)}</strong></td><td class="stats-muted">${escapeHtml(detail)}</td></tr>`,
    )
    .join('')}</tbody></table></div>`;
}

function renderTypeBreakdown(database: RelationshipDatabase): string {
  const counts = new Map<RelationshipType, number>();
  for (const r of database.relationships) counts.set(r.type, (counts.get(r.type) ?? 0) + 1);
  const total = database.relationships.length;
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (!rows.length) return '<p class="no-data">No verified connections have been recorded yet.</p>';
  return `<div class="stats-table-wrapper"><table class="stats-table"><thead><tr><th>Relationship type</th><th class="num-col">Connections</th><th class="num-col">Share</th></tr></thead>
    <tbody>${rows
      .map(
        ([type, count]) =>
          `<tr><td>${escapeHtml(RELATIONSHIP_LABELS[type])}</td><td class="num-col">${formatNumber(count)}</td><td class="num-col">${((count / total) * 100).toFixed(1)}%</td></tr>`,
      )
      .join('')}</tbody></table></div>`;
}

function renderTopConnected(
  byId: Map<string, RosterEntry>,
  database: RelationshipDatabase,
): string {
  const counts = new Map<string, number>();
  for (const r of database.relationships) {
    counts.set(r.sourceId, (counts.get(r.sourceId) ?? 0) + 1);
    counts.set(r.targetId, (counts.get(r.targetId) ?? 0) + 1);
  }
  const rows = [...counts.entries()]
    .map(([id, count]) => ({ person: byId.get(id), count }))
    .filter((row): row is { person: RosterEntry; count: number } => Boolean(row.person))
    .sort((a, b) => b.count - a.count || a.person.name.localeCompare(b.person.name))
    .slice(0, 15);
  if (!rows.length) return '<p class="no-data">No verified connections have been recorded yet.</p>';
  return `<div class="stats-table-wrapper"><table class="stats-table"><thead><tr><th>Person</th><th>Institution</th><th class="num-col">Connections</th></tr></thead>
    <tbody>${rows
      .map(
        ({ person, count }) =>
          `<tr><td>${personLink(person)}</td><td>${escapeHtml(person.university)}</td><td class="num-col">${formatNumber(count)}</td></tr>`,
      )
      .join('')}</tbody></table></div>`;
}

function renderMentorshipLineages(
  byId: Map<string, RosterEntry>,
  database: RelationshipDatabase,
): string {
  const analysis = analyzeMentorshipLineages(database.relationships);
  if (analysis.mentorshipEdgeCount === 0) {
    return '<p class="no-data">No verified mentorship links have been recorded yet.</p>';
  }

  const summary = `<p class="connections-summary">${formatNumber(analysis.mentorshipEdgeCount)} mentorship links · ${formatNumber(analysis.mentorCount)} mentors · ${formatNumber(analysis.menteeCount)} mentees · longest lineage: ${analysis.maxGenerations} generations</p>`;

  const chainsHtml = analysis.multiGenChains.length
    ? `<h3 class="lineage-subheading">Multi-Generational Academic Lineages</h3>
      <ol class="mentorship-lineage-list">${analysis.multiGenChains
        .slice(0, 10)
        .map((chain) => {
          const steps = chain.ids
            .map((id, idx) => {
              const person = byId.get(id);
              const label = person ? personLink(person) : escapeHtml(id);
              const edge = chain.edges[idx];
              const arrow = edge
                ? ` <span class="lineage-edge-tag" title="${escapeHtml(RELATIONSHIP_LABELS[edge.type])}">→</span> `
                : '';
              return `${label}${arrow}`;
            })
            .join('');
          return `<li><span class="lineage-gen-badge">${chain.ids.length} gen</span> ${steps}</li>`;
        })
        .join('')}</ol>`
    : '';

  const mentorRows = analysis.topMentors
    .slice(0, 12)
    .map((mentor) => ({ mentor, person: byId.get(mentor.id) }))
    .filter((row): row is { mentor: (typeof analysis.topMentors)[number]; person: RosterEntry } =>
      Boolean(row.person),
    );

  const mentorsTable = mentorRows.length
    ? `<h3 class="lineage-subheading">Top Verified Mentors</h3>
      <div class="stats-table-wrapper"><table class="stats-table"><thead><tr><th>Mentor</th><th>Institution</th><th>Roles</th><th class="num-col">Mentees</th></tr></thead>
      <tbody>${mentorRows
        .map(
          ({ mentor, person }) =>
            `<tr><td>${personLink(person)}</td><td>${escapeHtml(person.university)}</td><td>${escapeHtml(mentor.types.map((t) => RELATIONSHIP_LABELS[t]).join(', '))}</td><td class="num-col">${formatNumber(mentor.count)}</td></tr>`,
        )
        .join('')}</tbody></table></div>`
    : '';

  return `${summary}${chainsHtml}${mentorsTable}`;
}

function renderEdgeRows(edges: Edge[]): string {
  if (!edges.length) {
    return '<tr><td colspan="5" class="no-data">No verified connections match the current filter.</td></tr>';
  }
  return edges
    .map(({ relationship, source, target }) => {
      const evidence = relationship.sources
        .map(
          (url, i) =>
            `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">source${relationship.sources.length > 1 ? ` ${i + 1}` : ''}</a>`,
        )
        .join(', ');
      return `<tr>
        <td>${escapeHtml(RELATIONSHIP_LABELS[relationship.type])}</td>
        <td>${personLink(source)}</td>
        <td>${edgeArrow(relationship)}</td>
        <td>${personLink(target)}</td>
        <td>${evidence}</td>
      </tr>`;
    })
    .join('');
}

function renderConnections(
  roster: Roster,
  database: RelationshipDatabase,
  edges: Edge[],
  connectedPeople: RosterEntry[],
  byId: Map<string, RosterEntry>,
): string {
  const types = [...new Set(edges.map((e) => e.relationship.type))].sort((a, b) =>
    RELATIONSHIP_LABELS[a].localeCompare(RELATIONSHIP_LABELS[b]),
  );
  const personOptions = connectedPeople
    .map(
      (person) =>
        `<option value="${escapeHtml(person.id)}">${escapeHtml(displayName(person.name))} (${escapeHtml(person.university)})</option>`,
    )
    .join('');

  return `<main><article class="man-page stats-man-page">
    ${runningHead()}
    <section class="man-section name-section"><div class="identity"><div class="identity-details"><div class="name-heading"><h1>Research Connections</h1></div>
      <p class="synopsis stats-snapshot">Last updated: <time datetime="${escapeHtml(database.updatedAt)}">${escapeHtml(formatLocalTimestamp(database.updatedAt))}</time></p>
    </div></div></section>
    <section class="man-section"><h2>AT A GLANCE</h2>${renderMetrics(roster, database)}</section>
    <section class="man-section"><h2>EXPLORE CONNECTIONS</h2>
      <div class="connections-controls">
        <input id="network-search" class="connections-input" type="search" placeholder="Filter by person, institution, or ID…" aria-label="Filter connections by person or institution" />
        <select id="connection-type-filter" class="connections-select" aria-label="Filter by relationship type">
          <option value="all">All relationship types (${edges.length})</option>
          ${types.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(RELATIONSHIP_LABELS[t])}</option>`).join('')}
        </select>
      </div>
      <p id="connections-count" class="connections-summary" aria-live="polite">Showing ${formatNumber(edges.length)} of ${formatNumber(edges.length)} verified connections.</p>
      <div class="stats-table-wrapper">
        <table class="stats-table" id="connections-table">
          <thead><tr><th>Type</th><th>From</th><th></th><th>To</th><th>Evidence</th></tr></thead>
          <tbody id="connections-tbody">${renderEdgeRows(edges)}</tbody>
        </table>
      </div>
    </section>
    <section class="man-section"><h2>SHORTEST PATH</h2>
      <div class="connections-controls">
        <select id="path-from" class="connections-select" aria-label="Start person">
          <option value="">Select start person…</option>
          ${personOptions}
        </select>
        <select id="path-to" class="connections-select" aria-label="End person">
          <option value="">Select end person…</option>
          ${personOptions}
        </select>
        <button type="button" id="path-find-btn" class="connections-btn">Find path</button>
      </div>
      <div id="path-result" class="connections-path-result" aria-live="polite"></div>
    </section>
    <section class="man-section"><h2>MENTORSHIP &amp; ACADEMIC LINEAGES</h2>${renderMentorshipLineages(byId, database)}</section>
    <section class="man-section"><h2>CONNECTIONS BY TYPE</h2>${renderTypeBreakdown(database)}</section>
    <section class="man-section"><h2>MOST CONNECTED PEOPLE</h2>${renderTopConnected(byId, database)}</section>
    <section class="man-section privacy-section"><h2>METHODOLOGY</h2><div class="privacy-note">
      <p>Every connection listed here is independently verified against public evidence (advisor pages, dissertations, shared publications, shared grant or patent records) before being added — see each row's source link. Coauthor links require multiple independently attributable shared works, while grant-collaborator and patent-coinventor links require an official shared award or patent record; advisor and mentor links are directional and verified against an official advisor-side listing where possible. This view only shows connections between two people already on the VietProfs roster.</p>
    </div></section>
    ${renderSeeAlso(base, 'connections')}
  </article></main>${renderAddFab(`${base}submit.html`)}`;
}

function wireInteractions(
  byId: Map<string, RosterEntry>,
  database: RelationshipDatabase,
  edges: Edge[],
): void {
  const searchInput = document.getElementById('network-search') as HTMLInputElement | null;
  const typeSelect = document.getElementById('connection-type-filter') as HTMLSelectElement | null;
  const tbody = document.getElementById('connections-tbody');
  const countEl = document.getElementById('connections-count');

  const applyFilter = () => {
    const query = normalizeText(searchInput?.value ?? '').trim();
    const type = typeSelect?.value ?? 'all';
    const filtered = edges.filter((edge) => {
      if (type !== 'all' && edge.relationship.type !== type) return false;
      return !query || edge.searchText.includes(query);
    });
    if (tbody) tbody.innerHTML = renderEdgeRows(filtered);
    if (countEl) {
      countEl.textContent = `Showing ${formatNumber(filtered.length)} of ${formatNumber(edges.length)} verified connections.`;
    }
  };

  searchInput?.addEventListener('input', applyFilter);
  typeSelect?.addEventListener('change', applyFilter);

  const fromSelect = document.getElementById('path-from') as HTMLSelectElement | null;
  const toSelect = document.getElementById('path-to') as HTMLSelectElement | null;
  const pathBtn = document.getElementById('path-find-btn');
  const pathResult = document.getElementById('path-result');

  pathBtn?.addEventListener('click', () => {
    if (!pathResult || !fromSelect || !toSelect) return;
    const start = fromSelect.value;
    const end = toSelect.value;
    if (!start || !end) {
      pathResult.innerHTML =
        '<p class="stats-muted">Select two people to search for a verified path.</p>';
      return;
    }
    const found = connectionPath(database.relationships, start, end);
    if (!found) {
      pathResult.innerHTML = '<p>No verified connection path links those two people yet.</p>';
      return;
    }
    if (found.edges.length === 0) {
      const person = byId.get(start);
      pathResult.innerHTML = `<p>${person ? personLink(person) : escapeHtml(start)} (0 hops).</p>`;
      return;
    }
    const items = found.edges
      .map((edge) => {
        const src = byId.get(edge.sourceId);
        const dst = byId.get(edge.targetId);
        const srcHtml = src ? personLink(src) : escapeHtml(edge.sourceId);
        const dstHtml = dst ? personLink(dst) : escapeHtml(edge.targetId);
        const sourceHref = safeHttpUrl(edge.sources[0]);
        const sourceLink = sourceHref
          ? ` · <a href="${escapeHtml(sourceHref)}" target="_blank" rel="noopener noreferrer">source</a>`
          : '';
        return `<li>${srcHtml} ${edgeArrow(edge)} ${dstHtml} <span class="stats-muted">(${escapeHtml(RELATIONSHIP_LABELS[edge.type])})</span>${sourceLink}</li>`;
      })
      .join('');
    pathResult.innerHTML = `<p><strong>${found.edges.length} hop${found.edges.length === 1 ? '' : 's'}:</strong></p><ol class="mentorship-lineage-list">${items}</ol>`;
  });
}

function renderLoading(): string {
  return `<main><article class="man-page stats-man-page">${runningHead()}<section class="man-section"><h1>Research Connections</h1><p class="stats-muted">Loading connections…</p></section></article></main>${renderAddFab(`${base}submit.html`)}`;
}

function renderError(message: string): string {
  return `<main><article class="man-page stats-man-page">${runningHead()}<section class="man-section name-section"><h1>Research Connections</h1></section>
    <section class="man-section"><h2>CONNECTIONS</h2><div class="stats-error-box" role="alert"><p class="error-title">Connections data is temporarily unavailable.</p><p class="error-detail">${escapeHtml(message)}</p><button type="button" id="retry-btn" class="retry-btn">Retry</button></div></section>${renderSeeAlso(base, 'connections')}</article></main>${renderAddFab(`${base}submit.html`)}`;
}

async function fetchJson<T>(path: string): Promise<T> {
  const response = await fetch(`${base}${path}${cacheBusterQuery()}`);
  if (!response.ok) throw new Error(`Failed to load ${path}: ${response.status}`);
  return response.json() as Promise<T>;
}

async function init(): Promise<void> {
  app.innerHTML = renderLoading();
  try {
    const [roster, database] = await Promise.all([
      fetchJson<Roster>('data.json'),
      fetchJson<RelationshipDatabase>('relationships.json'),
    ]);
    const byId = new Map(roster.map((person) => [person.id, person]));
    const edges: Edge[] = database.relationships
      .flatMap((relationship) => {
        const source = byId.get(relationship.sourceId);
        const target = byId.get(relationship.targetId);
        if (!source || !target) return [];
        const searchText = normalizeText(
          `${source.name} ${source.university} ${source.id} ${target.name} ${target.university} ${target.id} ${RELATIONSHIP_LABELS[relationship.type]}`,
        );
        return [{ relationship, source, target, searchText }];
      })
      .sort(
        (a, b) =>
          RELATIONSHIP_LABELS[a.relationship.type].localeCompare(
            RELATIONSHIP_LABELS[b.relationship.type],
          ) || a.source.name.localeCompare(b.source.name),
      );
    const connectedIds = new Set(edges.flatMap((e) => [e.source.id, e.target.id]));
    const connectedPeople = [...connectedIds]
      .map((id) => byId.get(id))
      .filter((p): p is RosterEntry => Boolean(p))
      .sort((a, b) => a.name.localeCompare(b.name));

    app.innerHTML = renderConnections(roster, database, edges, connectedPeople, byId);
    wireInteractions(byId, database, edges);
    if (document.activeElement === document.body) {
      document.querySelector<HTMLInputElement>('#network-search')?.focus({ preventScroll: true });
    }
  } catch (error) {
    app.innerHTML = renderError(error instanceof Error ? error.message : 'Unknown error');
    document.getElementById('retry-btn')?.addEventListener('click', () => void init());
  }
}

void init();
