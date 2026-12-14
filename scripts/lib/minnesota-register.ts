// A program register contains many graduates. Bind every name, year and role
// to the quoted row. Do not search the flattened table for nearby names.
import { nameTokens, namesMatch } from '../../src/identity.ts';
import { stripDiacritics } from '../../src/utils.ts';
import { stripHtml } from './utils.ts';

export function isMinnesotaTwinCities(institution?: string) {
  return (
    institution !== undefined && /^University of Minnesota(?:,? Twin Cities)?$/.test(institution)
  );
}

interface RegisterInput {
  url: string;
  responseUrl: string;
  html: string;
  graduate: string;
  institution?: string;
  year?: number;
  advisors: string[];
  quote: string;
}

function fold(name: string) {
  return stripDiacritics(name)
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, ' ')
    .trim();
}

function cellText(cell: string) {
  return stripHtml(cell)
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

export function checkMinnesotaRegister({
  url,
  responseUrl,
  html,
  graduate,
  institution,
  year,
  advisors,
  quote,
}: RegisterInput): string | null {
  if (
    !/^https:\/\/apps\.grad\.umn\.edu\/programs\/doctoral_register\.aspx\?p=\d{7}$/.test(url) ||
    url !== responseUrl ||
    !isMinnesotaTwinCities(institution)
  )
    return 'expected the doctoral institution’s program register';
  const document = html.replace(
    /<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    ' ',
  );
  const tables = [
    ...document.matchAll(/<table\b[^>]*\sid="gvRegister"[^>]*>([\s\S]*?)<\/table>/gi),
  ];
  if (tables.length !== 1) return 'expected one doctoral register';
  const rows = [...tables[0][1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
  const headers = [...(rows.shift() ?? '').matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((m) =>
    cellText(m[1]),
  );
  if (
    headers.join('|') !==
    'Name|Major/Degree|Confer Date|Track(s)|Minor(s)|Advisor(s)|Thesis/Project Title'
  )
    return 'unexpected doctoral register columns';
  const passage = quote.trim().replace(/\s+/g, ' ');
  const matches = rows.filter((r) => cellText(r) === passage);
  if (!passage || matches.length !== 1) return 'expected one complete graduate row';
  const cells = [...matches[0].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
  if (cells.length !== headers.length) return 'incomplete register row';
  const [name, degree, date, , , , title] = cells.map(cellText);
  const author = nameTokens(name);
  if (author.length < 2 || !namesMatch(nameTokens(graduate), author)) return 'different graduate';
  if (
    !/ Ph D$/.test(degree) ||
    !/^\d{4}\/(?:0[1-9]|1[0-2])$/.test(date) ||
    !title ||
    (year !== undefined && Number(date.slice(0, 4)) !== year)
  )
    return 'verify the doctorate, conferral date and thesis title';
  const list = cells[5].trim();
  if (!/^<ol>\s*(?:<li>[^<]+<\/li>\s*)+<\/ol>$/i.test(list))
    return 'expected a complete advisor list';
  const fields = [...list.matchAll(/<li>([^<]+)<\/li>/gi)].map((m) => cellText(m[1]));
  if (!advisors.length || fields.length !== advisors.length)
    return 'incomplete register advisor list';
  const seen = new Set<string>();
  for (const [i, field] of fields.entries()) {
    const pair = field.split(',').map((part) => part.trim());
    const name = fold(pair.reverse().join(' '));
    if (
      pair.length !== 2 ||
      pair.includes('') ||
      /[;&@]|\band\b/i.test(field) ||
      !name.includes(' ') ||
      name !== fold(advisors[i]) ||
      seen.has(name) ||
      namesMatch(nameTokens(field), author)
    )
      return 'ambiguous, repeated or mismatched register advisor';
    seen.add(name);
  }
  return null;
}
