import { stripDiacritics } from '../../src/utils.ts';
import { stripHtml } from './utils.ts';

export const emptyProfile = 'Empty HTML or JavaScript shell';

export type ContentCheck = { warning?: string; unverifiable?: string };

const challenge =
  /<title[^>]*>\s*(?:just a moment|access denied|attention required|security verification|robot check|radware captcha page|checking your browser)|request unsuccessful\.\s*incapsula incident|performing security verification|verify (?:that )?you are human|anti-ddos flood protection/i;
const missing =
  /<(title|h1)\b[^>]*>[^<]*(?:\b404\b|not found|does not exist|page non trouvée|fehlerseite)[^<]*<\/(?:title|h1)>/i;

// Restrict placeholders to headings. Research on outages or a site-wide
// maintenance notice in a footer should not disqualify a faculty bio.
function placeholder(html: string): ContentCheck | undefined {
  for (const match of html.matchAll(/<(title|h[12])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
    const heading = stripHtml(match[2]);
    if (
      /^(?:crowdsec challenge|making sure you(?:['’]|&#39;|&apos;)re not a bot!?|the request\s*\/\s*response that are contrary to the web firewall security policies have been blocked\.?)$/i.test(
        heading,
      )
    )
      return { unverifiable: 'Access challenge' };
    if (match[1].toLowerCase() === 'h2') continue;
    if (
      /^(?:service outage|(?:web)?site (?:is )?(?:temporarily unavailable|under maintenance)|scheduled maintenance)(?:$|\s+[|–—-]\s)/i.test(
        heading,
      ) ||
      /^site\b.{0,80}\ben maintenance$/i.test(heading)
    )
      return { unverifiable: 'Temporary outage or maintenance' };
    if (
      /(?:^|\s+[|–—-]\s+)(?:website expired|this domain is (?:for sale|parked)|domain expired)(?:[.!]|$)/i.test(
        heading,
      )
    )
      return { warning: 'Possible expired or parked domain' };
  }
  return undefined;
}

function words(value: string) {
  return (
    stripDiacritics(value)
      .toLowerCase()
      .match(/[\p{L}]+/gu) ?? []
  );
}

// A nearby full name is only a screening signal. A person with the same name can still
// have the wrong affiliation, and the presence of the name says nothing about their rank.
function mentionsName(text: string, name: string) {
  const tokens = words(name.split(' - ')[0]).filter((t) => t.length > 1);
  if (tokens.length < 2) return false;
  const expected = [...tokens].sort().join(' ');
  for (const block of text.split('|')) {
    const parts = words(block).filter((t) => t.length > 1);
    for (let i = 0; i <= parts.length - tokens.length; i++) {
      if (!tokens.includes(parts[i])) continue;
      if (
        parts
          .slice(i, i + tokens.length)
          .sort()
          .join(' ') === expected
      )
        return true;
    }
  }
  return false;
}

export function inspectHtml(html: string, profileName?: string): ContentCheck {
  const visible = html.replace(
    /<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    ' ',
  );
  if (challenge.test(visible)) return { unverifiable: 'Access challenge' };
  const status = placeholder(visible);
  if (status) return status;
  if (missing.test(visible)) return { warning: 'Possible soft 404 in page title or heading' };
  // A populated page title can mask an empty app root. Require some body text.
  const text = stripHtml(
    visible
      .replace(/<(head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<\/?(?:h[1-6]|tr|li|article|p|br)\b[^>]*>/gi, ' | '),
  ).replace(/&#(x[\da-f]+|\d+);/gi, (_, digits: string) => {
    const code = digits.toLowerCase().startsWith('x')
      ? Number.parseInt(digits.slice(1), 16)
      : Number(digits);
    return code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  });
  // Discovery portals include a legacy browser fallback even when the
  // profile itself needs JavaScript. Ignore it only when it is the entire body.
  if (
    !/[\p{L}\p{N}]/u.test(text) ||
    /^[ |]*browser not supported[ |]+your browser \(internet explorer or other legacy browser\) is not supported by this application\.?[ |]*$/i.test(
      text,
    )
  )
    return { unverifiable: emptyProfile };
  if (
    /this page could not be found|the requested URL was not found|profile no longer available|the staff profile you are trying to view does not exist|employee not found|faculty member not found|resource you are looking for has been removed/i.test(
      text,
    )
  )
    return { warning: 'Possible soft 404 in page text' };
  // Profiles RNS can retain the person's name in an h2 above an empty
  // profile panel. A title and a site footer alone cannot verify a role.
  if (
    profileName &&
    /\bid=["']profilesMainRow["']/i.test(visible) &&
    /\bitemtype=["']https?:\/\/schema\.org\/Person["']/i.test(visible) &&
    /<div\b[^>]*\sclass=["']panelMain["'][^>]*>\s*<\/div\s*>/i.test(visible)
  )
    return { warning: 'Empty Profiles RNS panel. Check the current appointment manually.' };
  if (profileName && !mentionsName(text, profileName))
    return { warning: 'Full name not located together in page text. Check the profile manually.' };
  return {};
}

// A search index can still contain the person's full name in a filter or
// result. Check whether a redirect lost the individual profile, independently
// of the HTML name check. Avoid including private query values in the report.
export function redirectWarning(from: string, to: string, field: string): string | undefined {
  if (!to || from === to) return;
  try {
    const start = new URL(from);
    const end = new URL(to);
    const path = (u: URL) => u.pathname.replace(/\/+$/, '') || '/';
    const original = path(start);
    const destination = path(end);
    // A login wall can return HTTP 200 and repeat a profile name or URL.
    // Report only the host, never an identity hint or continuation token.
    if (
      end.hostname === 'accounts.google.com' ||
      end.hostname === 'login.microsoftonline.com' ||
      end.hostname === 'login.live.com'
    )
      return `Redirected to a sign-in page (${end.hostname}). Check public access manually.`;
    // Session, locale and tracking parameters do not identify a person.
    // A search term can reappear in the results without opening a profile.
    const search = /\/(?:search|search-results)(?:\.(?:html?|php|aspx?))?$/i.test(destination);
    const identifyingQuery = (u: URL) =>
      [...u.searchParams].some(([key, value]) => {
        // Miami names an individual directory path in up. Uppsala uses a
        // staff number in query. Neither a generic search nor a blank key
        // establishes that the redirect retained an individual profile.
        if (key === 'up')
          return /\/directory$/i.test(path(u)) && /^\/directory\/[\w-][\w.-]*\/?$/.test(value);
        if (key === 'query') return /\/staff$/i.test(path(u)) && /^N\d{2}-\d{4}$/.test(value);
        return (
          (!search || key.toLowerCase() !== 'q') &&
          /^(?:(?:user|person|profile|staff|faculty|member|author|expert|res|researcher)(?:[_-]?(?:id|name))?|id|uid|pid|slug|name|q)$/i.test(
            key,
          ) &&
          value.trim()
        );
      });
    if (identifyingQuery(end)) return;
    const lostQuery = identifyingQuery(start);
    if (original.toLowerCase() === destination.toLowerCase() && !lostQuery) return;
    if (original === '/' && !lostQuery && !search) return;

    const root = /^\/(?:faculty|people|directory)?$/i.test(destination);
    const directory =
      search ||
      /\/(?:people|faculty|directory|staff|researchers|experts|profiles|faculty-directory|staff-directory)(?:\.(?:html?|php|aspx?))?$/i.test(
        destination,
      );
    if ((root && (original.length > 5 || lostQuery)) || (field === 'profileUrl' && directory)) {
      return `Redirected to a directory root or search page (${end.hostname}${destination}). Check manually.`;
    }
  } catch {
    // Malformed source URLs are handled by the URL validator.
  }
  return undefined;
}
