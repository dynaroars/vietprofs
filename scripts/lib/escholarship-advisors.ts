// UC's ETD collections include master's theses. Read the complete advisor
// field for one item and require separate evidence of a doctoral dissertation.
import { setTimeout as wait } from 'node:timers/promises';
import { nameTokens, namesMatch } from '../../src/identity.ts';
import { stripDiacritics } from '../../src/utils.ts';
import { advisorPageText } from './advisor-evidence.ts';

const itemURL = /^https:\/\/escholarship\.org\/uc\/item\/([a-z0-9]{8})$/;
const campuses = new Map([
  ['ucb_etd', 'Berkeley'],
  ['ucd_etd', 'Davis'],
  ['uci_etd', 'Irvine'],
  ['ucla_etd', 'Los Angeles'],
  ['ucr_etd', 'Riverside'],
  ['ucsd_etd', 'San Diego'],
  ['ucsf_etd', 'San Francisco'],
  ['ucsb_etd', 'Santa Barbara'],
  ['ucsc_etd', 'Santa Cruz'],
]);
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function isUCItem(url: string) {
  return itemURL.test(url);
}

// https://help.escholarship.org/support/solutions/articles/9000223035
// Use the public read API. Group a few items per request and stay below
// two requests per minute. Stop on any error before writing the roster.
export async function loadUCItems(urls: string[], request = fetch) {
  const unique = [...new Set(urls.filter(isUCItem))];
  const result = new Map<string, unknown>();
  const fields =
    'id permalink title published status type abstract subjects authors{total nodes{name}} contributors{total nodes{name role}} units{id}';
  for (let i = 0; i < unique.length; i += 8) {
    if (i) await wait(32_000);
    const batch = unique.slice(i, i + 8);
    const items = batch.map(
      (url, j) => `r${j}:item(id:"ark:/13030/qt${url.slice(-8)}"){${fields}}`,
    );
    const response = await request('https://escholarship.org/graphql', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'VietProfs/1.0 (https://github.com/dynaroars/vietprofs)',
      },
      body: JSON.stringify({ query: `{${items.join(' ')}}` }),
      redirect: 'error',
      signal: AbortSignal.timeout(40_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`eScholarship HTTP ${response.status}`);
    }
    const payload: unknown = await response.json();
    if (!record(payload) || payload.errors || !record(payload.data))
      throw new Error('Incomplete eScholarship response');
    for (const [j, url] of batch.entries()) {
      if (!(`r${j}` in payload.data)) throw new Error('Missing eScholarship result');
      result.set(url, payload.data[`r${j}`]);
    }
  }
  return result;
}

function fold(s: string) {
  return stripDiacritics(s.normalize('NFKC'))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// UCI Graduate Division, Doctoral Committee (Regulation 920) assigns primary
// dissertation guidance to the chair. Social Ecology separates that field from
// the rest of the committee. Only accept a single explicitly labelled chair.
export function checkIrvineAlumniRecord(input: {
  url: string;
  responseUrl: string;
  html: string;
  institution?: string;
  year?: number;
  graduate: string;
  quote: string | string[];
  advisors: string[];
}): string | null {
  const { url, responseUrl, html, institution, year, graduate, quote, advisors } = input;
  if (
    !/^https:\/\/grads\.soceco\.uci\.edu\/alumni\/[a-z0-9-]+$/.test(url) ||
    responseUrl !== url ||
    institution !== 'University of California, Irvine' ||
    !year ||
    typeof quote !== 'string'
  )
    return 'expected an individual UC Irvine Social Ecology PhD record';

  const page = ` ${advisorPageText(html)}`;
  const row =
    / PhD Alumni Table (([\p{L}\p{M}.'’ -]+), ([\p{L}\p{M}.'’ -]+) Program PhD, .{2,120}? Year (\d{4}) Dissertation Title .{8,520}? Faculty Chair\(s\) (.{3,150}?) Members)\b/u.exec(
      page,
    );
  if (
    !row ||
    Number(row[4]) !== year ||
    page.split(' Faculty Chair(s) ').length !== 2 ||
    page.split(' Dissertation Title ').length !== 2 ||
    quote !== row[1]
  )
    return 'missing or ambiguous Irvine dissertation record';
  const [, , family, given, , chairs] = row;
  // Confirm the chair value lies between the two distinct Drupal fields.
  const fields = html.split(
    /<div\b[^>]*\bfield--name-field-phd-alumni-(faculty-chairs|members)\b[^>]*>/i,
  );
  if (
    fields.length !== 5 ||
    fields[1] !== 'faculty-chairs' ||
    fields[3] !== 'members' ||
    advisorPageText(fields[2]) !== `Faculty Chair(s) ${chairs}`
  )
    return 'inconsistent Irvine faculty chair field';
  const author = nameTokens(`${given} ${family}`);
  const roster = fold(graduate.split(' - ')[0]);
  if (
    author.length < 2 ||
    !roster.endsWith(` ${fold(family)}`) ||
    !roster.startsWith(`${fold(given).split(' ')[0]} `) ||
    !namesMatch(author, nameTokens(graduate))
  )
    return 'Irvine graduate mismatch';

  if (
    advisors.length !== 1 ||
    !/^[\p{L}\p{M}.'’ -]+ \(Chair\)$/u.test(chairs) ||
    /\b(?:and|members?|co[ -]?chair)\b/i.test(advisors[0]) ||
    chairs !== `${advisors[0]} (Chair)` ||
    nameTokens(advisors[0]).length < 2 ||
    namesMatch(nameTokens(advisors[0]), author)
  )
    return 'different or unverified Irvine faculty chair';
  return null;
}

// A second source may be the author's CV or a university degree record.
// Do not use the mere presence of "PhD" elsewhere on a page about a master's.
function doctoralTitle(text: string, title: string, family: string) {
  const page = ` ${fold(text)} `;
  const key = ` ${fold(title)} `;
  if (key.trim().length < 20) return false;
  for (let i = page.indexOf(key); i >= 0; i = page.indexOf(key, i + key.length)) {
    const before = page.slice(Math.max(0, i - 240), i);
    const after = page.slice(i + key.length, i + key.length + 160);
    if (!` ${before} ${after} `.includes(` ${fold(family)} `)) continue;
    if (/\b(?:master s?|masters|ma|ms|msc|bachelor s?) (?:thesis|dissertation)\b/.test(before))
      continue;
    // Accept a labeled title, a doctoral citation or the start of the
    // dissertation cover. A CV may repeat the title under presentations.
    if (
      /\b(?:dissertation(?: title)?|doctoral thesis|ph ?d thesis)$/.test(before) ||
      /^doctoral dissertation\b/.test(after) ||
      /^by [\p{L} ]{3,85} a dissertation submitted\b/u.test(after)
    )
      return true;
  }
  return false;
}

// Some UC records include neither a title page nor degree information
// in the abstract. Require an exact, independently retrieved degree entry.
// A reference to the thesis in a talk or publication list can't supply this.
function doctoralEntry(
  page: string,
  quote: string,
  author: string,
  campus: string,
  year: number,
  subjects: unknown,
  advisors: string[],
) {
  const source = ` ${fold(page)} `;
  const passage = fold(quote);
  if (!passage || passage.length > 320) return false;
  const at = source.indexOf(` ${passage} `);
  if (at < 0) return false;
  const before = source.slice(Math.max(0, at - 900), at + 1);
  const after = source.slice(at + passage.length + 1, at + passage.length + 40);
  if (
    /\b(?:expected|anticipated|candidate|enrolled|pursuing|pending|projected|starting)(?: in)? $/.test(
      before,
    ) ||
    /^ (?:expected|anticipated|candidate|pending|projected|to present)\b/.test(after)
  )
    return false;

  // Keep the family name and a full given name. A CV can abbreviate a
  // first or middle name, but initials alone don't establish identity.
  const [family, given] = author.split(', ').map(fold);
  const parts = given.split(' ');
  const names = [given, parts[0]];
  if (parts.length > 1) {
    for (let i = 0; i < parts.length; i++) {
      names.push(parts.map((s, j) => (i === j ? s[0] : s)).join(' '));
    }
  }
  if (!names.some((n) => nameTokens(n).length && before.includes(` ${n} ${family} `))) return false;

  const school = `uc ${fold(campus)}`;
  const degree = passage
    .replace(/\buniversity of california\b/g, 'uc')
    .replace(/\b(?:ph d|doctor of philosophy)\b/g, 'phd');
  if (
    /\b(?:masters?|ms|ma|msc|bs|ba|postdoc\w*|expected|candidate|pending|anticipated)\b/.test(
      degree,
    )
  )
    return false;

  // A graduate thesis narrative can identify the campus, the same
  // supervisor and a completed PhD. Only the UC record supplies the role.
  if (
    advisors.length === 1 &&
    degree.startsWith(`graduate thesis work at the ${school} `) &&
    ['his', 'her', 'their'].some((pronoun) =>
      degree.endsWith(` after receiving ${pronoun} phd in ${year}`),
    )
  ) {
    const tokens = nameTokens(advisors[0]);
    return (
      tokens.length > 1 &&
      degree.includes(` ${tokens.join(' ')} `) &&
      degree.split(' phd ').length === 2 &&
      degree.split(' uc ').length === 2
    );
  }
  if (!Array.isArray(subjects)) return false;
  // When a joint program (Social/Health Psychology) is indexed under
  // the first specialty, accept that form only with a literal slash.
  const joint = /\b(\p{L}+)\/(\p{L}+)\s+\p{L}+$/u.exec(quote);
  const primary =
    joint && page.replace(/[\s\u200b]+/g, ' ').includes(quote)
      ? degree.replace(` ${fold(joint[1])} ${fold(joint[2])} `, ` ${fold(joint[1])} `)
      : degree;
  const row = primary
    .replace(/\bwhere (?:he|she|they) received (?:his|her|their)\b/g, ' ')
    .replace(/\b(?:from the|from|in)\b/g, ' ')
    .replace(/ +/g, ' ')
    .trim();
  return subjects.some((s) => {
    if (typeof s !== 'string' || !fold(s)) return false;
    const subject = fold(s);
    return [
      `${year} ${school} phd ${subject}`,
      `${school} phd ${subject} ${year}`,
      `phd ${subject} ${school} ${year}`,
      `${year} phd ${school} ${subject}`,
    ].includes(row);
  });
}

export function checkUCRecord(input: {
  url: string;
  item: unknown;
  institution?: string;
  year?: number;
  graduate: string;
  advisors: string[];
  quote: string;
  degreeText?: string;
  degreeQuote?: string;
}): string | null {
  const { url, item, institution, year, graduate, advisors, quote, degreeText, degreeQuote } =
    input;
  const id = itemURL.exec(url)?.[1];
  if (
    !id ||
    !record(item) ||
    item.id !== `ark:/13030/qt${id}` ||
    item.permalink !== url ||
    item.type !== 'ETD' ||
    item.status !== 'PUBLISHED' ||
    typeof item.title !== 'string' ||
    !item.title.trim()
  )
    return 'expected one published UC thesis at the same permalink';
  const unit = Array.isArray(item.units) && item.units.length === 1 && item.units[0];
  const campus = record(unit) && typeof unit.id === 'string' && campuses.get(unit.id);
  if (
    !campus ||
    institution !== `University of California, ${campus}` ||
    !year ||
    typeof item.published !== 'string' ||
    !/^\d{4}-\d\d-\d\d$/.test(item.published) ||
    item.published.slice(0, 4) !== String(year)
  )
    return 'UC campus or doctoral year mismatch';
  const { authors, contributors } = item;
  if (
    !record(authors) ||
    authors.total !== 1 ||
    !Array.isArray(authors.nodes) ||
    authors.nodes.length !== 1 ||
    !record(authors.nodes[0]) ||
    typeof authors.nodes[0].name !== 'string'
  )
    return 'expected one UC author';
  const author = authors.nodes[0].name;
  const graduateName = nameTokens(graduate);
  const [family, given, extra] = author.split(', ');
  if (
    !given ||
    extra !== undefined ||
    !/^[\p{L}\p{M}.'’ -]+, [\p{L}\p{M}.'’ -]+$/u.test(author) ||
    graduateName.length < 2 ||
    !namesMatch(nameTokens(author), graduateName) ||
    !fold(graduate.split(' - ')[0]).endsWith(` ${fold(family)}`)
  )
    return 'UC author mismatch';
  const abstract = typeof item.abstract === 'string' ? fold(advisorPageText(item.abstract)) : '';
  if (
    /\b(?:(?:master s?|masters|ma|ms|msc) (?:thesis|dissertation)|degree of master|master of (?:arts|science))\b/.test(
      abstract,
    ) ||
    !(degreeQuote !== undefined
      ? degreeText &&
        doctoralEntry(degreeText, degreeQuote, author, campus, year, item.subjects, advisors)
      : degreeText !== undefined
        ? doctoralTitle(degreeText, item.title, family)
        : /\b(?:this|my) (?:doctoral )?dissertation\b/.test(abstract))
  )
    return 'missing doctoral evidence for this UC thesis';
  if (
    !record(contributors) ||
    !advisors.length ||
    contributors.total !== advisors.length ||
    !Array.isArray(contributors.nodes) ||
    contributors.nodes.length !== advisors.length
  )
    return 'missing or partial UC advisor list';
  const seen = new Set<string>();
  const fields: string[] = [];
  for (const [j, node] of contributors.nodes.entries()) {
    if (!record(node) || node.role !== 'ADVISOR' || typeof node.name !== 'string')
      return 'unverified UC advisor role';
    const [last, first, rest] = node.name.split(', ');
    const display = `${first} ${last}`;
    if (
      !last ||
      !first ||
      rest !== undefined ||
      !/^[\p{L}\p{M}.'’ -]+$/u.test(display) ||
      advisors[j] !== display ||
      seen.has(fold(display)) ||
      namesMatch(nameTokens(display), nameTokens(author))
    )
      return 'different, duplicate or self UC advisor';
    fields.push(`ADVISOR ${node.name}`);
    seen.add(fold(display));
  }
  return fields.join(' ') === quote ? null : 'UC advisor quote mismatch';
}
