import { stripDiacritics } from '../../src/utils.ts';
import { isVietnameseInstitution } from '../../src/alma-mater.ts';
import type { Roster, RosterEntry } from '../../src/data.ts';

export const schools = [
  'undergradInstitution',
  'msInstitution',
  'phdInstitution',
  'mdInstitution',
  'postdocInstitution',
] as const;
export const active = (p: RosterEntry) => p.track !== 'Emeritus' && p.track !== 'Deceased';

// Spot translated university labels for manual review. Preserve the whole campus name
// and its word order. Even an exact match here is insufficient to combine two counts.
function universityLabel(name: string) {
  const english = /^university of (.+)$|^(.+) university$/.exec(name);
  if (english) return { english: true, place: english[1] ?? english[2] };
  const local =
    /^(?:universite (?:de |d )?|universitat |universita (?:degli studi )?di |universidad de )(.+)$|^(.+) (?:universite|universitat)$/.exec(
      name,
    );
  return local ? { english: false, place: local[1] ?? local[2] } : undefined;
}

// Compare distinct people with the former degree-mention threshold.
// People with several degrees at one school count once. Keep the original counts for comparison.
export function feederAudit(rows: Roster) {
  const key = (s: string) =>
    s
      .toLowerCase()
      .replace(/^the\s+/, '')
      .replace(/\s+at\s+/g, ' ')
      .replace(/,/g, '')
      .trim();
  const groups = new Map<
    string,
    { institution: string; mentions: number; people: number; employed: number; active: number }
  >();
  function group(name: string) {
    const k = key(name);
    let g = groups.get(k);
    if (!g) {
      g = { institution: name, mentions: 0, people: 0, employed: 0, active: 0 };
      groups.set(k, g);
    }
    return g;
  }
  for (const p of rows) {
    const employer = group(p.university);
    if (!employer.employed) employer.institution = p.university;
    employer.employed++;
    if (active(p)) employer.active++;
    const seen = new Set<ReturnType<typeof group>>();
    for (const k of schools) {
      const s = p[k];
      if (!s || isVietnameseInstitution(s)) continue;
      const g = group(s);
      g.mentions++;
      if (!seen.has(g)) g.people++;
      seen.add(g);
    }
  }
  const all = [...groups.values()];
  const original = all.filter((g) => g.mentions >= 5 && g.employed <= 2);
  const targets = all
    .filter((g) => g.people >= 5 && g.active <= 2)
    .sort((a, b) => b.people - a.people || a.institution.localeCompare(b.institution));
  // A campus or department suffix can hide an employer. Surface possible variants for review
  // without merging distinct campuses or altering historical gap counts.
  const fold = (s: string) =>
    stripDiacritics(key(s))
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const employers = all
    .filter((g) => g.active > 0)
    .map((g) => {
      const label = fold(g.institution);
      return { g, label, local: universityLabel(label) };
    });
  const possibleVariants = targets.flatMap((target) => {
    const name = fold(target.institution);
    const training = universityLabel(name);
    return employers
      .filter(({ g, label, local }) => {
        if (target === g || !label || !name) return false;
        if (label === name) return true;
        if (
          training &&
          local &&
          training.english !== local.english &&
          training.place === local.place
        )
          return true;
        const [short, long] = label.length < name.length ? [label, name] : [name, label];
        return short.split(' ').length >= 3 && long.startsWith(`${short} `);
      })
      .map(({ g }) => ({
        institution: target.institution,
        employer: g.institution,
        active: g.active,
      }));
  });
  return {
    possibleVariants,
    originalCount: original.length,
    belowFivePeople: original.filter((g) => g.people < 5).length,
    addedByActiveFilter: targets.filter((g) => g.employed > 2).length,
    targets,
  };
}

// Advance one batch every Monday UTC. Wrap within a batch without repeating an item.
export function weeklySlice<T>(items: readonly T[], limit: number, now = Date.now()): T[] {
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new Error('Expected a positive integer limit');
  if (!items.length) return [];
  const count = Math.min(limit, items.length);
  const week = Math.floor((now / 86400000 + 3) / 7);
  return Array.from({ length: count }, (_, i) => items[(week * count + i) % items.length]);
}

// The last seed ID is usable across reorders and even after its own retirement.
// Without an explicit cursor, advance one batch each UTC week (Monday start).
export function selectSeeds(rows: Roster, limit: number, after?: string, now = Date.now()): Roster {
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new Error('Expected a positive integer limit');
  if (after !== undefined && !/^vp-\d{4,}$/.test(after))
    throw new Error('Expected --after=vp-####');
  const ordered = [...rows].sort((a, b) => Number(a.id.slice(3)) - Number(b.id.slice(3)));
  if (!ordered.length) return [];
  const count = Math.min(limit, 30, ordered.length);
  if (after === undefined) return weeklySlice(ordered, count, now);
  const start = Math.max(
    0,
    ordered.findIndex((p) => Number(p.id.slice(3)) > Number(after.slice(3))),
  );
  return Array.from({ length: count }, (_, i) => ordered[(start + i) % ordered.length]);
}

const LINK_WORDS =
  /\b(people|members?|team|students?|alumni|placements?|group|lab|former|graduates?|advisees?|mentees?|collaborators?|thanh vien)\b/i;

export function peopleLinks(html: string, base: string): string[] {
  const home = new URL(base);
  home.hash = '';
  const links = new Map<string, number>();
  const visible = html.replace(
    /<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    ' ',
  );
  for (const m of visible.matchAll(
    /<a\b[^>]*?\shref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const url = URL.parse(m[1].replace(/&amp;/g, '&'), home);
    if (
      !url ||
      url.host !== home.host ||
      !/^https?:$/.test(url.protocol) ||
      url.username ||
      url.password
    )
      continue;
    url.hash = '';
    if (url.href === home.href) continue;
    const label = stripDiacritics(m[2].replace(/<[^>]+>/g, ' '));
    const words = `${label} ${url.pathname.split('/').filter(Boolean).at(-1) ?? ''}`;
    if (!LINK_WORDS.test(words)) continue;
    const priority = /\b(alumni|former|graduates?|placements?)\b/i.test(words) ? 0 : 1;
    links.set(url.href, Math.min(priority, links.get(url.href) ?? 1));
  }
  return [...links]
    .sort((a, b) => a[1] - b[1])
    .slice(0, 6)
    .map(([url]) => url);
}
