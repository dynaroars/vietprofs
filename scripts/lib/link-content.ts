import { stripDiacritics } from '../../src/utils.ts';
import { stripHtml } from './utils.ts';

type ContentCheck = { warning?: string; unverifiable?: string };

const challenge =
  /<title[^>]*>\s*(?:just a moment|access denied|attention required|security verification|robot check|checking your browser)|request unsuccessful\.\s*incapsula incident|performing security verification|verify (?:that )?you are human|anti-ddos flood protection/i;
const missing =
  /<(title|h1)\b[^>]*>[^<]*(?:\b404\b|not found|does not exist|page non trouvée|fehlerseite)[^<]*<\/(?:title|h1)>/i;

// Restrict placeholders to headings. Research on outages or a site-wide
// maintenance notice in a footer should not disqualify a faculty bio.
function placeholder(html: string): ContentCheck | undefined {
  for (const match of html.matchAll(/<(title|h1)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
    const heading = stripHtml(match[2]);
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
  if (!/[\p{L}\p{N}]/u.test(text)) return { unverifiable: 'Empty HTML or JavaScript shell' };
  if (
    /this page could not be found|the requested URL was not found|profile no longer available|employee not found|faculty member not found|resource you are looking for has been removed/i.test(
      text,
    )
  )
    return { warning: 'Possible soft 404 in page text' };
  if (profileName && !mentionsName(text, profileName))
    return { warning: 'Full name not located together in page text. Check the profile manually.' };
  return {};
}
