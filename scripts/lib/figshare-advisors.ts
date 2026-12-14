// Figshare's public API serves multiple institutions. A thesis search can
// return namesakes and master's work. Only read a single institutional item.
import { nameTokens, namesMatch } from '../../src/identity.ts';
import { stripDiacritics } from '../../src/utils.ts';

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function single(value: unknown, expected: string) {
  return Array.isArray(value) && value.length === 1 && value[0] === expected;
}

const monashRoles = [
  'Principal supervisor',
  ...[1, 2, 3, 4].map((n) => `Additional supervisor ${n}`),
];

function readRoles(fields: Map<string, unknown>, cmu: boolean) {
  const keys = cmu ? ['Advisor(s)'] : monashRoles;
  for (const key of fields.keys()) {
    if (/advis[oe]r|supervis|chair/i.test(key) && !keys.includes(key)) return null;
  }
  const names: string[] = [];
  const passage: string[] = [];
  let gap = false;
  for (const key of keys) {
    const value = fields.get(key);
    if (typeof value !== 'string') return null;
    if (value === '') {
      gap = true;
      continue;
    }
    if (gap) return null;
    passage.push(key, value);
    // KiltHub separates co-advisors with line breaks. Monash uses numbered fields.
    names.push(...(cmu ? value.split(/\r?\n/) : [value]));
  }
  return { names, passage: passage.join(' ') };
}

function space(s: string) {
  return s.trim().replace(/\s+/g, ' ');
}
function fold(name: string) {
  return space(
    stripDiacritics(name)
      .toLowerCase()
      .replace(/[.'’-]/g, ' '),
  );
}

interface FigshareInput {
  url: string;
  responseUrl: string;
  json: unknown;
  graduate: string;
  institution?: string;
  year?: number;
  quote: string;
  advisors: string[];
}

export function checkFigshareRecord({
  url,
  responseUrl,
  json,
  graduate,
  institution,
  year,
  quote,
  advisors,
}: FigshareInput): string | null {
  const id = /^https:\/\/api\.figshare\.com\/v2\/articles\/([1-9]\d*)$/.exec(url)?.[1];
  const cmu = institution === 'Carnegie Mellon University';
  if (!id || responseUrl !== url || (!cmu && institution !== 'Monash University'))
    return 'expected a single Figshare item at the doctoral institution';
  if (
    !record(json) ||
    !Number.isSafeInteger(json.id) ||
    String(json.id) !== id ||
    json.url_public_api !== url ||
    json.url !== url ||
    json.status !== 'public' ||
    json.is_public !== true ||
    json.defined_type !== 8 ||
    json.defined_type_name !== 'thesis' ||
    typeof json.title !== 'string' ||
    !json.title.trim() ||
    typeof json.version !== 'number' ||
    !Number.isSafeInteger(json.version) ||
    json.version < 1
  )
    return 'expected a public Figshare thesis';
  // A file-only embargo leaves the catalog public. Never retrieve files here.
  if (
    (json.is_confidential !== false || json.is_embargoed !== false) &&
    !(json.is_embargoed === true && json.embargo_type === 'file')
  )
    return 'unavailable Figshare metadata';
  const page = /^https:\/\/([a-z.]+)\/articles\/thesis\/[^/?#]+\/([1-9]\d*)$/.exec(
    typeof json.url_public_html === 'string' ? json.url_public_html : '',
  );
  const doi = `${cmu ? '10.1184/R1/' : '10.26180/'}${id}.v${json.version}`;
  const legacy =
    !cmu && typeof json.doi === 'string' && /^10\.4225\/03\/[a-f\d]{13}$/.test(json.doi);
  if (
    page?.[1] !== (cmu ? 'kilthub.cmu.edu' : 'bridges.monash.edu') ||
    page[2] !== id ||
    json.figshare_url !== json.url_public_html ||
    (json.doi !== doi && !legacy)
  )
    return 'mismatched repository or thesis identifier';
  if (
    !Array.isArray(json.authors) ||
    json.authors.length !== 1 ||
    !record(json.authors[0]) ||
    typeof json.authors[0].full_name !== 'string'
  )
    return 'missing or ambiguous thesis author';
  const author = nameTokens(json.authors[0].full_name);
  const roster = nameTokens(graduate);
  if (
    author.length < 2 ||
    !namesMatch(roster, author) ||
    (year === undefined && author.length !== roster.length)
  )
    return 'thesis author does not match roster name or needs an award year';
  const fields = new Map<string, unknown>();
  if (!Array.isArray(json.custom_fields)) return 'missing thesis fields';
  for (const field of json.custom_fields) {
    if (
      !record(field) ||
      typeof field.name !== 'string' ||
      !field.name.trim() ||
      fields.has(field.name) ||
      (cmu
        ? ['Course', 'Year of Award'].includes(field.name)
        : ['Degree Name', 'Date'].includes(field.name))
    )
      return 'invalid or repeated thesis field';
    fields.set(field.name, field.value);
  }
  if (
    cmu
      ? !(
          single(fields.get('Degree Type'), 'Dissertation') &&
          single(fields.get('Degree Name'), 'Doctor of Philosophy (PhD)')
        )
      : !(
          fields.get('Degree Type') === 'DOCTORATE' &&
          fields.get('Course') === 'Doctor of Philosophy'
        )
  )
    return 'missing or conflicting doctoral designation';
  const date = fields.get(cmu ? 'Date' : 'Year of Award');
  if (
    typeof date !== 'string' ||
    !(cmu ? /^(?:19|20)\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/ : /^(?:19|20)\d\d$/).test(
      date,
    ) ||
    (cmu && new Date(date).toISOString().slice(0, 10) !== date) ||
    (year !== undefined && Number(date.slice(0, 4)) !== year)
  )
    return 'missing or mismatched doctoral year';
  const roles = readRoles(fields, cmu);
  if (
    !roles?.names.length ||
    space(roles.passage) !== space(quote) ||
    roles.names.length !== advisors.length
  )
    return 'verify the complete ordered supervisor fields';
  const seen = new Set<string>();
  for (const [i, field] of roles.names.entries()) {
    const name = fold(field);
    if (
      !/^[\p{L}\p{M}.'’ -]+$/u.test(field) ||
      /\b(?:and|unknown|none|supervisors?|advis[eo]rs?|chair)\b/i.test(field) ||
      nameTokens(field).length < 2 ||
      seen.has(name) ||
      name !== fold(advisors[i]) ||
      namesMatch(nameTokens(field), author)
    )
      return 'ambiguous, repeated or mismatched advisor';
    seen.add(name);
  }
  return null;
}
