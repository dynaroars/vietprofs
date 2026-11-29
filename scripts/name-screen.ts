// Vietnamese-name screen for discovery leads (ROSTER_MAINTENANCE.md "Using a Vietnamese-name
// lexicon safely"). It is a noise filter for bulk name sweeps, not a conclusion about anyone's
// heritage: a screened-out lead with other evidence (a Vietnamese bio, a Vietnamese degree) can
// still be proposed by hand. Tuned on the audited bulk batches #1042/#1043 (2026-11-09), where
// surname-only matches on Doan, Phung, Quach and Dao were mostly Irish, Hakka, Thai, Macanese or
// Chinese names.
import { nameTokens } from '../src/identity.ts';

// Surnames that are rarely anything but Vietnamese in romanized form.
const STRONG_SURNAMES = new Set([
  'nguyen',
  'tran',
  'pham',
  'huynh',
  'truong',
  'ngo',
  'trinh',
  'nghiem',
  'trieu',
  'vuong',
  'bui',
  'phan',
  'vo',
  'vu',
  'dinh',
  'hoang',
  'duong',
  'luong',
  'kieu',
]);

// Vietnamese surnames shared with other naming traditions (Irish Doan, Hakka/Thai Phung,
// Cantonese Quach/Lam/Ho, Chinese given-name Dao, Korean Do, French Le, ...). They need a
// Vietnamese given or middle name before a lead counts.
const WEAK_SURNAMES = new Set([
  'doan',
  'phung',
  'quach',
  'dao',
  'mai',
  'le',
  'do',
  'dang',
  'ho',
  'lam',
  'ha',
  'ta',
  'to',
  'tu',
  'chu',
  'cao',
  'thai',
  'ly',
  'lai',
  'luu',
  'mac',
  'khau',
  'giap',
  'diep',
  'thach',
  'nham',
  'la',
  'lu',
  'au',
  'ton',
  'that',
  // Added 2026-11-20: Anh Tong (Korea University) was missed because Tong was in no list.
  'tong',
  'tang',
  'khuc',
  'tiet',
  'mach',
  'nong',
  'lieu',
]);

const VIET_GIVEN_TOKENS = new Set([
  'an',
  'anh',
  'bach',
  'bao',
  'bich',
  'binh',
  'cam',
  'canh',
  'chau',
  'chi',
  'chinh',
  'cuong',
  'danh',
  'dat',
  'diem',
  'dien',
  'diep',
  'dinh',
  'duc',
  'dung',
  'duong',
  'duy',
  'dzung',
  'giang',
  'ha',
  'hai',
  'han',
  'hang',
  'hanh',
  'hao',
  'hau',
  'hien',
  'hiep',
  'hieu',
  'hoa',
  'hoai',
  'hoan',
  'hoang',
  'hong',
  'hue',
  'hung',
  'huong',
  'huu',
  'huy',
  'huyen',
  'kha',
  'khai',
  'khang',
  'khanh',
  'khiem',
  'khoa',
  'khoi',
  'khue',
  'khuong',
  'kien',
  'kiet',
  'kim',
  'lan',
  'lien',
  'linh',
  'loan',
  'loc',
  'long',
  'luan',
  'mai',
  'manh',
  'minh',
  'my',
  'nam',
  'nga',
  'ngan',
  'nghia',
  'ngoc',
  'nguyet',
  'nhan',
  'nhat',
  'nhu',
  'nhung',
  'oanh',
  'phat',
  'phi',
  'phong',
  'phu',
  'phuc',
  'phung',
  'phuoc',
  'phuong',
  'quan',
  'quang',
  'quoc',
  'quy',
  'quyen',
  'quynh',
  'sang',
  'son',
  'tai',
  'tam',
  'tan',
  'tat',
  'thai',
  'thang',
  'thanh',
  'thao',
  'thi',
  'thoa',
  'thien',
  'thinh',
  'tho',
  'thu',
  'thuan',
  'thuc',
  'thuong',
  'thuy',
  'tien',
  'tin',
  'toan',
  'trang',
  'tri',
  'triet',
  'trinh',
  'trong',
  'trung',
  'truc',
  'tu',
  'tuan',
  'tung',
  'tuoi',
  'tuong',
  'tuyen',
  'tuyet',
  'uyen',
  'van',
  'viet',
  'vinh',
  'vy',
  'xuan',
  'yen',
]);

// Chinese and Korean family names; a lead ending in one of these is not a Vietnamese name unless
// it also starts with a Vietnamese surname (surname-first order).
const CHINESE_KOREAN_SURNAMES = new Set([
  'zhang',
  'wang',
  'li',
  'liu',
  'chen',
  'yang',
  'huang',
  'wu',
  'zhou',
  'xu',
  'sun',
  'ma',
  'zhu',
  'hu',
  'guo',
  'he',
  'gao',
  'lin',
  'zheng',
  'xie',
  'song',
  'tang',
  'yao',
  'jin',
  'qin',
  'dai',
  'zhao',
  'qian',
  'kong',
  'pan',
  'cai',
  'feng',
  'dong',
  'cheng',
  'yuan',
  'zeng',
  'lee',
  'park',
  'choi',
  'jung',
  'kang',
  'cho',
  'yoon',
  'jang',
  'lim',
  'oh',
  'seo',
  'shin',
  'kwon',
  'hwang',
  'ahn',
  'moon',
  'bae',
  'baek',
  'ko',
  'yoo',
  'lau',
  'yim',
  'chua',
  'goh',
  'teo',
  'ng',
  'leung',
  'wong',
  'chan',
  'cheung',
  'tsang',
  'yeung',
  'kwok',
  'fung',
  'chow',
  'tan',
]);

export type NameScreen = { likely: boolean; reason: string };

// Stricter than the screen: a Vietnamese surname plus a separate Vietnamese given-name token
// (Chi Ta, Tuyen Huynh, Van Ta Park). For bulk API sweeps whose raw output is mostly
// non-Vietnamese, where "not clearly non-Vietnamese" lets through Le Conte or Do Yoon Kim.
// It misses Western-given-name members (Kevin Le), so never use it to reject a single person.
export function hasVietnameseSurnameAndGivenName(name: string, country?: string): boolean {
  const tokens = nameTokens(name.replace(/[‐-―−]/g, '-'));
  const hasPair = tokens.some(
    (s, i) => ALL_SURNAMES.has(s) && tokens.some((g, j) => j !== i && VIET_GIVEN_TOKENS.has(g)),
  );
  if (!hasPair) return false;
  // A Chinese/Korean-only syllable (the "yoon" in Do Yoon Kim) rules the name out unless another
  // token is one pinyin and Korean can't spell (Thi Gam Pham, Thuy-Na Thi Dinh stay).
  if (tokens.some(cjkNotViet) && !tokens.some(vietOnly)) return false;
  return screenVietnameseName(name, country).likely;
}

// Chinese (pinyin) and Korean (Revised Romanization) syllable shapes, plus common Wade-Giles,
// Cantonese and Malaysian spellings. Vietnamese written without diacritics overlaps with these
// ("mai", "lan", "ha", "do", "son"), so a token only counts as Chinese/Korean when it is not
// also a Vietnamese name token.
const PINYIN =
  /^(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:a|o|e|i|u|v|ai|ei|ao|ou|an|en|ang|eng|ong|er|ia|ie|iao|iu|ian|in|iang|ing|iong|ua|uo|uai|ui|uan|un|uang|ue)$/;
const KOREAN =
  /^(?:kk|tt|pp|ss|jj|ch|[gknbdrlmsjhtpy])?(?:a|ae|ya|yae|eo|e|yeo|ye|o|wa|wae|oe|yo|u|wo|we|wi|yu|eu|ui|i|oo|ee|ou|oo)(?:k|n|t|l|m|p|ng)?$/;
const OTHER_CJK_SYLLABLES = new Set([
  'jiunn',
  'chiun',
  'wai',
  'wah',
  'kam',
  'wing',
  'yiu',
  'fai',
  'hoi',
  'chee',
  'keong',
  'siew',
  'hock',
  'boon',
  'kok',
  'yew',
  'choon',
  'kwok',
  'hsin',
  'hsiao',
  'tzu',
  'tsung',
  'chih',
  'chung',
  'hsu',
  'shiee',
  'shan',
  'sik',
  'hee',
  'hyun',
  'kyung',
  'seung',
  'byeong',
  'yeon',
  'jae',
]);
const ALL_SURNAMES = new Set([...STRONG_SURNAMES, ...WEAK_SURNAMES]);
const isVietToken = (t: string) => VIET_GIVEN_TOKENS.has(t) || ALL_SURNAMES.has(t);
const cjkShaped = (t: string) => PINYIN.test(t) || KOREAN.test(t) || OTHER_CJK_SYLLABLES.has(t);
// A Vietnamese name token that pinyin and Korean romanization cannot spell (Thanh, Nguyen,
// Phuong, Linh, Anh): strong evidence even at an East Asian institution.
const vietOnly = (t: string) => isVietToken(t) && !cjkShaped(t);
const cjkNotViet = (t: string) => !isVietToken(t) && cjkShaped(t);

// Countries where shared surnames (Ha, Do, Lai, Mai, Ngo, Ly, ...) usually belong to Korean,
// Chinese, Taiwanese or Cameroonian names.
const EAST_ASIA = new Set([
  'south korea',
  'korea',
  'republic of korea',
  'china',
  'taiwan',
  'hong kong',
  'macau',
  'macao',
  'singapore',
  'malaysia',
  'kr',
  'cn',
  'tw',
  'hk',
  'mo',
  'sg',
  'my',
]);
// Vietnamese surnames that are also Cantonese/Hokkien romanizations (Ngo Chong-Wah, Bui Hiu-Yuet,
// Phan Chia-Wei): not Vietnamese evidence on their own in East Asia.
const CHINESE_TOO = new Set([
  'ngo',
  'phan',
  'bui',
  'lam',
  'ly',
  'mai',
  'ho',
  'ha',
  'lai',
  'ta',
  'to',
  'tang',
  'tong',
  'luu',
  'au',
]);
const CHINESE_REGIONS = new Set([
  'china',
  'hong kong',
  'taiwan',
  'macau',
  'macao',
  'cn',
  'hk',
  'tw',
  'mo',
  // Chinese-Filipino and Chinese-Indonesian surnames (Cristy Grace Ngo, Mindanao; 2026-11-10).
  'philippines',
  'indonesia',
  'ph',
  'id',
]);
const KOREA = new Set(['south korea', 'korea', 'republic of korea', 'kr']);
const AFRICA = new Set(['cameroon', 'nigeria', 'ghana', 'gabon', 'cm', 'ng', 'gh', 'ga']);

// Names whose pattern trips a rule below but whose Vietnamese identity is documented. Each needs
// a source; keep this list short and prefer fixing a rule when a pattern recurs.
const REVIEWED_VIETNAMESE = new Set([
  // Foreign Trade University (Hanoi) degree; owner ruling 2026-11-21 (NonViet-Viet hyphen allowed
  // with other Vietnamese evidence).
  'Ruby Brownen-Trinh',
  // Fused Vietnamese tokens: Huyvu = Huy Vũ, Ledoan = Lê Đoàn (UTC schedule lists Andrew Huyvu Ledoan).
  'Andrew Huyvu Ledoan',
  'Philippe Nghe',
  // Chiem = Chiêm (Vietnamese romanization); Olive View-UCLA directory expands his name to Alan Tu Chiem.
  'Alan Chiem',
  // Viet given name + married surname; her UCLA biography says she was born in Vietnam.
  'Mytien T. Goldberg',
  // Shriners/Harvard profile lists Vietnamese among her languages.
  'Christine L. Mai',
  // Nguy = Ngụy; Cooper profile lists Vietnamese among his languages.
  'Steven T. Nguy',
  // Vassar sociologist; says "I'm Vietnamese" in a published interview.
  'Catherine Do Tan',
  // OUHSC hospitalist; Vietnamese given name Nhi on the official faculty page.
  'Nhi Nai',
  // CSUN profile: "Vietnamese American queer sociologist".
  'Gina Masequesmay',
  // UNSW optometry; Vietnamese spelling of given name Siêu with surname Khưu.
  'Sieu Khuu',
  // La Trobe profile lists Vietnamese language proficiency.
  'Kate Mai',
  // JCU article: Vietnamese maternal grandmother, raised in Vietnamese language and culture.
  'Florence Boulard',
  // UOW: came to Australia from Vietnam.
  'Joseph Tonien',
  // Goldsmiths; personal CV describes her heritage as "French-born Afro/Vietnamese/Cambodian".
  'Chooc Ly Tan',
  // UNNC; fused given name Hainam (Hải Nam) with surname Đỗ.
  'Hainam Do',
  // McMaster social work; her report names her parents as Chinese-Vietnamese refugees from Vietnam.
  'Jennifer Ma',
  // Windsor political science; personal site describes her Franco-Vietnamese heritage.
  'Emmanuelle Richez',
]);

function normalizedParts(name: string): string[] {
  return name
    .split(' - ')[0]
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .replace(/[‐-―−]/g, '-')
    .toLowerCase()
    .split(/\s+/)
    .map((part) => part.replace(/[^a-z-]/g, ''))
    .filter(Boolean);
}

// Rejects only high-confidence non-Vietnamese patterns. A Western given name with a shared
// surname (Ryan Doan, Wendy Quach, Kevin Le) passes: the roster has many such members, so those
// leads need the usual appointment check, not a name rejection. `country` is the candidate's
// institution country, when known.
export function screenVietnameseName(name: string, country?: string): NameScreen {
  if (REVIEWED_VIETNAMESE.has(name.split(' - ')[0].trim())) {
    return { likely: true, reason: 'reviewed: Vietnamese despite the name pattern' };
  }
  const tokens = nameTokens(name.replace(/[‐-―−]/g, '-'));
  if (tokens.length < 2) return { likely: true, reason: 'single-token name (not screened)' };
  const parts = normalizedParts(name);
  const last = tokens[tokens.length - 1];
  const strong = tokens.find((t) => STRONG_SURNAMES.has(t));
  const shared = tokens.find((t) => WEAK_SURNAMES.has(t));
  const surnameIndex = ALL_SURNAMES.has(last)
    ? tokens.length - 1
    : tokens.findIndex((t) => STRONG_SURNAMES.has(t) || WEAK_SURNAMES.has(t));
  const given = surnameIndex >= 0 ? tokens.filter((_, index) => index !== surnameIndex) : tokens;
  const givenVietOnly = given.some(vietOnly);
  const givenViet = given.filter((t) => VIET_GIVEN_TOKENS.has(t));
  const givenCjk = given.filter(cjkNotViet);
  const where = (country ?? '').trim().toLowerCase();

  // A hyphenated given name made only of Chinese/Korean syllables ("Dao-Xin", "Wai-Meng",
  // "Sang-Do"), in a name with no Vietnamese-only token elsewhere. Vietnamese hyphenated names
  // ("Thuy-Duong", "Hai-Dang") never contain a Chinese/Korean-shaped syllable that is not also
  // Vietnamese.
  for (const part of parts.filter((p) => p.includes('-'))) {
    const pieces = part.split('-').filter(Boolean);
    if (pieces.length < 2 || pieces.some((p) => p.length > 7)) continue;
    // The surname doesn't count here: Ngo/Phan are also Chinese (Chong-Wah Ngo, Chia-Wei Phan).
    if (tokens.some((t) => !pieces.includes(t) && !CHINESE_TOO.has(t) && vietOnly(t))) continue;
    // Outside East Asia, a Vietnamese given name in the hyphenated part with a Vietnamese surname
    // last (Daniel Tuan-Dan Le: Tuấn) is Vietnamese even when the other piece looks Chinese.
    if (
      !EAST_ASIA.has(where) &&
      !CHINESE_REGIONS.has(where) &&
      ALL_SURNAMES.has(last) &&
      pieces.some((p) => VIET_GIVEN_TOKENS.has(p))
    )
      continue;
    if (
      pieces.every((p) => isVietToken(p) || cjkShaped(p)) &&
      pieces.some(cjkNotViet) &&
      !pieces.some(vietOnly)
    ) {
      return {
        likely: false,
        reason: `Chinese/Korean-style hyphenated given name "${part}"`,
      };
    }
  }

  if (CHINESE_KOREAN_SURNAMES.has(last) && !strong && !givenVietOnly) {
    return { likely: false, reason: `Chinese/Korean surname "${last}"` };
  }
  if (!strong && !givenVietOnly && givenCjk.length >= 2) {
    return { likely: false, reason: 'Chinese/Korean-style given names' };
  }
  if (EAST_ASIA.has(where) && !strong && !givenVietOnly && givenCjk.length > 0) {
    return {
      likely: false,
      reason: `Chinese/Korean-style given name "${givenCjk[0]}" at an institution in ${country}`,
    };
  }
  // "Mai" is also a Chinese, German and Arabic name (Liqiang Mai, Volker Mai, Mai Khalaf): when
  // it is the only Vietnamese name token, it is not enough. Owner ruling 2026-11-10.
  if (tokens.includes('mai') && tokens.every((t) => t === 'mai' || !isVietToken(t))) {
    return { likely: false, reason: '"Mai" is the only Vietnamese name token' };
  }
  // Korean names reuse Vietnamese-looking syllables (Sang-Do Ha, Do Sang Kim): at a Korean
  // institution, require a token Korean romanization cannot spell.
  if (KOREA.has(where) && !tokens.some(vietOnly)) {
    return {
      likely: false,
      reason: `no Vietnamese-only name token at an institution in ${country}`,
    };
  }
  if (
    CHINESE_REGIONS.has(where) &&
    givenViet.length === 0 &&
    !tokens.some((t) => vietOnly(t) && !CHINESE_TOO.has(t))
  ) {
    return {
      likely: false,
      reason: `no Vietnamese given name at an institution in ${country}`,
    };
  }
  // Gaelic "Mac ___" surnames (Ralph Mac Nally, Ciarán Mac an Bhaird) and "Mac" as a Western
  // given name or nickname (Mac H. Alford, James "Mac" Hyman): Mac is not the surname position
  // and another token is not Vietnamese. Vietnamese Mạc stays: "Mac Van Nam" (all Vietnamese
  // tokens) and Western order "Kevin Mac" (Mac last). Owner ruling 2026-11-10 (#1047).
  if (
    !strong &&
    tokens.includes('mac') &&
    last !== 'mac' &&
    tokens.some((t) => t !== 'mac' && !isVietToken(t))
  ) {
    return {
      likely: false,
      reason: 'Gaelic "Mac" surname prefix or "Mac" given name/nickname',
    };
  }
  // Married hyphenated surname: a non-Vietnamese birth surname first, a Vietnamese surname
  // added second, and no Vietnamese token anywhere else (Rosa Schiano-Phan, Kaylon
  // Bruner-Tran). Vietnamese-first double surnames (Nguyen-Feng, Tran-Gia) and names with a
  // Vietnamese given name (Hoa Briscoe-Tran) still pass. Owner ruling 2026-11-10.
  const lastPart = parts[parts.length - 1] ?? '';
  const surnamePieces = lastPart.split('-').filter(Boolean);
  if (
    surnamePieces.length === 2 &&
    !isVietToken(surnamePieces[0]) &&
    ALL_SURNAMES.has(surnamePieces[1]) &&
    parts.slice(0, -1).every((p) => !p.split('-').some(isVietToken))
  ) {
    return {
      likely: false,
      reason: `married hyphenated surname "${lastPart}"`,
    };
  }
  // "Ngo" is also a Cameroonian name element ("Valentina Josiane Ngo Bitoungui").
  if (AFRICA.has(where) && givenViet.length === 0) {
    return {
      likely: false,
      reason: `no Vietnamese given name at an institution in ${country}`,
    };
  }

  if (strong) return { likely: true, reason: `Vietnamese surname "${strong}"` };
  if (shared && givenViet.length > 0) {
    return {
      likely: true,
      reason: `surname "${shared}" with Vietnamese given name "${givenViet[0]}"`,
    };
  }
  if (shared)
    return {
      likely: true,
      reason: `shared surname "${shared}"; heritage unverified`,
    };
  if (givenViet.length > 0)
    return { likely: true, reason: `Vietnamese given name "${givenViet[0]}"` };
  return { likely: false, reason: 'no Vietnamese name token' };
}

export function isLikelyVietnameseName(name: string, country?: string): boolean {
  return screenVietnameseName(name, country).likely;
}
