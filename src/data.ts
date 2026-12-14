import fieldOverridesJson from './field-overrides.json' with { type: 'json' };
export interface Honor {
  name: string;
  organization?: string;
  category?: string;
  /** Present on every stored honor; null when the awarding year is unknown. */
  year?: number | null;
  source?: string;
}

export interface RosterEntry {
  id: string;
  name: string;
  university: string;
  institutionType?: string;
  city?: string;
  state?: string;
  country?: string;
  department?: string;
  rank?: string;
  track?: string;
  vietnameseName?: string;
  /** Vietnamese form inferred from the romanized name (order and diacritics), not sourced. */
  vietnameseNameInferred?: string;
  researchAreas?: string[];
  honors?: Honor[];
  /** A completed postdoc, recorded as education. A current postdoc is not eligible for the roster. */
  postdocInstitution?: string;
  phdInstitution?: string;
  phdYear?: number;
  /** Doctoral advisors named by an official or self-published source, in the source's order. */
  phdAdvisors?: string[];
  mdInstitution?: string;
  undergradInstitution?: string;
  undergradYear?: number;
  msInstitution?: string;
  profileUrl?: string;
  websiteUrl?: string;
  scholarUrl?: string;
  linkedinUrl?: string;
  /** Fields supplied through a direct owner/community update; automated scouting must preserve them. */
  directFields?: string[];
  /** False when the appointment has reliable evidence but lacks an official current profile. */
  confirmed?: boolean;
  /** Not stored in data.json: merged in from updates.json (see withUpdates). */
  lastUpdatedAt?: string;
  portrait?: string;
  portraitSource?: string;
}

export type Roster = RosterEntry[];

/** public/updates.json: when each entry's stored facts last changed, keyed by id. Written only by
 * scripts/stamp-updates.ts, so roster edits don't carry a timestamp line. */
export type RosterUpdates = Record<string, string>;

export function withUpdates(roster: Roster, updates: RosterUpdates): Roster {
  return roster.map((person) =>
    updates[person.id] ? { ...person, lastUpdatedAt: updates[person.id] } : person,
  );
}

import { almaMaterInfo, almaMaterSearchTerms, canonicalAlmaMater } from './alma-mater.ts';
import { COUNTRY_FLAGS, COUNTRY_TO_CONTINENT, TRACKS } from './roster-constants.ts';
import {
  type AcademicRelationship,
  isDirectionalRelationship,
  type RelationshipDatabase,
} from './relationships.ts';
import { cacheBusterQuery, isUnitedStates, stripDiacritics } from './utils.ts';
export {
  COUNTRY_FLAGS,
  COUNTRY_TO_CONTINENT,
  INSTITUTION_TYPES,
  LOCATION_LABELS,
  LOCATIONS,
  RANKS,
  TRACKS,
} from './roster-constants.ts';

let rosterPromise: Promise<Roster> | null = null;
let relationshipsPromise: Promise<RelationshipDatabase> | null = null;
const relationshipIndexCache = new WeakMap<
  RelationshipDatabase,
  Map<string, AcademicRelationship[]>
>();

function getRelationshipIndex(database: RelationshipDatabase): Map<string, AcademicRelationship[]> {
  let index = relationshipIndexCache.get(database);
  if (index) return index;
  index = new Map();
  for (const rel of database.relationships) {
    for (const id of [rel.sourceId, rel.targetId]) {
      let list = index.get(id);
      if (!list) {
        list = [];
        index.set(id, list);
      }
      list.push(rel);
    }
  }
  relationshipIndexCache.set(database, index);
  return index;
}

export function institutionTypeOf(person: Pick<RosterEntry, 'institutionType'>): string {
  return person.institutionType || 'University';
}

const GOV_POLICY_TYPES = new Set([
  'Government & defense',
  'National laboratory',
  'Policy & international organization',
  'Think tank',
]);
const GOV_POLICY_TRACKS = new Set(['Government & Defense', 'Policy & Think Tank']);
const EXTRA_LAB_TYPES = new Set([
  'Public research institute',
  'Independent nonprofit research institute',
]);

export function isGovPolicyEntry(person: Pick<RosterEntry, 'institutionType' | 'track'>): boolean {
  return (
    GOV_POLICY_TYPES.has(institutionTypeOf(person)) ||
    (person.track !== undefined && GOV_POLICY_TRACKS.has(person.track))
  );
}

export function isLabEntry(person: Pick<RosterEntry, 'institutionType' | 'track'>): boolean {
  return EXTRA_LAB_TYPES.has(institutionTypeOf(person)) || isGovPolicyEntry(person);
}

export function isCorporatePolicyEntry(
  person: Pick<RosterEntry, 'institutionType' | 'track'>,
): boolean {
  const type = institutionTypeOf(person);
  return type === 'Corporate research lab' || person.track === 'Industry Research';
}

export interface IndexedField {
  text: string;
  words: string[];
}

export interface SearchIndex {
  roster: Roster;
  fieldsByPerson: WeakMap<RosterEntry, IndexedField[]>;
}

const searchIndexCache = new WeakMap<Roster, SearchIndex>();
const WORD_SEPARATOR = /[^\p{L}\p{N}]+/u;

function wordsOf(text: string): string[] {
  return text.split(WORD_SEPARATOR).filter(Boolean);
}

function searchableFields(person: RosterEntry) {
  return [
    displayName(person.name),
    vietnameseName(person),
    person.university,
    person.institutionType,
    person.city,
    person.state,
    person.country,
    person.department,
    person.rank,
    canonicalRank(person),
    healthSubfieldOf(person),
    person.postdocInstitution,
    person.phdInstitution,
    person.mdInstitution,
    person.undergradInstitution,
    person.msInstitution,
    ...degreeSearchTerms(person),
    ...(person.researchAreas ?? []),
    ...(person.honors ?? []).flatMap((honor) => [honor.name, honor.organization]),
  ];
}

// Acronyms and Vietnamese names of known Vietnamese alma maters (HCMUS, Bách khoa Hà Nội).
function degreeSearchTerms(person: RosterEntry): string[] {
  return [
    person.undergradInstitution,
    person.msInstitution,
    person.phdInstitution,
    person.mdInstitution,
    person.postdocInstitution,
  ].flatMap(almaMaterSearchTerms);
}

function normalizeSearchText(value: unknown): string {
  return stripDiacritics(String(value).toLowerCase());
}

function indexPersonFields(person: RosterEntry): IndexedField[] {
  return searchableFields(person)
    .filter(isPresent)
    .map((value) => {
      const text = normalizeSearchText(value);
      return { text, words: wordsOf(text) };
    });
}

function searchFieldsFor(index: SearchIndex, person: RosterEntry): IndexedField[] {
  const cached = index.fieldsByPerson.get(person);
  if (cached) return cached;
  const fields = indexPersonFields(person);
  index.fieldsByPerson.set(person, fields);
  return fields;
}

export function buildSearchIndex(roster: Roster): SearchIndex {
  const cachedIndex = searchIndexCache.get(roster);
  if (cachedIndex) return cachedIndex;
  const index: SearchIndex = {
    roster,
    fieldsByPerson: new WeakMap(
      roster.map((person): [RosterEntry, IndexedField[]] => [person, indexPersonFields(person)]),
    ),
  };
  searchIndexCache.set(roster, index);
  return index;
}

export function loadRoster(): Promise<Roster> {
  if (rosterPromise) return rosterPromise;
  const cacheBuster = cacheBusterQuery();
  rosterPromise = Promise.all([
    fetch(`${import.meta.env.BASE_URL}data.json${cacheBuster}`),
    // Update dates are optional decoration: the directory still works without them.
    fetch(`${import.meta.env.BASE_URL}updates.json${cacheBuster}`)
      .then((response) => (response.ok ? (response.json() as Promise<RosterUpdates>) : {}))
      .catch(() => ({})),
  ])
    .then(async ([res, updates]) => {
      if (!res.ok) throw new Error(`Failed to load data.json: ${res.status}`);
      return withUpdates((await res.json()) as Roster, updates);
    })
    .catch((err) => {
      rosterPromise = null;
      throw err;
    });
  return rosterPromise;
}

export type Sector = 'academia' | 'labs' | 'industry';
export const SECTORS: readonly Sector[] = ['academia', 'labs', 'industry'];
export const SECTOR_LABELS: Record<Sector, string> = {
  academia: 'Academia',
  labs: 'Gov & Labs',
  industry: 'Industry',
};

// The one directory sector an entry belongs to, derived from institutionType and track (never
// stored). Corporate research labs are Industry. Every other non-University entry (public and
// nonprofit research institutes, national laboratories, government & defense, policy, think tanks,
// by type or track) is Gov & Labs. Everything else (University entries) is Academia.
export function sectorOf(person: Pick<RosterEntry, 'institutionType' | 'track'>): Sector {
  if (isCorporatePolicyEntry(person) && !isLabEntry(person)) return 'industry';
  if (isGovPolicyEntry(person) || institutionTypeOf(person) !== 'University') return 'labs';
  return 'academia';
}

export function loadRelationships(): Promise<RelationshipDatabase> {
  if (relationshipsPromise) return relationshipsPromise;
  relationshipsPromise = fetch(`${import.meta.env.BASE_URL}relationships.json${cacheBusterQuery()}`)
    .then((res) => {
      if (!res.ok) throw new Error(`Failed to load relationships.json: ${res.status}`);
      return res.json() as Promise<RelationshipDatabase>;
    })
    .catch(() => {
      relationshipsPromise = null;
      return { version: 1, updatedAt: new Date(0).toISOString(), relationships: [] };
    });
  return relationshipsPromise;
}

// filter(Boolean) doesn't narrow `(string | undefined)[]` to `string[]`, and every unique*()
// helper needs exactly that, so the narrowing predicate lives here once.
function isPresent(value: string | undefined | null): value is string {
  return Boolean(value);
}

function sortedUnique(values: (string | undefined)[]): string[] {
  return [...new Set(values.filter(isPresent))].sort();
}

export function uniqueStates(roster: Roster): string[] {
  return sortedUnique(roster.map((p) => canonicalState(p.state, p.country)));
}

export function uniqueDepartments(roster: Roster): string[] {
  return sortedUnique(roster.map((p) => p.department));
}

export function uniqueCities(roster: Roster): string[] {
  return sortedUnique(roster.map((p) => p.city));
}

export function uniqueRanks(roster: Roster): string[] {
  return sortedUnique(roster.map(canonicalRank));
}

// Keep official university names in the roster and search index. Established aliases take
// precedence; otherwise a terminal " University" is abbreviated in the compact card display.
const UNIVERSITY_DISPLAY_NAMES = new Map([
  ['Pennsylvania State University', 'Penn State'],
  ['Penn State University', 'Penn State'],
  ['Brown University', 'Brown'],
  ['Carnegie Mellon University', 'Carnegie Mellon'],
  ['Columbia University', 'Columbia'],
  ['Cornell University', 'Cornell'],
  ['Duke University', 'Duke'],
  ['Harvard University', 'Harvard'],
  ['Johns Hopkins University', 'Johns Hopkins'],
  ['Massachusetts Institute of Technology', 'MIT'],
  ['New York University', 'NYU'],
  ['Northwestern University', 'Northwestern'],
  ['Princeton University', 'Princeton'],
  ['Rice University', 'Rice'],
  ['Stanford University', 'Stanford'],
  ['Yale University', 'Yale'],
]);

export function displayUniversity(university?: string): string | undefined {
  if (!university) return undefined;
  return UNIVERSITY_DISPLAY_NAMES.get(university) ?? university.replace(/ University$/, ' Univ.');
}

// Profile routes use immutable roster IDs so name corrections do not change public URLs.
export function personPath(id: string): string {
  return `people/${id}.html`;
}

function slugify(value: string): string {
  return stripDiacritics(value)
    .replace(/[łŁ]/g, 'l')
    .replace(/[øØ]/g, 'o')
    .replace(/ß/g, 'ss')
    .replace(/[\u02bb\u2018\u2019]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function fieldSlug(field: string): string {
  return slugify(field);
}

export function regionSlug(region: string): string {
  return slugify(region);
}

export function fieldPath(field: string): string {
  return `fields/${fieldSlug(field)}.html`;
}

export function regionPath(region: string): string {
  return `regions/${regionSlug(region)}.html`;
}

export function universityPath(university: string): string {
  return `universities/${regionSlug(university)}.html`;
}

export function fieldRegionPath(field: string, region: string): string {
  return `regions/${regionSlug(region)}/${fieldSlug(field)}.html`;
}

export const MIN_ROSTER_HUB_SIZE = 3;
export const MIN_INDEXABLE_HUB_SIZE = 10;
export const ROSTER_CONTINENTS = [
  'North America',
  'Europe',
  'Australasia',
  'Asia',
  'South America',
  'Africa',
] as const;

export function hasEnoughPeopleForRosterHub(memberCount: number): boolean {
  return memberCount >= MIN_ROSTER_HUB_SIZE;
}

export function hasEnoughPeopleForIndexedHub(memberCount: number): boolean {
  return memberCount >= MIN_INDEXABLE_HUB_SIZE;
}

// The displayed title combines the stored career level (`rank`, one of RANKS) with the track, so
// a Clinical-track Assistant Professor reads "Assistant Clinical Professor". Nothing is converted
// between systems: a Lecturer stays a Lecturer.
export function canonicalRank(person: Pick<RosterEntry, 'track' | 'rank'>): string | undefined {
  const { rank, track } = person;
  if (track === 'Emeritus') return rank ? `${rank} Emeritus` : 'Emeritus';
  if (!rank) return track;
  const qualifier =
    track === 'Teaching' || track === 'Clinical' || track === 'Research' ? track : '';
  if (qualifier && rank === 'Professor') return `${qualifier} Professor`;
  if (qualifier && (rank === 'Assistant Professor' || rank === 'Associate Professor'))
    return rank.replace(' Professor', ` ${qualifier} Professor`);
  return rank;
}

// The roster's canonical `name` stays in the form used by the institution. This companion
// display form puts a recognizable Vietnamese family name first and adds only high-confidence
// surname diacritics. A record may provide `vietnameseName` when an authoritative source gives
// the person's complete Vietnamese name; otherwise initials are deliberately preserved.
const VIETNAMESE_SURNAMES = new Map([
  ['Bui', 'Bùi'],
  ['Cao', 'Cao'],
  ['Chau', 'Châu'],
  ['Dang', 'Đặng'],
  ['Dao', 'Đào'],
  ['Dinh', 'Đinh'],
  ['Do', 'Đỗ'],
  ['Doan', 'Đoàn'],
  ['Duong', 'Dương'],
  ['Ha', 'Hà'],
  ['Ho', 'Hồ'],
  ['Hoang', 'Hoàng'],
  ['Huynh', 'Huỳnh'],
  ['Lam', 'Lâm'],
  ['Le', 'Lê'],
  ['Ly', 'Lý'],
  ['Mai', 'Mai'],
  ['Ngo', 'Ngô'],
  ['Nguyen', 'Nguyễn'],
  ['Pham', 'Phạm'],
  ['Phan', 'Phan'],
  ['Ta', 'Tạ'],
  ['To', 'Tô'],
  ['Tran', 'Trần'],
  ['Trinh', 'Trịnh'],
  ['Truong', 'Trương'],
  ['Vo', 'Võ'],
  ['Vu', 'Vũ'],
  ['Vuong', 'Vương'],
]);

// Hoisted to module scope: this runs once per rendered entry, and rebuilding a ~100-entry Map
// on every call showed up in profile/list rendering.
const VIETNAMESE_GIVEN_NAME_MARKS = new Map([
  ['Anh', 'Anh'],
  ['Bach', 'Bạch'],
  ['Bao', 'Bảo'],
  ['Bich', 'Bích'],
  ['Binh', 'Bình'],
  ['Chinh', 'Chính'],
  ['Chung', 'Chung'],
  ['Cuong', 'Cường'],
  ['Dat', 'Đạt'],
  ['Danh', 'Danh'],
  ['Dam', 'Đàm'],
  ['Dau', 'Đậu'],
  ['Diep', 'Diệp'],
  ['Diem', 'Diễm'],
  ['Dien', 'Điền'],
  ['Dinh', 'Đình'],
  ['Doan', 'Đoàn'],
  ['Duc', 'Đức'],
  ['Duy', 'Duy'],
  ['Giao', 'Giao'],
  ['Giang', 'Giang'],
  ['Hai', 'Hải'],
  ['Han', 'Hân'],
  ['Hanh', 'Hạnh'],
  ['Hang', 'Hằng'],
  ['Hau', 'Hậu'],
  ['Ha', 'Hà'],
  ['Hieu', 'Hiếu'],
  ['Hiep', 'Hiệp'],
  ['Hien', 'Hiền'],
  ['Hoai', 'Hoài'],
  ['Hoa', 'Hoa'],
  ['Hong', 'Hồng'],
  ['Hoang', 'Hoàng'],
  ['Hop', 'Hợp'],
  ['Huong', 'Hương'],
  ['Huyen', 'Huyền'],
  ['Huu', 'Hữu'],
  ['Khai', 'Khải'],
  ['Khanh', 'Khánh'],
  ['Khang', 'Khang'],
  ['Khiem', 'Khiêm'],
  ['Khoa', 'Khoa'],
  ['Khuong', 'Khương'],
  ['Kieu', 'Kiều'],
  ['Lan', 'Lan'],
  ['Lap', 'Lập'],
  ['Lien', 'Liên'],
  ['Liem', 'Liêm'],
  ['Linh', 'Linh'],
  ['Loan', 'Loan'],
  ['Loi', 'Lợi'],
  ['Long', 'Long'],
  ['Luan', 'Luân'],
  ['Mai', 'Mai'],
  ['Manh', 'Mạnh'],
  ['Minh', 'Minh'],
  ['Ngan', 'Ngân'],
  ['Nghia', 'Nghĩa'],
  ['Nghiem', 'Nghiêm'],
  ['Ngoc', 'Ngọc'],
  ['Nhung', 'Nhung'],
  ['Nhu', 'Như'],
  ['Nhat', 'Nhật'],
  ['Phat', 'Phát'],
  ['Phu', 'Phú'],
  ['Phuc', 'Phúc'],
  ['Phuong', 'Phương'],
  ['Phuoc', 'Phước'],
  ['Phong', 'Phong'],
  ['Quang', 'Quang'],
  ['Quan', 'Quân'],
  ['Quoc', 'Quốc'],
  ['Quyen', 'Quyền'],
  ['Quynh', 'Quỳnh'],
  ['Sang', 'Sáng'],
  ['Son', 'Sơn'],
  ['Tai', 'Tài'],
  ['Tam', 'Tâm'],
  ['Tan', 'Tân'],
  ['Thang', 'Thắng'],
  ['Thao', 'Thảo'],
  ['Thien', 'Thiện'],
  ['Thinh', 'Thịnh'],
  ['Tho', 'Thọ'],
  ['Thai', 'Thái'],
  ['Thuan', 'Thuận'],
  ['Thuc', 'Thức'],
  ['Tien', 'Tiến'],
  ['Toan', 'Toàn'],
  ['Tram', 'Trâm'],
  ['Trieu', 'Triều'],
  ['Trong', 'Trọng'],
  ['Trung', 'Trung'],
  ['Truong', 'Trường'],
  ['Tuan', 'Tuấn'],
  ['Tung', 'Tùng'],
  ['Tuyen', 'Tuyền'],
  ['Uyen', 'Uyên'],
  ['Vi', 'Vi'],
  ['Viet', 'Việt'],
  ['Vinh', 'Vinh'],
  ['Vu', 'Vũ'],
  ['Xuan', 'Xuân'],
  ['Yen', 'Yến'],
]);

function vietnameseGivenNames(value: string): string {
  return value.replace(
    /(?<!\p{L})[A-Za-z]+(?!\p{L})/gu,
    (token) => VIETNAMESE_GIVEN_NAME_MARKS.get(token) ?? token,
  );
}

function surnameKey(token: string): string {
  return stripDiacritics(token.replace(/[.,]/g, ''));
}

// True when a stored `name` has a recognized Vietnamese surname as its first token and a
// non-surname last token — a strong signal it was entered surname-first (Vietnamese order)
// instead of the roster's "First (Middle) Last" convention. Flags for maintainer review, not an
// infallible test: some people's actual surname just isn't in VIETNAMESE_SURNAMES (e.g. "Nghiem",
// "Phung"), and some names carry a preserved maiden name rather than a swapped surname.
export function looksSurnameFirst(name: string): boolean {
  const tokens = name.split(' - ')[0].split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return false;
  const firstKey = surnameKey(tokens[0] ?? '');
  const lastKey = surnameKey(tokens.at(-1) ?? '');
  return VIETNAMESE_SURNAMES.has(firstKey) && !VIETNAMESE_SURNAMES.has(lastKey);
}

export function vietnameseName(person: RosterEntry): string {
  if (person.vietnameseName?.trim()) return person.vietnameseName.trim();
  if (person.vietnameseNameInferred?.trim()) return person.vietnameseNameInferred.trim();
  const current = displayName(person.name).trim();
  const tokens = current.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return vietnameseGivenNames(current);
  const firstKey = surnameKey(tokens[0] ?? '');
  const lastKey = surnameKey(tokens.at(-1) ?? '');
  if (VIETNAMESE_SURNAMES.has(lastKey)) {
    return vietnameseGivenNames(
      `${VIETNAMESE_SURNAMES.get(lastKey)} ${tokens.slice(0, -1).reverse().join(' ')}`,
    );
  }
  if (VIETNAMESE_SURNAMES.has(firstKey)) {
    return vietnameseGivenNames(
      `${VIETNAMESE_SURNAMES.get(firstKey)} ${tokens.slice(1).join(' ')}`,
    );
  }
  return vietnameseGivenNames(current);
}

export function uniqueResearchAreas(roster: Roster): string[] {
  return sortedUnique(roster.flatMap((p) => p.researchAreas ?? []));
}

// Employment tracks a roster entry can carry. Institution type is modeled separately: Research
// can cover stable faculty-level university appointments and permanent faculty-equivalent roles at
// eligible public or independent nonprofit scholarly institutes. Corporate research labs remain
// outside the roster. Tenure-line means tenure-track or already tenured.
// Teaching means a full-time, continuing/permanent non-tenure-track teaching appointment, including
// stable Professor of Practice and equivalent appointments. Research and Clinical are stable faculty
// or faculty-equivalent appointments in their respective institutional tracks; their exact title
// remains in `rank`. Emeritus means a formally conferred
// emeritus title after a tenure-line career — plain retirement without the conferred title doesn't
// qualify. None includes adjunct, visiting, postdoctoral, affiliate, or other term-limited or
// part-time positions; those stay excluded from the roster. See ROSTER_MAINTENANCE.md.
// Continent/region values supported by structured location queries and the second
// ("by continent") section of the visible location dropdown.

export function countryFlag(country?: string | null): string {
  if (!country) return '🇺🇸';
  return COUNTRY_FLAGS[country] || '🌐';
}

export function continentOf(country?: string | null): string {
  if (!country) return 'North America';
  return COUNTRY_TO_CONTINENT[country] || 'Other';
}

const TEXT_COLLATOR = new Intl.Collator();

export function locationMatches(person: Pick<RosterEntry, 'country'>, location?: string): boolean {
  if (!location || location === 'World' || location === 'all') return true;
  const country = person.country || 'United States';
  const loc = location.toLowerCase();
  if (loc === 'us' || loc === 'united states' || loc === 'usa') {
    return isUnitedStates(country);
  }
  // Country names are also valid location values for the country-based dropdown. Keep
  // this check before the continent fallback so a country is never treated as an unknown
  // continent and filtered to zero results.
  if (country.toLowerCase() === loc) return true;
  return continentOf(country).toLowerCase() === loc;
}

export function uniqueCountries(roster: Roster): string[] {
  return [...new Set(roster.map((p) => p.country || 'United States'))].sort();
}

// The broad fields used by the roster, shown even before each field has entries.
export const FIELDS = [
  'Agricultural & Natural Resource Sciences',
  'Arts & Design',
  'Biological & Biomedical Sciences',
  'Business & Economics',
  'Chemistry',
  'Computer & Information Sciences',
  'Earth & Environmental Sciences',
  'Education',
  'Engineering',
  'Health Sciences',
  'Humanities',
  'Law & Public Affairs',
  'Mathematics',
  'Physics & Astronomy',
  'Social & Behavioral Sciences',
  'Statistics & Data Science',
  'Others',
];

// Health Sciences remains one broad filter, with these derived subfields available for
// identifying medical specialties without fragmenting the main taxonomy.
export const HEALTH_SUBFIELDS = [
  'Clinical Medicine',
  'Public Health',
  'Nursing',
  'Pharmacy',
  'Dentistry',
  'Biomedical Research',
  'Medical Education',
];

// Some department names are structurally ambiguous — the string alone doesn't say which broad
// field they belong to, only the school/unit that actually houses the position does (e.g. a
// department called "Information Studies" is normally Computer & Information Sciences but
// Education at UCLA, whose faculty sit in the School of Education & Information Studies).
// Rather than stretch a regex to guess that exception, it is keyed exactly by
// `department|university` and checked before any regex rule. Add a new row here — instead of a
// generic keyword to FIELD_RULES below — whenever a department's correct field depends on which
// institution it's at, not just the department string.
const FIELD_OVERRIDES = new Map<string, string>(Object.entries(fieldOverridesJson));

// Buckets granular `department` values into the broad fields above. Order matters, and is not
// simply alphabetical or "science before non-science": each rule is placed to win a specific
// ambiguous overlap with the rules below it.
//
// - Health Sciences (incl. pharmacy) precedes Business & Economics and Engineering so
//   "Health Management and Policy" and "Pharmacoengineering ..." aren't misclassified just
//   because they contain "management" / "engineering".
// - Business & Economics precedes Statistics & Data Science and Computer & Information Sciences
//   so a business-school department that happens to mention "data science", "statistics", or
//   "information systems" alongside a business term — e.g. "Business Analytics and Data
//   Science", "Accounting and Information Systems" — is still classified as business. A *bare*
//   generic term with no business qualifier (plain "Information Systems", "Data Science",
//   "Quantitative Methods") deliberately has no rule of its own here: which broad field it
//   belongs to depends on which school/college houses it, not the string alone, so it falls
//   through unclassified for a human to resolve from the person's actual appointment rather
//   than guessed from a keyword (or gets an explicit FIELD_OVERRIDES entry above).
// - Engineering is still ahead of Chemistry so Chemical Engineering is not misclassified.
// - Social & Behavioral Sciences precedes Humanities so area/ethnic/gender-studies departments
//   (Ethnic Studies, Asian American Studies, American Ethnic Studies, Asian-Pacific Studies,
//   Global and International Studies, Women's/Gender/Sexuality Studies, Social and Cultural
//   Analysis) land in Social & Behavioral Sciences even though some of their methods are
//   humanistic — this taxonomy classifies by disciplinary home, not by method. Only "History"
//   itself (bare, or "History of ...") is reserved for Humanities.
const FIELD_RULES = [
  // Kinesiology/exercise-and-sport-science, veterinary, nutrition, dentistry, and
  // audiology/speech-language programs are typically housed in health-sciences colleges, so
  // they're bucketed here rather than getting their own field. "Communication sciences and
  // disorders" is checked here — ahead of Social & Behavioral Sciences' bare "communication"
  // keyword below — so it doesn't get caught by that instead.
  {
    field: 'Health Sciences',
    match:
      /health|medicine|medical sciences|surgery|nursing|public health|epidemiology|pharma|psychiatry|pathology|dermatology|biomedical sciences|cardiovascular|p(?:a)?ediatric|neurology|ophthalmology|family practice|physician assistant|kinesiology|exercise science|sport science|veterinary|nutrition|dietetics|audiology|speech-language pathology|communication sciences and disorders|anatom|toxicology|dentistry|dental|orthodont|dentisterie|radiology|radiolog|optometry|vision science|anesthes|orthop(?:a)?edi|digestive|gastroenterolog|hepatolog|endocrin|diabetes|metabolism/i,
  },
  // Business terms are specific enough (accounting, marketing, entrepreneurship, ...) that
  // false-positive risk is low; "management" is the one generic-sounding term here, which is
  // why Health Sciences above and Agricultural & Natural Resource Sciences' "natural resources"
  // rule are checked first for the science-flavored "X Management" department names that exist.
  {
    field: 'Business & Economics',
    match:
      /business|economic|\bfinanc(?:e|ial|es)\b|accounting|marketing|management|entrepreneurship|\binsurance\b|real estate|human resource|industrial relations|organi[zs]ation|work and organi[zs]ation|supply chain|\blogistics\b|\bMBA\b/i,
  },
  {
    field: 'Computer & Information Sciences',
    match:
      /computer science|computing|informati(?:cs?|que)|information science|information studies|information systems|information technology|cybersecurity|\bIST\b|\bCIS\b|librar(?:y|ies)|machine learning|artificial intelligence|natural language processing|multimedia/i,
  },
  // Stem match (not just "mathematics") so "Mathematical Sciences" — UT Dallas's actual
  // department name — lands here too, without fabricating a different department string.
  { field: 'Mathematics', match: /mathematic|mathématiq|géométrie/i },
  {
    field: 'Statistics & Data Science',
    match: /statistics|biostatistics|operations research|decision sciences|data science/i,
  },
  // "materials science" alone (no "engineering" in the name) still lands here — combined
  // "Materials Science and Engineering" departments already match the bare "engineering" term.
  {
    field: 'Engineering',
    match:
      /engineering|génie|genie|materials(?: science)?|aviation science|aeronautic|astronautic|aerospace|electrical communication|mechatronic|nanotechnology|nanotechnologie|microsystem/i,
  },
  { field: 'Physics & Astronomy', match: /physics|physique|astronomy|astrophysi/i },
  { field: 'Chemistry', match: /chemistry|chimie/i },
  {
    field: 'Biological & Biomedical Sciences',
    match:
      /biology|biologie|biological sciences|life science|neuroscience|plant pathology|genetics|genomic|oncology|microbiology|immunology|molecular|cell biology|ecology|entomology|physiolog/i,
  },
  // Agricultural & Natural Resource Sciences precedes Earth & Environmental Sciences so a combined
  // department name like "Agricultural and Environmental Sciences" (Doc Lap Tran, Tennessee State)
  // lands with agriculture rather than being caught by the bare "environmental" keyword below.
  {
    field: 'Agricultural & Natural Resource Sciences',
    match:
      /agricultur|agronomy|food science|natural resources|plant science|horticulture|animal science|soil science|forestry|wildlife|fisheries/i,
  },
  {
    field: 'Earth & Environmental Sciences',
    match: /environmental|earth|geology|geoscience|geography|oceanography|atmospheric/i,
  },
  // Non-business/non-science fields are matched after the rules above, so departments that read
  // as both (e.g. "Geography and Environmental Studies") keep the science bucket they already
  // had. Education precedes Social & Behavioral Sciences so "Educational Psychology" lands in
  // Education.
  // "curriculum (and|&) instruction" so a department that spells it with an ampersand (Texas
  // Tech's "Curriculum & Instruction") matches too, not just the spelled-out "and" form.
  {
    field: 'Education',
    match: /education|curriculum (and|&) (instruction|teaching)|teaching and learning/i,
  },
  {
    field: 'Law & Public Affairs',
    match:
      /\blaw\b|legal studies|public policy|public affairs|public administration|criminal justice|criminology|urban (studies and )?planning|regional planning|city planning/i,
  },
  {
    field: 'Social & Behavioral Sciences',
    match:
      /sociology|psycholog(?:y|ical)|anthropology|political science|\bpolitics\b|social work|human services|child and adolescent development|communication|international relations|ethnic studies|american studies|ethnicity,? race|asian studies|asian american studies|asian-pacific studies|asian pacific studies|asian and middle eastern studies|middle eastern studies|global and international studies|global studies|international studies|gender,? and sexuality studies|women's,? gender|women's studies|social and cultural analysis|journalism|human development|family studies|gerontology|media and culture|media and communication|southeast asia/i,
  },
  {
    field: 'Humanities',
    match:
      /history|philosophy|english|literature|linguistics|languages|letters and cultures|classics|great books|religio|theolog|divinity/i,
  },
  {
    field: 'Arts & Design',
    match: /\barts?\b|design|music|theat|dance|film|cinema|photograph|architecture/i,
  },
  // A department that matches none of the established broad disciplines is grouped under Others.
];

// Lab, agency, and company teams ("Alignment Science", "Search and Information Retrieval") rarely
// read like university departments, so when the department maps to nothing the research areas
// decide: each area in order, through these research-topic rules, then the department rules.
const RESEARCH_AREA_RULES = [
  {
    field: 'Law & Public Affairs',
    match:
      /national security|border security|nonproliferation|WMD|defen[cs]e policy|security policy|international relations|governance|public policy/i,
  },
  {
    field: 'Computer & Information Sciences',
    match:
      /machine learning|deep learning|artificial intelligence|\bAI\b|neural|language model|natural language|\bNLP\b|computer vision|reinforcement learning|robot|information retrieval|search|recommend|software|program(?:ming)?|compil|cyber|security|privacy|cryptograph|distributed systems|cloud computing|database|\bnetwork(?:ing|s)?\b|human-computer|graphics|speech|alignment|interpretab|transformer|generative|multimodal|optimization|autonomous|computing|dialogue|conversational|spoken language/i,
  },
  {
    field: 'Business & Economics',
    match:
      /macroeconom|microeconom|monetary|fiscal|econom|financ|banking|trade|labor market|public finance|development policy|poverty|inflation/i,
  },
  {
    field: 'Physics & Astronomy',
    match:
      /quantum|photonic|optic|laser|plasma|particle|astro|cosmolog|spectroscop|condensed matter/i,
  },
  {
    field: 'Earth & Environmental Sciences',
    match: /climate|atmospher|earth|ocean|remote sensing|environment|geoscien|hydrolog/i,
  },
  {
    field: 'Biological & Biomedical Sciences',
    match:
      /genom|biolog|protein|cell biology|cellular|neuroscien|immun|drug discovery|bioinformat/i,
  },
  { field: 'Chemistry', match: /chemi|catalys|electrochem/i },
  {
    field: 'Engineering',
    match:
      /control systems|flight|aeroelastic|material|semiconductor|device|aerospace|propulsion|combustion|radar|antenna|wireless|signal processing|electromagnet|energy|battery|power systems|nuclear|sensor|hardware|circuit|manufactur/i,
  },
];

export function fieldOf(
  department?: string,
  university?: string,
  researchAreas?: readonly string[],
): string {
  const override = university && FIELD_OVERRIDES.get(`${department}|${university}`);
  if (override) return override;
  const fromDepartment = department
    ? (FIELD_RULES.find((rule) => rule.match.test(department))?.field ?? 'Others')
    : 'Others';
  if (fromDepartment !== 'Others' || !researchAreas?.length) return fromDepartment;
  // Areas are listed most representative first, so the first one that maps decides.
  for (const area of researchAreas) {
    const field =
      RESEARCH_AREA_RULES.find((rule) => rule.match.test(area))?.field ??
      FIELD_RULES.find((rule) => rule.match.test(area))?.field;
    if (field) return field;
  }
  return 'Others';
}

export interface RosterHtmlInventory {
  standalone: number;
  profiles: number;
  fields: number;
  regions: number;
  intersections: number;
  universities: number;
  alumni: number;
  total: number;
}

export function buildRosterHtmlInventory(roster: Roster): RosterHtmlInventory {
  const fieldCounts = new Map<string, number>();
  const regionCounts = new Map<string, number>();
  const intersectionCounts = new Map<string, number>();
  const universityCounts = new Map<string, number>();
  const alumniMembers = new Map<string, Set<string>>();
  const countries = new Set<string>();

  for (const person of roster) {
    const field = fieldOf(person.department, person.university, person.researchAreas);
    fieldCounts.set(field, (fieldCounts.get(field) ?? 0) + 1);

    const country = person.country || 'United States';
    countries.add(country);
    const cont = continentOf(country);
    const matchedRegions =
      cont.toLowerCase() === country.toLowerCase() ? [country] : [country, cont];
    for (const region of matchedRegions) {
      regionCounts.set(region, (regionCounts.get(region) ?? 0) + 1);
      const key = `${region}\0${field}`;
      intersectionCounts.set(key, (intersectionCounts.get(key) ?? 0) + 1);
    }

    if (person.university) {
      universityCounts.set(person.university, (universityCounts.get(person.university) ?? 0) + 1);
    }

    for (const raw of [
      person.undergradInstitution,
      person.msInstitution,
      person.phdInstitution,
      person.mdInstitution,
      person.postdocInstitution,
    ]) {
      const info = almaMaterInfo(raw);
      if (!info) continue;
      let ids = alumniMembers.get(info.name);
      if (!ids) {
        ids = new Set();
        alumniMembers.set(info.name, ids);
      }
      ids.add(person.id);
    }
  }

  const fields = FIELDS.filter((field) => hasEnoughPeopleForRosterHub(fieldCounts.get(field) ?? 0));
  const regions = [...ROSTER_CONTINENTS, ...countries].filter((region) =>
    hasEnoughPeopleForRosterHub(regionCounts.get(region) ?? 0),
  );
  let intersections = 0;
  for (const region of regions) {
    for (const field of fields) {
      if (hasEnoughPeopleForRosterHub(intersectionCounts.get(`${region}\0${field}`) ?? 0)) {
        intersections += 1;
      }
    }
  }
  const universities = [...universityCounts.values()].filter(hasEnoughPeopleForRosterHub).length;
  const alumni = [...alumniMembers.values()].filter((ids) =>
    hasEnoughPeopleForRosterHub(ids.size),
  ).length;
  const standalone = 4;
  const profiles = roster.length;
  return {
    standalone,
    profiles,
    fields: fields.length,
    regions: regions.length,
    intersections,
    universities,
    alumni,
    total:
      standalone +
      profiles +
      fields.length +
      regions.length +
      intersections +
      universities +
      alumni,
  };
}

export function healthSubfieldOf(person: RosterEntry): string | null {
  if (fieldOf(person.department, person.university, person.researchAreas) !== 'Health Sciences')
    return null;
  const text = `${person.department} ${(person.researchAreas ?? []).join(' ')}`;
  if (/nursing/i.test(text)) return 'Nursing';
  if (/pharma|pharmac/i.test(text)) return 'Pharmacy';
  if (/dentist|dental|orthodont|oral health/i.test(text)) return 'Dentistry';
  if (/public health|epidemiolog|health management|health policy/i.test(text))
    return 'Public Health';
  if (/medical education|nursing education|teaching medicine/i.test(text))
    return 'Medical Education';
  if (/biomedical|pathology|immunology|molecular|genomic|oncology|cell biology/i.test(text))
    return 'Biomedical Research';
  return 'Clinical Medicine';
}

export function uniquePhdInstitutions(roster: Roster): string[] {
  return sortedUnique(roster.map((p) => p.phdInstitution));
}

export function uniqueUndergradInstitutions(roster: Roster): string[] {
  return sortedUnique(roster.map((p) => p.undergradInstitution));
}

export interface CityHub {
  city: string;
  state?: string;
  country: string;
  count: number;
  institutions: number;
}

export function buildTopCities(roster: Roster, limit = 10): CityHub[] {
  const buckets = new Map<
    string,
    { city: string; state?: string; country: string; count: number; institutions: Set<string> }
  >();
  for (const p of roster) {
    const city = p.city?.trim();
    if (!city) continue;
    const country = p.country || 'United States';
    const isUS = country === 'United States';
    const state = isUS
      ? canonicalState(p.state, country) || p.state?.trim() || undefined
      : undefined;
    const key = [
      stripDiacritics(city.toLowerCase()),
      (state ?? '').toLowerCase(),
      country.toLowerCase(),
    ].join('\0');
    let entry = buckets.get(key);
    if (!entry) {
      entry = { city, state, country, count: 0, institutions: new Set<string>() };
      buckets.set(key, entry);
    }
    entry.count += 1;
    if (p.university) entry.institutions.add(p.university);
  }
  return [...buckets.values()]
    .map((entry) => ({
      city: entry.city,
      state: entry.state,
      country: entry.country,
      count: entry.count,
      institutions: entry.institutions.size,
    }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.institutions - a.institutions ||
        a.city.localeCompare(b.city) ||
        a.country.localeCompare(b.country),
    )
    .slice(0, limit);
}

export function buildDecadeCounts(roster: Roster): [string, number][] {
  const counts = new Map<string, number>();
  for (const p of roster) {
    if (!p.phdYear) continue;
    const decade = Math.floor(p.phdYear / 10) * 10;
    counts.set(`${decade}s`, (counts.get(`${decade}s`) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => parseInt(a[0], 10) - parseInt(b[0], 10));
}

// Every leaderboard below routes through countBy() so ties break alphabetically. Sorting only
// by count leaves tied entries in roster order, and main.ts shuffles the roster on load, so a
// bare count sort makes the rendered top-N reshuffle between page loads whenever the cutoff
// falls inside a tie (it currently does: ranks 8-12 of the university leaderboard are all tied).
export function buildTopPhdInstitutions(roster: Roster, limit = 8): [string, number][] {
  return countBy(roster, (p) => p.phdInstitution).slice(0, limit);
}

export function buildTopUndergradInstitutions(roster: Roster, limit = 8): [string, number][] {
  return countBy(roster, (p) => canonicalAlmaMater(p.undergradInstitution)).slice(0, limit);
}

const PAIRING_SEPARATOR = '\u0000';

export function buildPhdToFacultyPairings(roster: Roster, limit = 6): [string, string, number][] {
  return countBy(roster, (p) =>
    p.phdInstitution
      ? `${p.phdInstitution}${PAIRING_SEPARATOR}${p.country || 'United States'}`
      : undefined,
  )
    .slice(0, limit)
    .map(([key, count]): [string, string, number] => {
      const [phdInstitution, country] = key.split(PAIRING_SEPARATOR);
      return [phdInstitution, country, count];
    });
}

export function buildTopUniversities(roster: Roster, limit = 8): [string, number][] {
  return countBy(roster, (p) => p.university).slice(0, limit);
}

export function buildFieldCounts(roster: Roster): [string, number][] {
  return countBy(roster, (p) => fieldOf(p.department, p.university, p.researchAreas));
}

export function buildTopCountries(roster: Roster, limit = 8): [string, number][] {
  return countBy(roster, (p) => p.country || 'United States').slice(0, limit);
}

export function buildTrackCounts(roster: Roster): [string, number][] {
  const counts = new Map(countBy(roster, (p) => p.track));
  return TRACKS.map((track): [string, number] => [track, counts.get(track) ?? 0]).filter(
    ([, count]) => count > 0,
  );
}

export const STATE_ABBR: Record<string, string> = {
  Alabama: 'AL',
  Alaska: 'AK',
  Arizona: 'AZ',
  Arkansas: 'AR',
  California: 'CA',
  Colorado: 'CO',
  Connecticut: 'CT',
  'District of Columbia': 'DC',
  Delaware: 'DE',
  Florida: 'FL',
  Georgia: 'GA',
  Hawaii: 'HI',
  Idaho: 'ID',
  Illinois: 'IL',
  Indiana: 'IN',
  Iowa: 'IA',
  Kansas: 'KS',
  Kentucky: 'KY',
  Louisiana: 'LA',
  Maine: 'ME',
  Maryland: 'MD',
  Massachusetts: 'MA',
  Michigan: 'MI',
  Minnesota: 'MN',
  Mississippi: 'MS',
  Missouri: 'MO',
  Montana: 'MT',
  Nebraska: 'NE',
  Nevada: 'NV',
  'New Hampshire': 'NH',
  'New Jersey': 'NJ',
  'New Mexico': 'NM',
  'New York': 'NY',
  'North Carolina': 'NC',
  'North Dakota': 'ND',
  Ohio: 'OH',
  Oklahoma: 'OK',
  Oregon: 'OR',
  Pennsylvania: 'PA',
  'Rhode Island': 'RI',
  'South Carolina': 'SC',
  'South Dakota': 'SD',
  Tennessee: 'TN',
  Texas: 'TX',
  Utah: 'UT',
  Vermont: 'VT',
  Virginia: 'VA',
  Washington: 'WA',
  'West Virginia': 'WV',
  Wisconsin: 'WI',
  Wyoming: 'WY',
};

const STATE_NAME_BY_ABBR = new Map(Object.entries(STATE_ABBR).map(([name, abbr]) => [abbr, name]));

// U.S. states are stored as full names (validate-data enforces it). Map a postal abbreviation,
// e.g. from a URL or a new submission, to the full name so counts and filters agree. Only
// U.S. records are mapped: other countries' region codes (e.g. Australia's WA) can collide.
export function canonicalState(state: string | undefined, country?: string): string | undefined {
  if (!state || (country && !['United States', 'US', 'USA'].includes(country))) return state;
  return STATE_NAME_BY_ABBR.get(state.trim().toUpperCase()) ?? state;
}

interface FilterOptions {
  query?: string;
  location?: string;
  field?: string;
  track?: string;
  institutionType?: string;
  university?: string;
  /** Directory sector (derived by sectorOf); 'all' or unset keeps every sector. */
  sector?: string;
  /** Exact employer (the `university` field), used by the Industry sector's Employer filter. */
  employer?: string;
  phdInstitution?: string;
  state?: string;
  country?: string;
  searchScope?: string;
  relationships?: RelationshipDatabase;
}

// Resolve only the requested scope. Building a record of every scope per person and reading one
// key made a scoped query cost more than an unscoped full-text one, because it eagerly ran
// canonicalRank/fieldOf and two flatMaps for all 1,400+ entries on every debounced keystroke.
function scopedValuesFor(person: RosterEntry, scope: string): (string | undefined)[] {
  switch (scope) {
    case 'name':
      return [displayName(person.name), vietnameseName(person)];
    case 'university':
      return [person.university];
    case 'type':
      return [institutionTypeOf(person)];
    case 'institution':
      return [person.university, institutionTypeOf(person)];
    case 'department':
      return [person.department];
    case 'field':
      return [fieldOf(person.department, person.university, person.researchAreas)];
    case 'track':
      return [person.track];
    case 'rank':
      return [person.rank, canonicalRank(person)];
    case 'research':
      return person.researchAreas ?? [];
    case 'honors':
      return (person.honors ?? []).flatMap((honor) => [honor.name, honor.organization]);
    case 'phd':
      return [
        person.phdInstitution,
        person.phdYear?.toString(),
        ...almaMaterSearchTerms(person.phdInstitution),
      ];
    case 'undergrad':
      return [person.undergradInstitution, ...almaMaterSearchTerms(person.undergradInstitution)];
    case 'trained':
      return [
        person.undergradInstitution,
        person.msInstitution,
        person.phdInstitution,
        person.postdocInstitution,
        person.mdInstitution,
        ...degreeSearchTerms(person),
      ];
    case 'city':
      return [person.city];
    case 'country':
      return [person.country];
    default:
      return [];
  }
}

// Match query terms against a field's words in order: each term matches a later word than the
// previous term. Unless allowAllPrefixes is set, completed terms (all before the last) must match
// a whole word while the final term may match as a word prefix (so "son l" finds "Son Le", while
// "an le" does not match "and learning").
function termsInOrder(
  words: readonly string[],
  terms: readonly string[],
  exactLast: boolean,
  allowAllPrefixes = false,
): boolean {
  let wordIdx = 0;
  for (let i = 0; i < terms.length; i++) {
    const term = terms[i]!;
    const exact = exactLast || (!allowAllPrefixes && i < terms.length - 1);
    while (
      wordIdx < words.length &&
      !(exact ? words[wordIdx] === term : words[wordIdx]!.startsWith(term))
    ) {
      wordIdx++;
    }
    if (wordIdx === words.length) return false;
    wordIdx++;
  }
  return true;
}

// Match query terms against distinct words in any order (completed terms as whole words, final
// term as a whole word when exactLast is true or a word prefix otherwise). Lets "son le" match
// "Lê Phước Hải Sơn" without letting mid-word substrings match ("clemson", "jacksonville",
// "emerson college", "linh le thompson").
function termsAnyOrder(
  words: readonly string[],
  terms: readonly string[],
  exactLast: boolean,
): boolean {
  if (words.length < terms.length) return false;
  const used = new Array<boolean>(words.length).fill(false);
  for (let i = 0; i < terms.length; i++) {
    const term = terms[i]!;
    const exact = exactLast || i < terms.length - 1;
    let idx = words.findIndex((word, w) => !used[w] && word === term);
    if (idx === -1 && !exact) {
      idx = words.findIndex((word, w) => !used[w] && word.startsWith(term));
    }
    if (idx === -1) return false;
    used[idx] = true;
  }
  return true;
}

// Consecutive words starting on a word boundary: completed terms match whole words and the final
// term matches as a word prefix (for scoped phrase queries like "research: machine learn").
function phraseAtWordBoundary(words: readonly string[], terms: readonly string[]): boolean {
  if (words.length < terms.length) return false;
  const last = terms.length - 1;
  for (let start = 0; start <= words.length - terms.length; start++) {
    let ok = true;
    for (let i = 0; i < terms.length; i++) {
      const word = words[start + i]!;
      const term = terms[i]!;
      if (i < last ? word !== term : !word.startsWith(term)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

// Relevance tier for one indexed field (lower is better; null = no match):
//   0: exact field match ("son le" === "son le")
//   1: all terms match whole words in order ("Son Bang Le", "Van H. Vu", "MIT Lincoln Lab")
//   2: all terms match distinct whole words in any order ("le phuoc hai son" for "son le")
//   3: completed terms match whole words and final term matches a word prefix in order
//   4: completed terms match whole words and final term matches a word prefix in any order
function fieldMatchTier(
  field: IndexedField,
  target: string,
  terms: readonly string[],
): number | null {
  if (terms.length === 0) return field.text.includes(target) ? 0 : null;
  if (field.text === target) return 0;
  const { words } = field;
  if (termsInOrder(words, terms, true)) return 1;
  if (terms.length > 1 && termsAnyOrder(words, terms, true)) return 2;
  if (termsInOrder(words, terms, false)) return 3;
  if (terms.length > 1 && termsAnyOrder(words, terms, false)) return 4;
  return null;
}

function matchesSearchScope(person: RosterEntry, scope: string, target: string): boolean {
  if (scope === 'phd' && /^\d{3}0s$/.test(target)) {
    return (
      Boolean(person.phdYear) &&
      Math.floor(person.phdYear! / 10) * 10 === Number.parseInt(target, 10)
    );
  }
  const terms = wordsOf(target);
  return scopedValuesFor(person, scope).some((value) => {
    if (!value) return false;
    const text = stripDiacritics(value.toLowerCase());
    if (terms.length === 0) return text.includes(target);
    const words = wordsOf(text);
    // A multi-word name query also matches across middle names ("name: minh ta" finds
    // "Minh Cao Ta") on word boundaries, without matching substrings inside unrelated words
    // ("name: son le" does not match "Linh Le Thompson"). Other scopes keep phrase matching
    // on word boundaries ("Machine Learning" stays a phrase).
    if (scope === 'name') {
      return fieldMatchTier({ text, words }, target, terms) !== null;
    }
    return phraseAtWordBoundary(words, terms);
  });
}

function matchesRelationshipScope(
  person: RosterEntry,
  query: string,
  database?: RelationshipDatabase,
): boolean {
  if (!database) return false;
  const connected = getRelationshipIndex(database).get(person.id) ?? [];
  if (!query.trim()) return connected.length > 0;
  const normalized = query.replace(/[^a-z0-9]/gi, '').toLowerCase();
  if (['mentor', 'mentorship', 'advise', 'advisor', 'mentoradvise'].includes(normalized)) {
    return connected.some((relationship) => isDirectionalRelationship(relationship.type));
  }
  if (normalized === 'coauthor')
    return connected.some((relationship) => relationship.type === 'coauthor');
  if (['grant', 'nsf', 'grantcollaborator'].includes(normalized)) {
    return connected.some((relationship) => relationship.type === 'grant-collaborator');
  }
  if (['patent', 'patentcoinventor'].includes(normalized)) {
    return connected.some((relationship) => relationship.type === 'patent-coinventor');
  }
  return false;
}

export function filterRoster(
  roster: Roster | SearchIndex,
  {
    query = '',
    location,
    field,
    track,
    institutionType,
    university,
    sector,
    employer,
    phdInstitution,
    state,
    country,
    searchScope = 'all',
    relationships,
  }: FilterOptions = {},
): Roster {
  const index = Array.isArray(roster) ? buildSearchIndex(roster) : roster;
  let result = index.roster;

  if (location && location !== 'World' && location !== 'all') {
    result = result.filter((p) => locationMatches(p, location));
  }
  if (field && field !== 'all') {
    result = result.filter((p) => fieldOf(p.department, p.university, p.researchAreas) === field);
  }
  if (track && track !== 'all') {
    result = result.filter((p) => p.track === track);
  }
  if (institutionType && institutionType !== 'all') {
    result = result.filter((p) => institutionTypeOf(p) === institutionType);
  }
  if (sector && sector !== 'all') {
    result = result.filter((p) => sectorOf(p) === sector);
  }
  if (employer && employer !== 'all') {
    result = result.filter((p) => p.university === employer);
  }
  if (country) {
    const norm = stripDiacritics(country.trim().toLowerCase());
    result = result.filter((p) => {
      const c = stripDiacritics((p.country || 'United States').toLowerCase());
      if (norm === 'us' || norm === 'usa') {
        return c === 'united states' || c === 'us' || c === 'usa';
      }
      if (norm.length <= 3) {
        return c === norm;
      }
      return c === norm || c.includes(norm);
    });
  }
  if (university) {
    const norm = stripDiacritics(university.trim().toLowerCase());
    result = result.filter(
      (p) => p.university && stripDiacritics(p.university.toLowerCase()).includes(norm),
    );
  }
  if (phdInstitution) {
    const norm = stripDiacritics(phdInstitution.trim().toLowerCase());
    result = result.filter(
      (p) => p.phdInstitution && stripDiacritics(p.phdInstitution.toLowerCase()).includes(norm),
    );
  }
  if (state) {
    // Exact match on the canonical name: a substring test let "Virginia" match West Virginia
    // and "VA" match Nevada or Pennsylvania.
    const norm = stripDiacritics((canonicalState(state, country) ?? '').trim().toLowerCase());
    result = result.filter(
      (p) =>
        p.state !== undefined &&
        stripDiacritics((canonicalState(p.state, p.country) ?? '').toLowerCase()) === norm,
    );
  }

  if (searchScope !== 'all') {
    if (searchScope === 'connection')
      return result.filter((person) => matchesRelationshipScope(person, query, relationships));
    if (!query.trim())
      return searchScope === 'honors' ? result.filter((p) => p.honors?.length) : result;
    const target = stripDiacritics(query.trim().toLowerCase());
    return result.filter((person) => matchesSearchScope(person, searchScope, target));
  }
  if (!query.trim()) return result;

  const target = stripDiacritics(query.trim().toLowerCase());

  // Full-text search across all fields, including award names and organizations.
  // When a query matches one or more honor names directly (exact match, or a multi-word award
  // prefix such as "NSF CAREER"), prefer those honor matches over incidental words elsewhere
  // (e.g. "IEEE Fellow" should not match a Gordon Bell source merely because it mentions IEEE),
  // without hiding institutions like "Academy of Sciences" or topics like "grant".
  const terms = wordsOf(target);
  const awardQuery =
    /award|fellow|prize|grant|medal|academy|fellowship|career|professorship|honor|honour/.test(
      target,
    );
  const honorMatches = result.filter((p) =>
    (p.honors || []).some((honor) => {
      const honorName = stripDiacritics((honor.name || '').toLowerCase());
      return (
        honorName === target || (awardQuery && terms.length >= 2 && honorName.startsWith(target))
      );
    }),
  );
  if (honorMatches.length > 0) return honorMatches;

  // Match within individual fields on word boundaries rather than arbitrary substrings across
  // concatenated fields: substring matching let "son le" match "Clemson University",
  // "Jacksonville", "Emerson College", and "Linh Le Thompson", and joining fields let adjacent
  // fields accidentally bridge a query ("An Huynh | Leeds" -> "an le").
  const scored: { person: RosterEntry; tier: number }[] = [];
  for (const person of result) {
    let bestTier: number | null = null;
    for (const field of searchFieldsFor(index, person)) {
      const tier = fieldMatchTier(field, target, terms);
      if (tier !== null && (bestTier === null || tier < bestTier)) {
        bestTier = tier;
        if (bestTier === 0) break;
      }
    }
    if (bestTier !== null) scored.push({ person, tier: bestTier });
  }
  if (scored.length > 0) {
    scored.sort((a, b) => a.tier - b.tier);
    return scored.map(({ person }) => person);
  }
  // When no field matches completed terms as whole words, fall back to in-order word-prefix
  // matching so multi-word abbreviations like "comp sci" or "univ michigan" still work.
  if (terms.length > 1) {
    return result.filter((person) =>
      searchFieldsFor(index, person).some((field) => termsInOrder(field.words, terms, false, true)),
    );
  }
  return [];
}

// Duplicate roster keys may carry a " - University" suffix so the JSON name remains unique.
// That suffix is an internal disambiguator only; the public UI always shows the person's name.
export function displayName(name: string): string {
  return name.split(' - ')[0];
}

// Ties break alphabetically so leaderboards and the offline analysis report stay stable
// across roster edits that only change record order. Generic over T so it can tally roster
// entries by a derived key or tally a flat list (e.g. honor names) equally well.
export function countBy<T>(
  roster: readonly T[],
  getKey: (item: T) => string | undefined,
): [string, number][] {
  const counts = new Map<string, number>();
  for (const p of roster) {
    const key = getKey(p);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort(
    (a, b) => b[1] - a[1] || TEXT_COLLATOR.compare(String(a[0]), String(b[0])),
  );
}

const MARQUEE_HONORS = [
  'Nobel Prize',
  'Fields Medal',
  'MacArthur Fellow',
  'Kavli Prize in Astrophysics',
  'Shaw Prize in Astronomy',
  'Pulitzer Prize for Fiction',
  'Gordon Bell Prize',
  'ICTP Dirac Medal',
  'Clay Research Award',
];

export function buildAwardsFunFacts(
  roster: Roster | null | undefined,
  { isRegional = false }: { isRegional?: boolean } = {},
): string[] {
  const allRoster = roster || [];
  if (allRoster.length === 0) {
    return ['No people currently listed, so no awards or honors can be counted.'];
  }

  let honored = 0;
  const academyIds = new Set<string>();
  const fellowIds = new Set<string>();
  const honorTotals = new Map<string, number>();
  const holdersByHonor = new Map<string, Set<string>>();
  const usHoldersByHonor = new Map<string, Set<string>>();

  for (const p of allRoster) {
    const isUs = !p.country || isUnitedStates(p.country);
    const honors = p.honors;
    if (!honors?.length) continue;
    honored += 1;
    for (const honor of honors) {
      if (honor.category === 'academy') academyIds.add(p.id);
      else if (honor.category === 'fellow') fellowIds.add(p.id);
      if (honor.name) {
        honorTotals.set(honor.name, (honorTotals.get(honor.name) ?? 0) + 1);
        let holders = holdersByHonor.get(honor.name);
        if (!holders) {
          holders = new Set();
          holdersByHonor.set(honor.name, holders);
        }
        holders.add(p.id);
        if (isUs) {
          let usHolders = usHoldersByHonor.get(honor.name);
          if (!usHolders) {
            usHolders = new Set();
            usHoldersByHonor.set(honor.name, usHolders);
          }
          usHolders.add(p.id);
        }
      }
    }
  }

  const academyHolders = academyIds.size;
  const fellowHolders = fellowIds.size;
  const holderCount = (name: string) => holdersByHonor.get(name)?.size ?? 0;
  const usHolderCount = (name: string) => usHoldersByHonor.get(name)?.size ?? 0;

  const commonHonors = [...honorTotals.entries()]
    .sort((a, b) => b[1] - a[1] || TEXT_COLLATOR.compare(a[0], b[0]))
    .slice(0, 5);
  const marqueeHonors = MARQUEE_HONORS.map((name): [string, number] => [
    name,
    holderCount(name),
  ]).filter(([, count]) => count > 0);
  const facts: string[] = [];
  const nsfHolders = holderCount('NSF CAREER Award');
  const usNsfHolders = usHolderCount('NSF CAREER Award');
  const pecaseHolders = holderCount('PECASE');
  const usPecaseHolders = usHolderCount('PECASE');
  const signatureHonors: [string, number][] = [
    ['MacArthur Fellows', holderCount('MacArthur Fellow')] as [string, number],
    ['Fields Medalists', holderCount('Fields Medal')] as [string, number],
    ['Nobel Prize winners', holderCount('Nobel Prize')] as [string, number],
  ].filter(([, count]) => count > 0);

  if (honored > 0)
    facts.push(
      `${honored} of ${allRoster.length} people have at least one recorded major honor or award.`,
    );
  if (nsfHolders > 0) {
    facts.push(
      isRegional
        ? `NSF CAREER Award holders: ${nsfHolders} in this roster.`
        : `NSF CAREER Award holders: ${nsfHolders} across the database (${usNsfHolders} currently in the U.S. roster).`,
    );
  }
  if (pecaseHolders > 0) {
    facts.push(
      isRegional
        ? `PECASE recipients: ${pecaseHolders} in this roster.`
        : `PECASE recipients: ${pecaseHolders} across the database (${usPecaseHolders} currently in the U.S. roster).`,
    );
  }
  if (signatureHonors.length) {
    facts.push(`${signatureHonors.map(([name, count]) => `${name}: ${count}`).join('; ')}.`);
  }
  if (marqueeHonors.length) {
    facts.push(
      `Marquee honors represented: ${marqueeHonors.map(([name, count]) => `${name} (${count})`).join(', ')}.`,
    );
  }

  const academyFacts: string[] = [];
  if (academyHolders > 0)
    academyFacts.push(
      `${academyHolders} scholar${academyHolders === 1 ? '' : 's'} with national-academy or equivalent academy distinctions`,
    );
  if (fellowHolders > 0)
    academyFacts.push(
      `${fellowHolders} scholar${fellowHolders === 1 ? '' : 's'} with major-society fellowships`,
    );
  if (academyFacts.length) facts.push(`${academyFacts.join(' and ')} recorded in the roster.`);
  if (commonHonors.length)
    facts.push(
      `Most frequently recorded honors: ${commonHonors.map(([name, count]) => `${name} (${count})`).join(', ')}.`,
    );

  return facts;
}

// These observations are deliberately computed only from fields in the current roster. Small
// groups are omitted, and no external claims about prestige, population, or career history are
// inferred from an institution or location name.
function observationShare(count: number, total: number): string {
  return `${count} of ${total} (${Math.round((count / total) * 100)}%)`;
}

function observationUniversities(roster: Roster): [string, number][] {
  return countBy(roster, (p) => p.university);
}

function observationFields(roster: Roster): [string, number][] {
  return countBy(roster, (p) => fieldOf(p.department, p.university, p.researchAreas));
}

function observationDepartmentSpread(roster: Roster): [string, number][] {
  const groups = new Map<string, Set<string>>();
  for (const person of roster) {
    if (!person.university || !person.department) continue;
    const departments = groups.get(person.university) ?? new Set<string>();
    departments.add(person.department);
    groups.set(person.university, departments);
  }
  return [...groups.entries()]
    .map(([university, departments]): [string, number] => [university, departments.size])
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
}

function observationSameFieldClusters(roster: Roster): [[string, string], number][] {
  const groups = new Map<string, number>();
  for (const person of roster) {
    if (!person.university || !person.department) continue;
    const field = fieldOf(person.department, person.university, person.researchAreas);
    const key = `${person.university}\u0000${field}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return [...groups.entries()]
    .map(([key, count]): [[string, string], number] => [
      key.split('\u0000') as [string, string],
      count,
    ])
    .filter(([, count]) => count >= 3)
    .sort((a, b) => b[1] - a[1] || String(a[0][0]).localeCompare(String(b[0][0])));
}

function addRosterObservations(facts: string[], roster: Roster, label: string): void {
  if (roster.length < 5) return;
  const universities = observationUniversities(roster);
  const fields = observationFields(roster);
  const departments = observationDepartmentSpread(roster);
  const sameField = observationSameFieldClusters(roster)[0];

  if (universities[0]?.[1] >= 3) {
    facts.push(
      `${universities[0][0]} has the largest concentration in this ${label} roster: ${universities[0][1]} entries.`,
    );
  }
  const wideDepartment = departments.find(([, count]) => count >= 5);
  if (wideDepartment) {
    facts.push(
      `${wideDepartment[0]} spans ${wideDepartment[1]} distinct departments in this ${label} roster.`,
    );
  }
  if (sameField) {
    facts.push(
      `The largest same-institution, same-field cluster is ${sameField[1]} entries at ${sameField[0][0]} in ${sameField[0][1]}.`,
    );
  }
  if (
    fields.length >= 4 &&
    fields[0][1] - fields[3][1] <= Math.max(3, Math.round(roster.length * 0.03))
  ) {
    facts.push(
      `The four largest broad fields are tightly grouped: ${fields
        .slice(0, 4)
        .map(([field, count]) => `${field} (${count})`)
        .join(', ')}.`,
    );
  }
}

export function buildUsObservations(roster: Roster | null | undefined): string[] {
  const usRoster = (roster || []).filter((p) => (p.country || 'United States') === 'United States');
  if (usRoster.length === 0)
    return ['No people in the United States currently listed under the active filter selection.'];
  const facts = [
    `${usRoster.length} U.S. entries across ${new Set(usRoster.map((p) => p.university)).size} organizations.`,
  ];
  const places = countBy(usRoster, (p) => canonicalState(p.state, p.country));
  if (places.length >= 2 && places[0][1] + places[1][1] >= usRoster.length * 0.2) {
    facts.push(
      `${places[0][0]} and ${places[1][0]} together contain ${observationShare(places[0][1] + places[1][1], usRoster.length)} of U.S. entries.`,
    );
  }
  const teaching = usRoster.filter((p) => p.track === 'Teaching').length;
  if (teaching >= 5)
    facts.push(
      `Teaching-track faculty make up ${observationShare(teaching, usRoster.length)} of the U.S. roster.`,
    );
  addRosterObservations(facts, usRoster, 'U.S.');
  return facts;
}

export function buildInternationalObservations(roster: Roster | null | undefined): string[] {
  const international = (roster || []).filter(
    (p) => (p.country || 'United States') !== 'United States',
  );
  if (international.length === 0)
    return [
      'No people outside the United States currently listed under the active filter selection.',
    ];
  const facts = [
    `${international.length} international entries across ${new Set(international.map((p) => p.university)).size} organizations in ${new Set(international.map((p) => p.country)).size} countries.`,
  ];
  const countries = countBy(international, (p) => p.country);
  if (countries.length)
    facts.push(
      `The largest international country groups are ${countries
        .slice(0, 3)
        .map(([country, count]) => `${country} (${count})`)
        .join(', ')}.`,
    );
  const cities = countBy(international, (p) => p.city);
  if (cities.length >= 2 && cities[0][1] >= 5)
    facts.push(
      `The largest international city clusters are ${cities
        .slice(0, 3)
        .map(([city, count]) => `${city} (${count})`)
        .join(', ')}.`,
    );
  const fields = observationFields(international);
  if (
    fields.length >= 3 &&
    fields[0][1] - fields[2][1] <= Math.max(3, Math.round(international.length * 0.04))
  ) {
    facts.push(
      `The three largest broad fields are closely represented internationally: ${fields
        .slice(0, 3)
        .map(([field, count]) => `${field} (${count})`)
        .join(', ')}.`,
    );
  }
  addRosterObservations(facts, international, 'international');
  return facts;
}

export function buildLocationObservations(
  roster: Roster | null | undefined,
  label = 'selected',
): string[] {
  const selected = roster || [];
  if (selected.length === 0)
    return ['No people currently listed under the active location selection.'];
  const countries = new Set(selected.map((person) => person.country || 'United States')).size;
  const facts = [
    `${selected.length} entries across ${new Set(selected.map((person) => person.university)).size} organizations in ${countries} countr${countries === 1 ? 'y' : 'ies'}.`,
  ];
  const fields = observationFields(selected);
  if (
    fields.length >= 3 &&
    fields[0][1] - fields[2][1] <= Math.max(3, Math.round(selected.length * 0.04))
  ) {
    facts.push(
      `The three largest broad fields are closely represented: ${fields
        .slice(0, 3)
        .map(([field, count]) => `${field} (${count})`)
        .join(', ')}.`,
    );
  }
  addRosterObservations(facts, selected, label);
  return facts;
}

export function buildQualifiedObservations(roster: Roster | null | undefined): string[] {
  const allRoster = roster || [];
  const usRoster = allRoster.filter((p) => (p.country || 'United States') === 'United States');
  const international = allRoster.filter((p) => (p.country || 'United States') !== 'United States');
  if (usRoster.length < 50 || international.length < 50) return [];

  const usFields = new Map(observationFields(usRoster));
  const internationalFields = new Map(observationFields(international));
  const differences = [...new Set([...usFields.keys(), ...internationalFields.keys()])]
    .map((field) => {
      const usShare = (usFields.get(field) ?? 0) / usRoster.length;
      const internationalShare = (internationalFields.get(field) ?? 0) / international.length;
      return { field, usShare, internationalShare, gap: Math.abs(usShare - internationalShare) };
    })
    .filter(({ gap }) => gap >= 0.05)
    .sort((a, b) => b.gap - a.gap);
  const largest = differences[0];
  if (!largest) return [];

  const usPercent = Math.round(largest.usShare * 100);
  const internationalPercent = Math.round(largest.internationalShare * 100);
  const direction = largest.usShare > largest.internationalShare ? 'U.S.' : 'international';
  return [
    `The current roster suggests a different ${largest.field} balance inside and outside the U.S.: ${usPercent}% of U.S. entries versus ${internationalPercent}% of international entries, with the larger share in the ${direction} roster.`,
  ];
}

// Computed fresh from the live roster every time (not a snapshot), so these stay accurate as the
// roster grows. Returned as plain fact strings — the "show me something interesting" view just
// renders them as a list.
export function buildFunFacts(roster: Roster | null | undefined): string[] {
  if (!roster || roster.length === 0) {
    return ['No people currently listed for this location or filter selection.'];
  }
  const usFacts = buildUsObservations(roster);
  const globalFacts = buildInternationalObservations(roster);
  return [...usFacts, ...globalFacts, ...buildQualifiedObservations(roster)];
}
