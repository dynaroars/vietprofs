// DSpace discovery results can mix different authors, degrees and committees.
// Verify a single archived item on the awarding institution's repository.
import { nameTokens, namesMatch } from '../../src/identity.ts';
import { stripDiacritics } from '../../src/utils.ts';
import { isMinnesotaTwinCities } from './minnesota-register.ts';

const cambridge = 'api.repository.cam.ac.uk';
const western = 'uwo.scholaris.ca';
const cornell = 'ecommons.cornell.edu';
const griffith = 'research-repository.griffith.edu.au';
const temple = 'scholarshare.temple.edu';
const epfl = 'infoscience.epfl.ch';
const otherAdvisor = 'dc.contributor.otheradvisor';
const chair = 'dc.contributor.chair';
const institutions = new Map([
  [cornell, 'Cornell University'],
  [temple, 'Temple University'],
  [griffith, 'Griffith University'],
  [western, 'Western University'],
  [cambridge, 'University of Cambridge'],
  ['conservancy.umn.edu', 'University of Minnesota'],
  ['dr.lib.iastate.edu', 'Iowa State University'],
  ['openresearch-repository.anu.edu.au', 'Australian National University'],
  ['dr.ntu.edu.sg', 'Nanyang Technological University'],
  ['repository.gatech.edu', 'Georgia Institute of Technology'],
  ['utoronto.scholaris.ca', 'University of Toronto'],
  ['dspace.mit.edu', 'Massachusetts Institute of Technology'],
  ['repository.rice.edu', 'Rice University'],
  ['dukespace.lib.duke.edu', 'Duke University'],
  ['digital.lib.washington.edu', 'University of Washington'],
]);
const advisorKeys = [
  'dc.contributor.advisor',
  'dc.contributor.supervisor',
  'local.contributor.supervisor',
];

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function values(metadata: Record<string, unknown>, field: string) {
  if (!(field in metadata)) return [];
  const entries = metadata[field];
  if (!Array.isArray(entries) || !entries.length) return null;
  const result: string[] = [];
  for (const [i, entry] of entries.entries()) {
    if (
      !object(entry) ||
      typeof entry.value !== 'string' ||
      !entry.value.trim() ||
      entry.place !== i
    )
      return null;
    result.push(entry.value.trim());
  }
  return result;
}

function doctoralItem(host: string, metadata: Record<string, unknown>) {
  const kind = values(metadata, 'dc.type');
  if (!kind?.length) return false;
  // Toronto can catalog the thesis and its supplementary video on one item.
  // A video on its own, or any other mix of item types, is ambiguous.
  const thesisWithVideo =
    host === 'utoronto.scholaris.ca' &&
    kind.length === 2 &&
    kind[0] === 'Thesis' &&
    kind[1] === 'Video' &&
    values(metadata, 'dc.description.degree')?.length === 1;
  if (kind.length !== 1 && !thesisWithVideo) return false;
  const single = (key: string) => {
    const field = values(metadata, key);
    return field?.length === 1 ? field[0] : undefined;
  };
  // eCommons qualifies its degree name with the discipline. Require the
  // explicit PhD level and the same field, even on older items with no grantor.
  if (host === cornell) {
    const discipline = single('thesis.degree.discipline');
    if (
      kind[0] !== 'dissertation or thesis' ||
      !/^https:\/\/hdl\.handle\.net\/1813\/\d+$/.test(single('dc.identifier.uri') ?? '') ||
      ('thesis.degree.grantor' in metadata &&
        single('thesis.degree.grantor') !== institutions.get(host)) ||
      single('thesis.degree.level') !== 'Doctor of Philosophy' ||
      !discipline ||
      single('thesis.degree.name') !== `Ph. D., ${discipline}`
    )
      return false;
  }
  // Reject an explicit conflicting degree even when a different field says PhD.
  const degrees: string[] = [];
  for (const key of [
    'dc.description.degree',
    'thesis.degree.level',
    'thesis.degree.name',
    'mit.thesis.degree',
    'local.type.degree',
  ]) {
    if (host === cornell && key === 'thesis.degree.name') continue;
    const fields = values(metadata, key);
    if (!fields || fields.length > 1) return false;
    if (
      host === 'dr.lib.iastate.edu' &&
      key === 'thesis.degree.level' &&
      fields[0] === 'dissertation'
    )
      continue;
    // NTU appends the awarding school code to the PhD designation.
    for (const field of fields) {
      degrees.push(
        host === 'dr.ntu.edu.sg'
          ? field.replace(/^\u200b/, '').replace(/ \((?:SPMS|SCE|MAE|EEE)\)$/, '')
          : field,
      );
    }
  }
  if (
    degrees.some((v) => !/^(?:Ph\.?\s?D\.?|Doctoral|Doctor of Philosophy(?: \(PhD\))?)$/i.test(v))
  )
    return false;
  if (host === cornell) return true;
  if (host === epfl) return kind[0] === 'thesis::doctoral thesis';
  // Both master's and doctoral records have type "Griffith thesis".
  if (host === griffith) {
    return (
      kind[0] === 'Griffith thesis' &&
      /^https?:\/\/hdl\.handle\.net\/10072\/\d+$/.test(single('dc.identifier.uri') ?? '') &&
      single('gro.thesis.degreelevel') === 'Thesis (PhD Doctorate)' &&
      /^Doctor of Philosophy(?: \(PhD\))?$/.test(single('gro.thesis.degreeprogram') ?? '')
    );
  }
  // Temple groups master's and doctoral work together as Text, and can list
  // the same person under advisor on one item and committee member on another.
  if (host === temple)
    return (
      kind[0] === 'Text' &&
      single('dc.type.genre') === 'Thesis/Dissertation' &&
      single('dc.relation.ispartof') === 'Theses and Dissertations' &&
      single('dc.publisher') === 'Temple University. Libraries' &&
      single('dc.description.degree') === 'Ph.D.' &&
      !!single('dc.description.department') &&
      !!single('dc.title') &&
      !!single('dc.creator') &&
      'dc.contributor.advisor' in metadata &&
      !Object.keys(metadata).some(
        (key) =>
          key !== 'dc.contributor.advisor' && /advis[eo]r|supervis|chair|director/i.test(key),
      )
    );
  if (host === 'dr.lib.iastate.edu') return kind[0] === 'dissertation' && degrees.length > 0;
  // Minnesota records the degree and major in a single catalog description.
  if (host === 'conservancy.umn.edu') return kind[0] === 'Thesis or Dissertation';
  if (host === 'openresearch-repository.anu.edu.au') return kind[0] === 'Thesis (PhD)';
  if (host === 'dukespace.lib.duke.edu') return kind[0] === 'Dissertation';
  if (host === 'repository.gatech.edu') {
    const genre = values(metadata, 'dc.type.genre');
    return (
      kind[0] === 'Text' && genre?.length === 1 && genre[0] === 'Dissertation' && degrees.length > 0
    );
  }
  // Scholarship@Western migrated both master's and doctoral theses. Require
  // an original ETD identifier and an explicit Western PhD on the same item.
  if (host === western) {
    return (
      kind[0] === 'thesis' &&
      single('dc.publisher') === 'The University of Western Ontario' &&
      /^https:\/\/ir\.lib\.uwo\.ca\/etd\/\d+$/.test(single('uwo.identifier') ?? '') &&
      !!single('thesis.degree.discipline') &&
      single('thesis.degree.name') === 'Ph D'
    );
  }
  if (kind[0] !== 'Thesis') return false;
  if (host === cambridge) {
    return (
      single('dc.publisher.institution') === institutions.get(host) &&
      single('dc.type.qualificationlevel') === 'Doctoral' &&
      single('dc.type.qualificationname') === 'Doctor of Philosophy (PhD)' &&
      /^(?:PhD|Doctor) in .+/.test(single('dc.type.qualificationtitle') ?? '')
    );
  }
  if (host === 'digital.lib.washington.edu') {
    const desc = values(metadata, 'dc.description');
    return (
      desc?.length === 1 && /^Thesis \(Ph\.D\.\)--University of Washington, \d{4}\.?$/.test(desc[0])
    );
  }
  return degrees.length > 0;
}

function fold(name: string) {
  return stripDiacritics(name)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// A description can include a committee member or omit a co-advisor.
// Compare the list to the same dissertation's cover, stopping before the
// date so an acknowledgement cannot supply a missing name.
function matchesMinnesotaCover(
  metadata: Record<string, unknown>,
  cover: string,
  advisors: string[],
  author: string[],
  year: string,
) {
  const title = values(metadata, 'dc.title');
  if (title?.length !== 1) return false;
  const page = fold(cover.normalize('NFKC'));
  const heading = fold(title[0].normalize('NFKC'));
  if (!heading || !page.startsWith(heading) || page[heading.length] !== ' ') return false;
  const parts =
    / university of minnesota by (.+?) in partial .+? degree of doctor of philosophy (.+?) [a-z]+ (\d{4})\b/.exec(
      page.slice(heading.length),
    );
  if (!parts || !namesMatch(nameTokens(parts[1]), author) || parts[3] !== year) return false;
  const words = (s: string) => s.split(/\s+/).filter((word) => word.length > 1);
  const names = words(parts[2].replace(/\b(?:(?:co )?advis[oe]rs?|dr|and)\b/g, ' '));
  const expected = advisors.flatMap((name) => words(fold(name)));
  return names.length > 0 && names.join(' ') === expected.join(' ');
}

function minnesotaAdvisors(
  metadata: Record<string, unknown>,
  quote: string,
  author: string[],
  cover?: string,
) {
  const description = values(metadata, 'dc.description');
  if (description?.length !== 1) return null;
  const line = description[0].replace(/\s+/g, ' ');
  const role =
    /^University of Minnesota Ph\.D\. dissertation\. ?(?:[A-Za-z]+ )?(\d{4})\. Major: [^:.]+\. (Advisors?: ([^:]+?))\. 1 computer file \(PDF\)(?:;.*)?$/.exec(
      line,
    );
  if (
    !role ||
    role[2] !== quote.trim().replace(/\s+/g, ' ') ||
    line.match(/\b(?:advis[oe]rs?|supervisors?)\b/gi)?.length !== 1
  )
    return null;
  // Require a single unambiguous separator and the corresponding role label.
  const fields = role[3].split(/, | and /).map((name) => name.replace(/^Dr\. /, ''));
  if (
    fields.length > 2 ||
    role[2].startsWith('Advisors:') !== fields.length > 1 ||
    fields.some((name) => !/^[\p{L}\p{M}.'’ -]+$/u.test(name))
  )
    return null;
  if (
    (fields.length > 1 || cover !== undefined) &&
    (!cover || !matchesMinnesotaCover(metadata, cover, fields, author, role[1]))
  )
    return null;
  return fields;
}

interface RecordInput {
  url: string;
  responseUrl: string;
  json: unknown;
  graduate: string;
  institution?: string;
  quote: string;
  advisors: string[];
  cover?: string;
}

export function checkDSpaceRecord({
  url,
  responseUrl,
  json,
  graduate,
  institution,
  quote,
  advisors,
  cover,
}: RecordInput): string | null {
  const match =
    /^https:\/\/([a-z0-9.-]+)\/server\/api\/core\/items\/([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/.exec(
      url,
    );
  if (
    !match ||
    url !== responseUrl ||
    !institution ||
    (institutions.get(match[1]) !== institution &&
      !(match[1] === 'conservancy.umn.edu' && isMinnesotaTwinCities(institution)))
  )
    return 'expected a single DSpace item at the doctoral institution';
  if (
    !object(json) ||
    json.type !== 'item' ||
    json.uuid !== match[2] ||
    json.id !== match[2] ||
    json.inArchive !== true ||
    json.withdrawn !== false ||
    !object(json.metadata)
  )
    return 'missing, withdrawn or mismatched DSpace item';
  if (match[1] === temple) {
    const uri = values(json.metadata, 'dc.identifier.uri');
    if (
      typeof json.handle !== 'string' ||
      !/^20\.500\.12613\/\d+$/.test(json.handle) ||
      uri?.length !== 1 ||
      uri[0].replace(/^http:/, 'https:') !== `https://hdl.handle.net/${json.handle}`
    )
      return 'inconsistent Temple repository handle';
  }
  return checkFields(match[1], json.metadata, graduate, quote, advisors, cover);
}

// Infoscience's citation summary can omit co-supervisors. The publication page
// includes the full DSpace item and unrelated records in its transfer state.
// Read only JSON, without running scripts or following links in the cache.
function epflItems(html: string) {
  const scripts = [
    ...html.matchAll(
      /<script id="dspace-angular-state" type="application\/json">([^<]*)<\/script>/g,
    ),
  ];
  if (scripts.length !== 1) return [];
  const escapes: Record<string, string> = { q: '"', s: "'", a: '&', l: '<', g: '>' };
  let state: unknown;
  try {
    state = JSON.parse(scripts[0][1].replace(/&([qslag]);/g, (_, key: string) => escapes[key]));
  } catch {
    return [];
  }
  for (const key of ['NGRX_STATE', 'core', 'cache/object']) {
    if (!object(state)) return [];
    state = state[key];
  }
  if (!object(state)) return [];
  return Object.values(state)
    .filter(object)
    .map((slot) => slot.data)
    .filter(object);
}

export function checkEPFLRecord({
  url,
  responseUrl,
  html,
  graduate,
  institution,
  year,
  quote,
  advisors,
}: Omit<RecordInput, 'json' | 'cover'> & { html: string; year?: number }): string | null {
  const uuid =
    /^https:\/\/infoscience\.epfl\.ch\/entities\/publication\/([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/.exec(
      responseUrl,
    )?.[1];
  const handle = /^https:\/\/infoscience\.epfl\.ch\/handle\/(20\.500\.14299\/\d+)$/.exec(url)?.[1];
  if (
    !uuid ||
    (!handle && url !== responseUrl) ||
    !/^(?:epfl|(?:ecole polytechnique federale de lausanne|swiss federal institute of technology lausanne)(?: epfl)?)$/.test(
      fold(institution ?? ''),
    )
  )
    return 'expected an EPFL Infoscience publication';
  const matches = epflItems(html).filter(
    (item) => item.uuid === uuid || item.id === uuid || (handle && item.handle === handle),
  );
  const item = matches[0];
  if (
    matches.length !== 1 ||
    item.id !== uuid ||
    item.uuid !== uuid ||
    item.type !== 'item' ||
    item.entityType !== 'Publication' ||
    item.isArchived !== true ||
    item.isWithdrawn !== false ||
    item.isDiscoverable !== true ||
    typeof item.handle !== 'string' ||
    !/^20\.500\.14299\/\d+$/.test(item.handle) ||
    (handle && item.handle !== handle) ||
    !object(item.metadata)
  )
    return 'missing, ambiguous or mismatched EPFL item';
  const metadata = item.metadata;
  const single = (key: string) => {
    const list = values(metadata, key);
    return list?.length === 1 ? list[0] : undefined;
  };
  const number = single('epfl.thesis.number');
  const issued = single('dc.date.issued');
  if (
    single('dspace.entity.type') !== 'Publication' ||
    single('dc.publisher') !== 'EPFL' ||
    single('dc.identifier.uri') !== `https://${epfl}/handle/${item.handle}` ||
    !number ||
    !/^\d+$/.test(number) ||
    single('dc.identifier.doi') !== `10.5075/epfl-thesis-${number}` ||
    !single('dc.title') ||
    !single('dc.contributor.author') ||
    !issued ||
    !/^\d{4}$/.test(issued) ||
    // The catalog date can precede or follow conferral. Never infer a degree year here.
    (year !== undefined && Math.abs(Number(issued) - year) > 1)
  )
    return 'inconsistent EPFL thesis identifiers, author or date';
  if (
    !('dc.contributor.advisor' in metadata) ||
    Object.keys(metadata).some(
      (key) => key !== 'dc.contributor.advisor' && /advis[eo]r|supervis|chair|director/i.test(key),
    )
  )
    return 'expected the complete EPFL advisor field';
  return checkFields(epfl, metadata, graduate, quote, advisors);
}

function checkFields(
  host: string,
  metadata: Record<string, unknown>,
  graduate: string,
  quote: string,
  advisors: string[],
  cover?: string,
): string | null {
  if (!doctoralItem(host, metadata)) return 'missing or inconsistent doctoral degree';
  const authors = values(metadata, 'dc.contributor.author');
  const creators = values(metadata, 'dc.creator');
  if (!authors || !creators || authors.length + creators.length !== 1)
    return 'missing or ambiguous thesis author';
  const author = nameTokens(authors[0] ?? creators[0]);
  if (author.length < 2 || !namesMatch(nameTokens(graduate), author))
    return 'thesis author does not match roster name';
  const keys = [...advisorKeys, 'cam.supervisor'].filter((key) => key in metadata);
  // The Cornell Graduate School designates the special committee chair as
  // dissertation supervisor. Other committee members have no such designation.
  // https://gradschool.cornell.edu/academic-progress/degrees-fields/research-degree-requirements/nominating-your-special-committee/
  if (host === cornell) {
    if (
      keys.length ||
      values(metadata, chair)?.length !== 1 ||
      Object.keys(metadata).some((k) => k !== chair && /chair|supervisor|advis[eo]r/i.test(k))
    )
      return 'expected one Cornell dissertation chair and no competing supervision fields';
    keys.push(chair);
  }
  if ((host === cambridge) !== keys.includes('cam.supervisor'))
    return 'wrong campus supervisor field';
  const minnesota = host === 'conservancy.umn.edu';
  if (keys.length !== (minnesota ? 0 : 1)) return 'missing or ambiguous thesis advisor field';
  const griffithItem = host === griffith;
  if (griffithItem && keys[0] !== 'dc.contributor.advisor')
    return 'missing Griffith primary advisor';
  // A numbered or secondary supervisor field must not silently disappear.
  // Use the dissertation itself for unrecognized combinations of labels.
  if (
    Object.keys(metadata).some(
      (key) =>
        /(?:\.contributor\.|^cam\.|^gro\.thesis\.).*(?:supervisor|advis[eo]r)/i.test(key) &&
        !(host === cambridge && key === 'cam.supervisor.orcid') &&
        !(griffithItem && key === otherAdvisor) &&
        key !== keys[0] &&
        key !== 'dc.contributor.supervisoremail',
    )
  )
    return 'additional supervisor field, verify the dissertation';
  const advisorKey = keys[0];
  const primary = minnesota
    ? minnesotaAdvisors(metadata, quote, author, cover)
    : values(metadata, advisorKey);
  if (minnesota && !primary)
    return 'verify the Minnesota doctoral clause and corresponding title page';
  // Griffith starts each ordered field at place 0. A co-supervisor must
  // never substitute for an absent primary supervisor.
  const secondary = griffithItem ? values(metadata, otherAdvisor) : [];
  if (!primary?.length || !secondary) return 'invalid thesis advisor field';
  const fields = [...primary, ...secondary];
  if (fields.length !== advisors.length) return 'missing or incomplete thesis advisor list';
  // A separate Cambridge identifier field sometimes repeats a subset of
  // the supervisors. It must never introduce a name omitted from the list.
  if (host === cambridge) {
    const identifiers = values(metadata, 'cam.supervisor.orcid');
    if (
      !identifiers ||
      identifiers.some((value) => {
        const name = /^(.+) \[(?:\d{4}-){3}\d{3}[\dX]\]$/.exec(value)?.[1];
        return !name || !fields.includes(name);
      })
    )
      return 'unmatched Cambridge supervisor identifier';
  }
  // Some Iowa State records put the whole program of study committee under
  // dc.contributor.advisor. The title page identifies the major professors.
  if (host === 'dr.lib.iastate.edu' && fields.length > 1)
    return 'check the Iowa State title page for major professors';
  // Compare every original metadata label and value. No free-text fallback
  // to an abstract, committee member, related item or acknowledgement.
  if (
    !minnesota &&
    quote.trim().replace(/\s+/g, ' ') !==
      fields
        .map((name, index) => `${index < primary.length ? advisorKey : otherAdvisor} ${name}`)
        .join(' ')
        .replace(/\s+/g, ' ')
  )
    return 'quote does not match the ordered advisor fields';
  const seen = new Set<string>();
  for (const [i, field] of fields.entries()) {
    const parts = field.split(',').map((s) => s.trim());
    const name = fold(parts.reverse().join(' '));
    if (
      parts.length > 2 ||
      parts.includes('') ||
      /[;&@]|\band\b/i.test(field) ||
      !name.includes(' ') ||
      name !== fold(advisors[i]) ||
      seen.has(name)
    )
      return 'ambiguous, repeated or mismatched advisor';
    if (namesMatch(nameTokens(field), author)) return 'thesis author listed as advisor';
    seen.add(name);
  }
  return null;
}

// Older DASH PDFs use a signed numeric asset key in place of the UUID.
// The directory shards repeat the first six digits of the key. Never
// record these temporary URLs as evidence.
function harvardAsset(url: string): boolean {
  if (
    !/^https:\/\/cf\d+\.cdn\.4science\.cloud\/4s-assetstore-prod--harvard--dash\/(\d{2})\/(\d{2})\/(\d{2})\/\1\2\3\d{25,34}\?[^#]+$/.test(
      url,
    )
  )
    return false;
  const params = new URL(url).searchParams;
  return ['Signature', 'Expires', 'Key-Pair-Id'].every((key) => params.get(key));
}

// Some DASH items list the whole committee as dc.contributor.advisor.
// Use only the signed-off dissertation's own abstract heading, following
// the title and copyright pages. A DASH cover sheet can precede the title.
export function checkHarvardDissertation({
  url,
  responseUrl,
  graduate,
  institution,
  year,
  page,
  quote,
  advisors,
}: Omit<RecordInput, 'json' | 'cover'> & { year?: number; page: string }): string | null {
  const bitstream = (u: string) =>
    /^https:\/\/dash\.harvard\.edu\/(?:server\/api\/core\/)?bitstreams\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\/(?:content|download)$/.exec(
      u,
    )?.[1];
  const id = bitstream(url);
  // DASH redirects to the Harvard store. A link from another repository
  // on the same CDN or to a different bitstream is insufficient.
  const destination =
    bitstream(responseUrl) ??
    /^https:\/\/cf\d+\.cdn\.4science\.cloud\/4s-assetstore-prod--harvard--dash\/cited-documents\/([\da-f-]+)\/[\da-f]{64}\.pdf(?:\?[^#]*)?$/.exec(
      responseUrl,
    )?.[1];
  if (
    !id ||
    (destination !== id && !harvardAsset(responseUrl)) ||
    institution !== 'Harvard University' ||
    !year
  )
    return 'expected a dated Harvard DASH dissertation PDF';

  const compact = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
  const pages = page.split('\f', 5);
  const titles = pages
    .slice(0, 2)
    .map(compact)
    .map((text) =>
      /^(.+?) A dissertation presented by (.{3,100}?) to The .+? for the degree of Doctor of Philosophy .+? Harvard University Cambridge, Massachusetts [A-Za-z]+ (?:\d{1,2}, )?(\d{4})$/i.exec(
        text,
      ),
    );
  const index = titles.findIndex(Boolean);
  const title = titles[index];
  if (!title || titles.filter(Boolean).length !== 1 || Number(title[3]) !== year)
    return 'missing or ambiguous Harvard doctoral title page';
  const author = fold(title[2]).split(' ');
  const expected = fold(graduate.split(' - ')[0]).split(' ');
  const middle = author.slice(1, -1);
  if (
    expected.length < 2 ||
    expected[0] !== author[0] ||
    expected.at(-1) !== author.at(-1) ||
    expected
      .slice(1, -1)
      .some((part, i) => (part.length === 1 ? middle[i]?.[0] !== part : middle[i] !== part))
  )
    return 'different Harvard dissertation author';

  const [role, student, heading] = (pages[index + 2] ?? '')
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map(compact);
  const names =
    /^Dissertation Advisors?: (.+)$/.exec(role)?.[1] ?? /^(.+) Research Advisor$/.exec(role)?.[1];
  const titleKey = (text: string) => fold(text).replaceAll(' ', '');
  if (
    !names ||
    !titleKey(title[1]) ||
    student?.replace(/^Author: /, '') !== title[2] ||
    !heading ||
    titleKey(heading.split(/ Abstract\b/)[0]) !== titleKey(title[1])
  )
    return 'expected the author and dissertation title beside the Harvard advisor heading';
  // An embedded Type 3 font can extract č as £ inside a name. Require
  // the reviewed spelling (including the caron) in both quote and list.
  const printed = (s: string) => s.replace(/(?<=\p{L})£(?=\p{L})/gu, 'č');
  const list = printed(names)
    .split(/, (?:and )?| and /)
    .map((s) => s.replace(/^(?:Professor|Dr\.) /, ''));
  const plural = /^Dissertation Advisors:/.test(role);
  if (
    printed(role) !== compact(quote) ||
    list.length !== advisors.length ||
    new Set(list.map(fold)).size !== list.length ||
    plural !== list.length > 1 ||
    list.some((s, i) => !s.includes(' ') || s !== compact(advisors[i]))
  )
    return 'expected the complete Harvard advisor heading in printed order';
  return null;
}

// Some older eCommons items omit the degree and chair from the catalog.
// Match both the signed approval page and the immediately following PhD
// title page. A mention in the body cannot supply the role or the degree.
export function checkCornellApproval({
  url,
  responseUrl,
  graduate,
  institution,
  quote,
  advisors,
  page,
}: Omit<RecordInput, 'json' | 'cover'> & { page: string }): string | null {
  // eCommons sends some PDFs to a signed file under its own asset store.
  // Save only the permanent source URL, never the redirect query.
  const asset =
    /^https:\/\/cf\d+\.cdn\.4science\.cloud\/4s-assetstore-prod--cornell--ecommons\/(?:\d{2}\/){3}\d+\?/.test(
      responseUrl,
    );
  if (
    (url !== responseUrl && !asset) ||
    institution !== institutions.get(cornell) ||
    !/^https:\/\/ecommons\.cornell\.edu\/server\/api\/core\/bitstreams\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\/content$/.test(
      url,
    )
  )
    return 'expected a Cornell dissertation PDF';
  const [approval, cover] = page.split('\f', 2).map((s) => s.replace(/\s+/g, ' ').trim());
  const match =
    /^(.+) by ([\p{L}\p{M} .’'-]+) This thesis\/dissertation document has been electronically approved by the following individuals: (([\p{L}\p{M} .’'-]+),\s*([\p{L}\p{M} .’'-]+) \(Chairperson\))(?: [\p{L}\p{M} .,’'-]+ \(Minor Member\)){2,}$/u.exec(
      approval,
    );
  if (!match || !cover) return 'missing Cornell special committee approval';
  const [, title, author, role, family, given] = match;
  const header =
    title +
    ' A Dissertation Presented to the Faculty of the Graduate School of Cornell University In Partial Fulfillment of the Requirements for the Degree of Doctor of Philosophy by ';
  if (
    !cover.toLowerCase().startsWith(header.toLowerCase()) ||
    cover.slice(header.length).replace(/ [A-Za-z]+ \d{4}$/, '') !== author ||
    nameTokens(author).length < 2 ||
    !namesMatch(nameTokens(graduate), nameTokens(author))
  )
    return 'Cornell doctoral title page or author mismatch';
  if (
    advisors.length !== 1 ||
    !family.trim() ||
    !given.trim() ||
    role !== quote.trim().replace(/\s+/g, ' ') ||
    fold(`${given} ${family}`) !== fold(advisors[0]) ||
    namesMatch(nameTokens(advisors[0]), nameTokens(author))
  )
    return 'Cornell chair does not match approval';
  return null;
}
