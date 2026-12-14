import type { Roster } from './data.ts';
import { UTC_TIMESTAMP_PATTERN } from './roster-constants.ts';

export const RELATIONSHIP_TYPES = [
  'doctoral-advisor',
  'masters-advisor',
  'undergraduate-advisor',
  'postdoctoral-mentor',
  'coauthor',
  'grant-collaborator',
  'patent-coinventor',
] as const;

export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export interface RelationshipMeta {
  label: string;
  directional: boolean;
  minWorks?: number;
}

// Single source of truth for relationship labels, directionality, and symmetric evidence thresholds.
// Symmetric types carry a `works` array of shared evidence items (papers, NSF awards, patents)
// and are stored with sourceId/targetId in ascending lexical order.
export const RELATIONSHIP_META: Record<RelationshipType, RelationshipMeta> = {
  'doctoral-advisor': { label: 'Doctoral advisor', directional: true },
  'masters-advisor': { label: "Master's advisor", directional: true },
  'undergraduate-advisor': { label: 'Undergraduate thesis advisor', directional: true },
  'postdoctoral-mentor': { label: 'Postdoctoral mentor', directional: true },
  coauthor: { label: 'Coauthor', directional: false, minWorks: 2 },
  'grant-collaborator': { label: 'Grant collaborator', directional: false, minWorks: 1 },
  'patent-coinventor': { label: 'Patent co-inventor', directional: false, minWorks: 1 },
};

export const RELATIONSHIP_LABELS: Record<RelationshipType, string> = Object.fromEntries(
  RELATIONSHIP_TYPES.map((type) => [type, RELATIONSHIP_META[type].label]),
) as Record<RelationshipType, string>;

export const SYMMETRIC_TYPE_MIN_WORKS: Partial<Record<RelationshipType, number>> =
  Object.fromEntries(
    RELATIONSHIP_TYPES.filter((type) => RELATIONSHIP_META[type].minWorks !== undefined).map(
      (type) => [type, RELATIONSHIP_META[type].minWorks],
    ),
  );

export function isDirectionalRelationship(type: RelationshipType): boolean {
  return RELATIONSHIP_META[type].directional;
}

export interface RelationshipWork {
  identifier: string;
  title: string;
  date: string;
  url: string;
}

export interface AcademicRelationship {
  id: string;
  type: RelationshipType;
  sourceId: string;
  targetId: string;
  sources: string[];
  evidence: string;
  works: RelationshipWork[];
  verifiedAt: string;
  direct: boolean;
  notes: string;
}

// The other person's role in a connection: `mentor` (they advised the roster member), `mentee`
// (the roster member advised them), or `peer` for the symmetric types.
export const CONNECTION_ROLES = ['mentor', 'mentee', 'peer'] as const;
export type ConnectionRole = (typeof CONNECTION_ROLES)[number];

export interface RelationshipDatabase {
  version: 1;
  updatedAt: string;
  relationships: AcademicRelationship[];
}

export interface PersonConnection {
  relationship: AcademicRelationship;
  otherId: string;
  label: string;
}

const DATE_PATTERN = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

function isValidPartialDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  if (!match[2]) return true;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return false;
  if (!match[3]) return true;
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}
const RELATIONSHIP_KEYS = new Set([
  'id',
  'type',
  'sourceId',
  'targetId',
  'sources',
  'evidence',
  'works',
  'verifiedAt',
  'direct',
  'notes',
]);
const WORK_KEYS = new Set(['identifier', 'title', 'date', 'url']);
const DATABASE_KEYS = new Set(['version', 'updatedAt', 'relationships']);
function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('https://')) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function isCanonicalTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !UTC_TIMESTAMP_PATTERN.test(value)) return false;
  const parsed = new Date(value);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString() === value;
}

export function relationshipId(type: RelationshipType, sourceId: string, targetId: string): string {
  return `rel-${type}-${sourceId}-${targetId}`;
}

export function validateRelationshipDatabase(
  value: unknown,
  roster: Pick<Roster[number], 'id'>[],
  now = Date.now(),
): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return ['database must be an object'];
  const database = value as Partial<RelationshipDatabase>;
  for (const key of Object.keys(value)) {
    if (!DATABASE_KEYS.has(key)) errors.push(`database has unsupported field ${key}`);
  }
  if (database.version !== 1) errors.push('version must be 1');
  if (!isCanonicalTimestamp(database.updatedAt))
    errors.push('updatedAt must be a canonical UTC ISO timestamp');
  else if (new Date(database.updatedAt).valueOf() > now)
    errors.push('updatedAt must not be in the future');
  if (!Array.isArray(database.relationships)) return [...errors, 'relationships must be an array'];

  const rosterIds = new Set(roster.map((person) => person.id));
  const recordIds = new Set<string>();
  const edgeKeys = new Set<string>();
  for (const [index, raw] of database.relationships.entries()) {
    const label = `relationship ${index + 1}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      errors.push(`${label} must be an object`);
      continue;
    }
    const relationship = raw as Partial<AcademicRelationship>;
    for (const key of Object.keys(raw)) {
      if (!RELATIONSHIP_KEYS.has(key)) errors.push(`${label} has unsupported field ${key}`);
    }
    if (!RELATIONSHIP_TYPES.includes(relationship.type as RelationshipType)) {
      errors.push(`${label} has invalid type`);
      continue;
    }
    const type = relationship.type as RelationshipType;
    if (!rosterIds.has(relationship.sourceId ?? ''))
      errors.push(`${label} has unknown sourceId ${relationship.sourceId}`);
    if (!rosterIds.has(relationship.targetId ?? ''))
      errors.push(`${label} has unknown targetId ${relationship.targetId}`);
    if (relationship.sourceId === relationship.targetId)
      errors.push(`${label} must connect two different people`);
    if (
      type in SYMMETRIC_TYPE_MIN_WORKS &&
      String(relationship.sourceId ?? '') >= String(relationship.targetId ?? '')
    ) {
      errors.push(`${label} ${type} IDs must be in ascending lexical order`);
    }
    const expectedId = relationshipId(
      type,
      relationship.sourceId ?? '',
      relationship.targetId ?? '',
    );
    if (relationship.id !== expectedId) errors.push(`${label} id must be ${expectedId}`);
    if (typeof relationship.id === 'string') {
      if (recordIds.has(relationship.id)) errors.push(`${label} duplicates id ${relationship.id}`);
      recordIds.add(relationship.id);
    }
    const edgeKey = `${type}|${relationship.sourceId}|${relationship.targetId}`;
    if (edgeKeys.has(edgeKey)) errors.push(`${label} duplicates an existing edge`);
    edgeKeys.add(edgeKey);

    const sources = relationship.sources;
    if (!Array.isArray(sources) || sources.length === 0) {
      errors.push(`${label} sources must contain at least one HTTPS URL`);
    } else {
      for (const [position, source] of sources.entries()) {
        if (!isHttpsUrl(source))
          errors.push(`${label} source ${position + 1} must be an HTTPS URL`);
      }
      if (new Set(sources).size !== sources.length)
        errors.push(`${label} sources must not contain duplicates`);
    }
    if (typeof relationship.evidence !== 'string' || !relationship.evidence.trim())
      errors.push(`${label} must include evidence`);
    if (!isCanonicalTimestamp(relationship.verifiedAt))
      errors.push(`${label} verifiedAt must be a canonical UTC ISO timestamp`);
    else if (new Date(relationship.verifiedAt).valueOf() > now)
      errors.push(`${label} verifiedAt must not be in the future`);
    if (typeof relationship.direct !== 'boolean') errors.push(`${label} direct must be a boolean`);
    if (typeof relationship.notes !== 'string') errors.push(`${label} notes must be a string`);

    if (!Array.isArray(relationship.works)) {
      errors.push(`${label} works must be an array`);
      continue;
    }
    const minWorks = SYMMETRIC_TYPE_MIN_WORKS[type];
    if (minWorks !== undefined && relationship.works.length < minWorks) {
      errors.push(
        `${label} ${type} records require at least ${minWorks} work${minWorks === 1 ? '' : 's'}`,
      );
    }
    if (minWorks === undefined && relationship.works.length !== 0)
      errors.push(`${label} mentorship records must have an empty works array`);
    const workIdentifiers = new Set<string>();
    for (const [workIndex, rawWork] of relationship.works.entries()) {
      const workLabel = `${label} work ${workIndex + 1}`;
      if (!rawWork || typeof rawWork !== 'object' || Array.isArray(rawWork)) {
        errors.push(`${workLabel} must be an object`);
        continue;
      }
      for (const key of Object.keys(rawWork)) {
        if (!WORK_KEYS.has(key)) errors.push(`${workLabel} has unsupported field ${key}`);
      }
      const work = rawWork as Partial<RelationshipWork>;
      if (typeof work.identifier !== 'string' || !work.identifier.trim())
        errors.push(`${workLabel} must include an identifier`);
      else if (workIdentifiers.has(work.identifier))
        errors.push(`${workLabel} duplicates identifier ${work.identifier}`);
      else workIdentifiers.add(work.identifier);
      if (typeof work.title !== 'string' || !work.title.trim())
        errors.push(`${workLabel} must include a title`);
      if (!isValidPartialDate(work.date))
        errors.push(`${workLabel} date must be YYYY, YYYY-MM, or YYYY-MM-DD`);
      if (!isHttpsUrl(work.url)) errors.push(`${workLabel} url must use HTTPS`);
    }
  }
  if (isCanonicalTimestamp(database.updatedAt)) {
    const updatedAt = new Date(database.updatedAt).valueOf();
    const newestVerification = database.relationships.reduce((newest, relationship) => {
      if (!isCanonicalTimestamp(relationship?.verifiedAt)) return newest;
      return Math.max(newest, new Date(relationship.verifiedAt).valueOf());
    }, 0);
    if (updatedAt < newestVerification)
      errors.push('updatedAt must not precede the newest relationship verification');
  }
  return errors;
}

// The label describes the *other* person's role relative to the roster member.
export function connectionLabel(
  type: RelationshipType,
  otherRole: ConnectionRole,
  workCount: number,
): string {
  const mentor = otherRole === 'mentor';
  switch (type) {
    case 'doctoral-advisor':
      return mentor ? 'Doctoral advisor' : 'Doctoral advisee';
    case 'masters-advisor':
      return mentor ? "Master's advisor" : "Master's advisee";
    case 'undergraduate-advisor':
      return mentor ? 'Undergraduate thesis advisor' : 'Undergraduate advisee';
    case 'postdoctoral-mentor':
      return mentor ? 'Postdoctoral mentor' : 'Postdoctoral mentee';
    case 'grant-collaborator':
      return `Grant collaborator · ${workCount} shared award${workCount === 1 ? '' : 's'}`;
    case 'patent-coinventor':
      return `Patent co-inventor · ${workCount} shared patent${workCount === 1 ? '' : 's'}`;
    default:
      return `Coauthor · ${workCount} shared works`;
  }
}

export function connectionsFor(
  personId: string,
  database: RelationshipDatabase,
): PersonConnection[] {
  return database.relationships.flatMap((relationship) => {
    if (relationship.sourceId !== personId && relationship.targetId !== personId) return [];
    const isSource = relationship.sourceId === personId;
    const symmetric = relationship.type in SYMMETRIC_TYPE_MIN_WORKS;
    // sourceId is the mentor in directional types, so the other person is the mentee.
    const label = connectionLabel(
      relationship.type,
      symmetric ? 'peer' : isSource ? 'mentee' : 'mentor',
      relationship.works.length,
    );
    return [
      {
        relationship,
        otherId: isSource ? relationship.targetId : relationship.sourceId,
        label,
      },
    ];
  });
}

/** Shortest path between two people across recorded relationships (traversing edges undirected). */
export function connectionPath(
  edges: AcademicRelationship[],
  start: string,
  end: string,
): { ids: string[]; edges: AcademicRelationship[] } | null {
  if (start === end) return { ids: [start], edges: [] };
  const adjacency = new Map<string, { id: string; edge: AcademicRelationship }[]>();
  for (const edge of edges) {
    for (const [a, b] of [
      [edge.sourceId, edge.targetId],
      [edge.targetId, edge.sourceId],
    ]) {
      const list = adjacency.get(a);
      if (list) list.push({ id: b, edge });
      else adjacency.set(a, [{ id: b, edge }]);
    }
  }
  const queue = [start];
  const previous = new Map<string, { id: string; edge: AcademicRelationship }>();
  const seen = new Set(queue);
  for (let index = 0; index < queue.length; index++) {
    for (const next of adjacency.get(queue[index]) ?? []) {
      if (seen.has(next.id)) continue;
      seen.add(next.id);
      previous.set(next.id, { id: queue[index], edge: next.edge });
      if (next.id === end) {
        const ids = [end];
        const path: AcademicRelationship[] = [];
        let id = end;
        while (id !== start) {
          const step = previous.get(id)!;
          path.unshift(step.edge);
          ids.unshift(step.id);
          id = step.id;
        }
        return { ids, edges: path };
      }
      queue.push(next.id);
    }
  }
  return null;
}

export interface MentorSummary {
  id: string;
  count: number;
  types: AcademicRelationship['type'][];
}

export interface MentorshipLineageChain {
  ids: string[];
  edges: AcademicRelationship[];
}

export interface MentorshipAnalysis {
  mentorshipEdgeCount: number;
  mentorCount: number;
  menteeCount: number;
  maxGenerations: number;
  topMentors: MentorSummary[];
  multiGenChains: MentorshipLineageChain[];
}

/** Summarizes verified advisor/mentor edges: top mentors and multi-generational chains (3+ people). */
export function analyzeMentorshipLineages(edges: AcademicRelationship[]): MentorshipAnalysis {
  const mentorshipEdges = edges.filter((edge) => isDirectionalRelationship(edge.type));
  if (!mentorshipEdges.length) {
    return {
      mentorshipEdgeCount: 0,
      mentorCount: 0,
      menteeCount: 0,
      maxGenerations: 0,
      topMentors: [],
      multiGenChains: [],
    };
  }

  const mentors = new Map<
    string,
    { mentees: Set<string>; types: Set<AcademicRelationship['type']> }
  >();
  const mentees = new Set<string>();
  const outgoing = new Map<string, AcademicRelationship[]>();
  const incomingCount = new Map<string, number>();

  for (const edge of mentorshipEdges) {
    mentees.add(edge.targetId);
    let m = mentors.get(edge.sourceId);
    if (!m) {
      m = { mentees: new Set(), types: new Set() };
      mentors.set(edge.sourceId, m);
    }
    m.mentees.add(edge.targetId);
    m.types.add(edge.type);

    const list = outgoing.get(edge.sourceId);
    if (!list) {
      outgoing.set(edge.sourceId, [edge]);
      incomingCount.set(edge.targetId, (incomingCount.get(edge.targetId) ?? 0) + 1);
    } else if (!list.some((existing) => existing.targetId === edge.targetId)) {
      list.push(edge);
      incomingCount.set(edge.targetId, (incomingCount.get(edge.targetId) ?? 0) + 1);
    }
  }

  const topMentors: MentorSummary[] = [...mentors.entries()]
    .map(([id, info]) => ({
      id,
      count: info.mentees.size,
      types: [...info.types].sort(),
    }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));

  const roots = [...outgoing.keys()].filter((id) => (incomingCount.get(id) ?? 0) === 0).sort();
  const chains: MentorshipLineageChain[] = [];
  let maxEdgeDepth = 1;

  function dfs(
    current: string,
    pathIds: string[],
    visited: Set<string>,
    pathEdges: AcademicRelationship[],
  ): void {
    const nextEdges = (outgoing.get(current) ?? []).filter((e) => !visited.has(e.targetId));
    if (!nextEdges.length) {
      if (pathEdges.length > maxEdgeDepth) maxEdgeDepth = pathEdges.length;
      if (pathEdges.length >= 2) chains.push({ ids: [...pathIds], edges: [...pathEdges] });
      return;
    }
    for (const edge of nextEdges) {
      pathIds.push(edge.targetId);
      visited.add(edge.targetId);
      pathEdges.push(edge);
      dfs(edge.targetId, pathIds, visited, pathEdges);
      pathIds.pop();
      visited.delete(edge.targetId);
      pathEdges.pop();
    }
  }

  for (const root of roots) dfs(root, [root], new Set([root]), []);

  chains.sort(
    (a, b) => b.ids.length - a.ids.length || a.ids.join('->').localeCompare(b.ids.join('->')),
  );

  return {
    mentorshipEdgeCount: mentorshipEdges.length,
    mentorCount: mentors.size,
    menteeCount: mentees.size,
    maxGenerations: maxEdgeDepth + 1,
    topMentors,
    multiGenChains: chains,
  };
}
