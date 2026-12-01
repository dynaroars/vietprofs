import type { Roster } from './data.ts';
export interface CompletenessMetric {
  key: string;
  label: string;
  count: number;
  total: number;
  percentage: number;
  description: string;
}

export interface DerivedRosterStats {
  total: number;
  completeness: CompletenessMetric[];
  recentUpdatesCount: {
    last7Days: number;
    last30Days: number;
    last90Days: number;
  };
}

export function computeCompleteness(roster: Roster): CompletenessMetric[] {
  const total = roster.length;
  if (total === 0) return [];

  const metrics: Array<{
    key: string;
    label: string;
    count: number;
    description: string;
    has: (p: Roster[number]) => boolean;
  }> = [
    {
      key: 'profileUrl',
      label: 'Official Profile Links',
      count: 0,
      description: 'People with an official university, institute, or organization profile page.',
      has: (p) => Boolean(p.profileUrl),
    },
    {
      key: 'portrait',
      label: 'Portraits & Headshots',
      count: 0,
      description: 'Profiles with verified, locally archived WebP portraits.',
      has: (p) => Boolean(p.portrait),
    },
    {
      key: 'phdInstitution',
      label: 'Doctoral (PhD) Institutions',
      count: 0,
      description: 'Entries with verified doctoral alma mater information.',
      has: (p) => Boolean(p.phdInstitution),
    },
    {
      key: 'undergradInstitution',
      label: 'Undergraduate Institutions',
      count: 0,
      description: 'Entries with verified bachelor/undergraduate degree origins.',
      has: (p) => Boolean(p.undergradInstitution),
    },
    {
      key: 'vietnameseName',
      label: 'Vietnamese Native Names',
      count: 0,
      description: 'Records with authoritative Vietnamese diacritics and naming.',
      has: (p) => Boolean(p.vietnameseName),
    },
    {
      key: 'researchAreas',
      label: 'Research Areas & Keywords',
      count: 0,
      description: 'People with indexed research tags and topic areas.',
      has: (p) => Array.isArray(p.researchAreas) && p.researchAreas.length > 0,
    },
    {
      key: 'scholarUrl',
      label: 'Google Scholar Citations',
      count: 0,
      description: 'Validated Google Scholar citation profiles.',
      has: (p) => Boolean(p.scholarUrl),
    },
    {
      key: 'linkedinUrl',
      label: 'LinkedIn Profiles',
      count: 0,
      description: 'Validated professional LinkedIn profiles.',
      has: (p) => Boolean(p.linkedinUrl),
    },
  ];

  for (const person of roster) {
    for (const m of metrics) {
      if (m.has(person)) m.count += 1;
    }
  }

  return metrics.map(({ key, label, count, description }) => ({
    key,
    label,
    count,
    total,
    percentage: Math.round((count / total) * 1000) / 10,
    description,
  }));
}

export function computeRecentUpdates(roster: Roster, now = new Date()) {
  const nowMs = now.getTime();
  const day7Ms = 7 * 24 * 60 * 60 * 1000;
  const day30Ms = 30 * 24 * 60 * 60 * 1000;
  const day90Ms = 90 * 24 * 60 * 60 * 1000;

  let last7Days = 0;
  let last30Days = 0;
  let last90Days = 0;

  for (const person of roster) {
    if (!person.lastUpdatedAt) continue;
    const updateMs = new Date(person.lastUpdatedAt).getTime();
    if (Number.isNaN(updateMs)) continue;
    const diff = nowMs - updateMs;
    if (diff < 0) continue;
    if (diff <= day7Ms) last7Days += 1;
    if (diff <= day30Ms) last30Days += 1;
    if (diff <= day90Ms) last90Days += 1;
  }

  return { last7Days, last30Days, last90Days };
}

export function deriveRosterStats(roster: Roster): DerivedRosterStats {
  return {
    total: roster.length,
    completeness: computeCompleteness(roster),
    recentUpdatesCount: computeRecentUpdates(roster),
  };
}
