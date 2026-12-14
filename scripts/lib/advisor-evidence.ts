// Match the quoted passage. A surname elsewhere on the page, including in a
// bibliography or a different student's record, cannot corroborate an advisor.
import { nameTokens, namesMatch } from '../../src/identity.ts';
import { stripDiacritics } from '../../src/utils.ts';
import { stripTags } from './utils.ts';

// Some older university pages encode even the letters in the supervisor's
// name and role. Decode once, after stripping markup, so &amp;eacute; stays literal.
const letters = new Map<string, string>(
  [
    'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml',
    'ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig',
    'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml',
    'eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml',
  ]
    .join(' ')
    .split(' ')
    .map((name, n) => [name, String.fromCodePoint(0xc0 + n)]),
);
const otherEntities = new Map(
  Object.entries({
    OElig: 'Œ',
    oelig: 'œ',
    Yuml: 'Ÿ',
    Scaron: 'Š',
    scaron: 'š',
    nbsp: ' ',
    amp: '&',
    quot: '"',
    apos: "'",
    rsquo: '’',
    lsquo: '‘',
    ndash: '–',
    mdash: '—',
    shy: '\u00ad',
  }),
);

export function advisorPageText(html: string): string {
  const visible = html.replace(
    /<!--[\s\S]*?-->|<(head|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    ' ',
  );
  return stripTags(visible)
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, key: string) => {
      if (!key.startsWith('#')) return letters.get(key) ?? otherEntities.get(key) ?? entity;
      const code = /^#x/i.test(key) ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
      return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
        ? String.fromCodePoint(code)
        : ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

const cue =
  /\b(?:advis(?:or|er)s?|advised by|studied under|ph ?d under|d ?phil under|under (?:professor|prof|dr)|under the (?:guidance|direction|supervision|mentorship)|supervis(?:ors?|ed by|ion)|mentors?|mentored by|directed by|directors?|promotor(?:s|es)?|promoteur|betreuer(?:in)?|unter der betreuung von|betreut (?:von|durch)|doktorvater|doktormutter|direct(?:eurs?|rices?)|direction de|sous la (?:co ?)?direction (?:du|des|d)|encadre[es]? par|major professor)\b/;

function normalized(value: string) {
  // TeX can encode an accented i as dotless i plus a combining accent.
  // Preserve a genuine unaccented dotless i in other names.
  return stripDiacritics(value.normalize('NFKC').replace(/ı(?=\p{M})/gu, 'i'))
    .toLowerCase()
    .replace(/\u00ad/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// Some repositories use "Advisor/Mentor: Van Horn-Morris, Jeremy". Preserve
// the comma in both the live passage and the quote before moving more than
// one token. Trying every rotation of a plain list can join different names.
function hasInvertedFamilyName(page: string, quote: string, tokens: string[]) {
  if (tokens.length < 3 || !quote.includes(',')) return false;
  const withCommas = (text: string) => text.split(',').map(normalized).join(' , ');
  const quoted = withCommas(quote);
  if (!` ${withCommas(page)} `.includes(` ${quoted} `)) return false;
  for (let at = 1; at < tokens.length - 1; at++) {
    const family = tokens.slice(at).join(' ');
    const given = tokens.slice(0, at).join(' ');
    const entry = `${family} , ${given}`;
    // McGill's heading varies with the interface language. Its role stays
    // in parentheses immediately after the inverted name in either locale.
    if (
      quoted === `${entry} supervisor` &&
      /\(\s*supervisor\s*\)\s*$/i.test(quote) &&
      /\b(?:degree|diplome) doctor of philosophy\b/.test(normalized(page)) &&
      page
        .split(/\(\s*supervisor\s*\)/i)
        .slice(0, -1)
        .some((part) => ` ${withCommas(part)}`.endsWith(` ${entry}`))
    )
      return true;
    if (!quoted.endsWith(entry)) continue;
    const label = quoted.slice(0, -entry.length);
    if (/\b(?:advis[oe]r(?: mentor)?|supervisor|promotor) $/.test(label)) return true;
  }
  return false;
}

// Some CVs put each supervisor in a separate reference block with contact
// details in between. Verify a complete name and role per block, in source
// order. Never concatenate snippets to create a role or a name.
function checkAdvisorBlocks(page: string, quotes: string[], advisors: string[]) {
  if (quotes.length < 2 || quotes.length !== advisors.length)
    return 'expected one doctoral role per advisor';
  const source = ` ${normalized(page)} `;
  const role = /^(?:ph ?d|doctoral) (?:co ?)?(?:advis[oe]r|supervisor)$/;
  let cursor = 0;
  for (const [i, quote] of quotes.entries()) {
    if (typeof quote !== 'string') return 'invalid advisor quote';
    const block = normalized(quote);
    const name = normalized(advisors[i]);
    if (!name) return 'missing or duplicate advisor';
    // For joint master's and PhD supervision, require the explicit conjunction.
    const suffix = block.startsWith(`${name} `)
      ? block.slice(name.length + 1).replace(/^m sc(?: eng)? and /, '')
      : '';
    const prefix = block.endsWith(` ${name}`) ? block.slice(0, -name.length - 1) : '';
    if (!role.test(prefix) && !role.test(suffix))
      return 'expected an explicit doctoral role next to the name';
    const at = source.indexOf(` ${block} `, cursor);
    if (at < 0) return 'advisor blocks missing or out of order';
    if (cursor && at - cursor > 500) return 'advisor blocks too far apart';
    cursor = at + block.length + 1;
  }
  return null;
}

export function checkAdvisorPassage(
  page: string,
  quote: string | string[],
  advisors: string[],
  institution?: string,
): string | null {
  if (!advisors.length || new Set(advisors.map(normalized)).size !== advisors.length)
    return 'missing or duplicate advisor';
  if (Array.isArray(quote)) return checkAdvisorBlocks(page, quote, advisors);
  const passage = normalized(quote);
  // Georgia Tech specifies that the thesis advisor chairs the advisory
  // committee. Require the CV to distinguish doctoral chairs from members.
  // A department chair or generic committee chair cannot establish this role.
  if (/\bdissertation chairs?\b/.test(passage) && !cue.test(passage)) {
    const text = quote.trim().replace(/\s+/g, ' ');
    const role =
      /^Ph\.?\s?D\.? [^;:]{0,160}Georgia Institute of Technology(?:, Atlanta GA)? Dissertation (Chairs?): ([^;:]+); Committee:$/i.exec(
        text,
      );
    if (
      !role ||
      institution !== 'Georgia Institute of Technology' ||
      !page.replace(/\s+/g, ' ').includes(text)
    )
      return 'unverified doctoral chair';
    const names = role[2].split(/, | and /).map(normalized);
    const plural = role[1].toLowerCase() === 'chairs';
    if (
      names.length !== advisors.length ||
      plural !== names.length > 1 ||
      names.some((n, i) => !n.includes(' ') || n !== normalized(advisors[i]))
    )
      return 'different dissertation chairs';
    return null;
  }
  // In some university catalogs the English field is "Promoter". Require
  // the author/role fields and a doctoral record. The word also occurs in titles.
  const promoter = /^author (?:[\p{L}\p{N}]+ ){1,12}promoters? (.+)$/u.exec(passage);
  if (!promoter && !cue.test(passage)) return 'quote has no advisor cue';
  const training = passage.replace(/\bpost (doc(?:toral)?)\b/g, 'post$1');
  if (
    /\b(?:masters?|bachelors?|(?:master|bachelor|diplom)arbeit|undergraduate|postdoc(?:toral)?|m ?sc|licence|maitrise)\b/.test(
      training,
    ) &&
    !/\b(?:ph ?d|d ?phil|doctorate|doctoral|doctor of philosophy|dissertation|doctorat)\b/.test(
      training,
    )
  )
    return 'quote identifies other training';
  const source = normalized(page);
  if (promoter && !/\bpublication type (?:ph ?d|doctoral) thesis\b/.test(source))
    return 'quote has no advisor cue';
  if (!` ${source} `.includes(` ${passage} `)) return 'quote not on page';
  const padded = ` ${promoter?.[1] ?? passage} `;
  for (const advisor of advisors) {
    const name = normalized(advisor);
    const tokens = name.split(' ');
    const inverted = [tokens.at(-1), ...tokens.slice(0, -1)].join(' ');
    if (
      !name ||
      !(
        padded.includes(` ${name} `) ||
        padded.includes(` ${inverted} `) ||
        (!promoter && hasInvertedFamilyName(page, quote, tokens))
      )
    ) {
      return `advisor not in quote: ${advisor}`;
    }
  }
  return null;
}

// In theses.fr RDF the bilingual label is in a comment. Only use it with the
// adjacent MARC thesis-advisor field in the matching national thesis record.
// Other comments, abstracts and committee lists are never evidence.
interface ThesisRecord {
  url: string;
  responseUrl: string;
  xml: string;
  graduate: string;
  quote: string;
  advisors: string[];
}

export function checkThesesFrRecord({
  url,
  responseUrl,
  xml,
  graduate,
  quote,
  advisors,
}: ThesisRecord) {
  const nnt = /^https:\/\/(?:www\.)?theses\.fr\/(\d{4}[A-Z0-9]{8})\.rdf$/.exec(url)?.[1];
  // The permanent record link redirects to the catalog's export for the same NNT.
  if (responseUrl !== url && responseUrl !== `https://theses.fr/api/v1/export/rdf/${nnt}`)
    return 'thesis record redirected';
  const records = xml.split('<bibo:Thesis ');
  if (
    !nnt ||
    records.length !== 2 ||
    !records[1].startsWith(`rdf:about="http://www.theses.fr/${nnt}/id">`) ||
    !xml.includes('xmlns:marcrel="http://www.loc.gov/loc.terms/relators/"') ||
    /<!DOCTYPE|<!\[CDATA\[/i.test(xml)
  )
    return 'unrecognized thesis record';
  const parts = records[1].split('</bibo:Thesis>');
  if (parts.length !== 2) return 'unrecognized thesis record';
  const body = parts[0].replace(/\s+/g, ' ');
  const author =
    /<marcrel:aut> <foaf:Person rdf:about="([^"]+)"> <foaf:name>([^<]+)<\/foaf:name> <\/foaf:Person> <\/marcrel:aut>/.exec(
      body,
    );
  if (!author || body.match(/<marcrel:aut\b/g)?.length !== 1)
    return 'missing or ambiguous thesis author';
  if (!namesMatch(nameTokens(graduate), nameTokens(author[2])))
    return 'thesis author does not match roster name';
  const entries = [
    ...body.matchAll(
      /<!--(Directeur de thèse \/ Thesis advisor)--><marcrel:ths> <foaf:Person rdf:about="([^"]+)"> <foaf:name>([^<,]+), ([^<,]+)<\/foaf:name> <\/foaf:Person> <\/marcrel:ths>/g,
    ),
  ];
  if (
    !entries.length ||
    entries.length !== advisors.length ||
    body.match(/<marcrel:ths\b/g)?.length !== entries.length ||
    !body.includes(entries.map((m) => m[0]).join(' '))
  )
    return 'missing or incomplete thesis advisor list';
  const names: string[] = [];
  const fields: string[] = [];
  const ids = new Set<string>();
  for (const [index, [, label, id, family, given]] of entries.entries()) {
    const display = `${family}, ${given}`;
    if (id === author[1] || namesMatch(nameTokens(display), nameTokens(author[2])))
      return 'thesis author listed as advisor';
    if (ids.has(id) || normalized(`${given} ${family}`) !== normalized(advisors[index]))
      return 'thesis advisors do not match in order';
    ids.add(id);
    names.push(display);
    fields.push(`${label} ${display}`);
  }
  return checkAdvisorPassage(fields.join(' '), quote, names);
}

// Only for explicit completions. The full list has to be in the new source.
// Keep an existing, more detailed spelling and never drop an earlier advisor.
export function completeAdvisorList(current: string[], proposed: string[]): string[] | null {
  if (proposed.length <= current.length) return null;
  if (new Set(proposed.map(normalized)).size !== proposed.length) return null;
  const merged = [...proposed];
  const matched = new Set<number>();
  for (const existing of current) {
    const tokens = nameTokens(existing);
    const indices = proposed.flatMap((name, i) => {
      const candidate = nameTokens(name);
      if (candidate[0] !== tokens[0] || candidate.at(-1) !== tokens.at(-1)) return [];
      return namesMatch(candidate, tokens) ? [i] : [];
    });
    if (indices.length !== 1 || matched.has(indices[0])) return null;
    matched.add(indices[0]);
    merged[indices[0]] = existing;
  }
  return merged;
}
