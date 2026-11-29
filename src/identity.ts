// Person-identity helpers shared by the roster validator and the dedup tool
// (scripts/find-roster-matches.ts). They decide when two records are probably the same person.

export function nameTokens(name: string): string[] {
  const tokens = name
    .split(' - ')[0]
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((token) => token.length > 1);
  return [...new Set(tokens)];
}

export function identityKey(url: string): string {
  const scholar = url.match(/scholar\.google\.[^/]+\/citations\?(?:.*&)?user=([\w-]+)/i);
  if (scholar) return `scholar:${scholar[1]}`;
  const linkedin = url.match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (linkedin) {
    let handle = linkedin[1];
    try {
      handle = decodeURIComponent(handle);
    } catch {
      // Keep raw handle when a malformed percent-escape is present.
    }
    return `linkedin:${handle.toLowerCase()}`;
  }
  const [path, query = ''] = url
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/#.*$/, '')
    .split('?');
  const base = path.replace(/\/(index\.html?|home)?$/, '').replace(/\/+$/, '');
  return query ? `${base}?${query}` : base;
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
