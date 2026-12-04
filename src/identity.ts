// Person-identity helpers shared by the roster validator and the dedup tool
// (scripts/find-roster-matches.ts). They decide when two records are probably the same person.
import { stripDiacritics } from './utils.ts';

export function nameTokens(name: string): string[] {
  const tokens = stripDiacritics(name.split(' - ')[0])
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((token) => token.length > 1);
  return [...new Set(tokens)];
}

export function identityKey(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (
      /^scholar\.google\./.test(host) &&
      parsed.pathname.toLowerCase().replace(/\/+$/, '') === '/citations'
    ) {
      const user = parsed.searchParams.get('user');
      if (user && /^[\w-]+$/.test(user)) return `scholar:${user}`;
    }
    if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) {
      const match = parsed.pathname.match(/^\/in\/([^/]+)/i);
      if (match) {
        let handle = match[1];
        try {
          handle = decodeURIComponent(handle);
        } catch {
          // Keep raw handle when a malformed percent-escape is present.
        }
        return `linkedin:${handle.toLowerCase()}`;
      }
    }
    const base = `${host}${parsed.pathname.toLowerCase()}`
      .replace(/\/(index\.html?|home)?$/, '')
      .replace(/\/+$/, '');
    const query = parsed.search.slice(1).toLowerCase();
    return query ? `${base}?${query}` : base;
  } catch {
    const [path, query = ''] = url
      .toLowerCase()
      .replace(/^https?:\/\/(www\.)?/, '')
      .replace(/#.*$/, '')
      .split('?');
    const base = path.replace(/\/(index\.html?|home)?$/, '').replace(/\/+$/, '');
    return query ? `${base}?${query}` : base;
  }
}

// Same person unless ruled out: identical token sets, or one name's tokens contain the other's
// surname plus at least one given-name token ("Tin Nguyen" vs "Tin Chi Nguyen"). Identical sets
// cover repeated-surname names that reduce to one token ("Nguyen Nguyen" vs "Nguyen P. Nguyen").
export function namesMatch(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return false;
  if (a.length === b.length && a.every((token) => b.includes(token))) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 2 && short.every((token) => long.includes(token));
}
