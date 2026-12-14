import { stripDiacritics } from '../../src/utils.ts';

export type Person = {
  id: string;
  name: string;
  university: string;
  department?: string;
  rank?: string;
  profileUrl: string;
  websiteUrl?: string;
  scholarUrl?: string;
  portrait?: string;
  portraitSource?: string;
  directFields?: string[];
};
export type SourceType =
  | 'official_faculty'
  | 'personal_homepage'
  | 'lab_site'
  | 'authoritative_academic'
  | 'scholar_profile'
  // Supplied by a maintainer who viewed the scholar's LinkedIn profile; never fetched by this script.
  | 'linkedin_profile';
export type Confidence = 'HIGH' | 'MEDIUM' | 'LOW';

// `archivedAt` marks a stored page read from its Wayback Machine copy (the live page was down or
// refused us): its candidates are review-only, since the snapshot may predate a newer photo.
export type Page = { url: string; sourceType: SourceType; stored: boolean; archivedAt?: string };
export type Candidate = {
  imageUrl: string;
  page: Page;
  identitySignals: string[];
  urlHasNameEvidence: boolean;
  altHasNameEvidence?: boolean;
  score: number;
};

function absoluteUrl(value: string, base: string): string {
  try {
    return new URL(value, base).href;
  } catch {
    return '';
  }
}
export function cleanUrl(value: string): string {
  return value
    .replace(/&(?:amp|#0*38|#x0*26);/gi, '&')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"');
}
// Split camelCase and letter/digit runs so filenames like "12136_LocBui_400x425" yield "loc" and "bui".
function normalizedWords(value: string): string[] {
  return stripDiacritics(value)
    .replace(/[a-z](?=[A-Z])|[A-Za-z](?=\d)|\d(?=[A-Za-z])/g, '$& ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}
function matchesWords(value: string, includes: (word: string) => boolean, minimum: number) {
  const words = normalizedWords(value).filter((word) => word.length > 1);
  return (
    words.length > 0 && new Set(words.filter(includes)).size >= Math.min(minimum, words.length)
  );
}
export function hasWordEvidence(value: string, context: string, minimum = 2): boolean {
  const found = new Set(normalizedWords(context));
  return matchesWords(value, (word) => found.has(word), minimum);
}
// Also accept the whole name run together, as in researchmap.jp/nguyenchinghia/avatar.jpg.
function compact(value: string): string {
  return normalizedWords(value).join('');
}
export function hasNameEvidence(name: string, context: string): boolean {
  const words = normalizedWords(name.split(' - ')[0]);
  if (!words.some((word) => word.length > 1)) return false;
  const runTogether = [words.join(''), [...words.slice(-1), ...words.slice(0, -1)].join('')]; // given-first or surname-first
  const text = compact(context);
  return (
    hasWordEvidence(words.join(' '), context, 2) ||
    runTogether.some((whole) => whole.length >= 10 && text.includes(whole))
  );
}

function identitySignals(
  person: Person,
  named: boolean,
  context: string,
  page: Page,
  pageWords: ReadonlySet<string>,
): string[] {
  const local = new Set(normalizedWords(context));
  const includes = (word: string) => pageWords.has(word) || local.has(word);
  const signals: string[] = [];
  if (named) signals.push('name');
  if (matchesWords(person.university, includes, 2)) signals.push('institution');
  if (person.department && matchesWords(person.department, includes, 2)) signals.push('department');
  if (person.rank && matchesWords(person.rank, includes, 1)) signals.push('rank');
  if (page.stored) signals.push('stored_roster_url');
  return signals;
}

// Keep the same exclusions for freshly extracted images, older review
// entries and --store. Profiles RNS uses a 9x9 GIF to expand a section.
// Restrict the match to specific filenames. Some SVGs embed real photos.
function nonPhotoAsset(path: string): boolean {
  return (
    /\/(?:person|default|photo[-_]default|fallback-profile-picture|elsevier|[\w-]+-shield)\.svg$/i.test(
      path,
    ) ||
    /\/(?:(?:plus|minus)sign\.gif|flag-red\.png)$/i.test(path) ||
    /\/(?:missing|default(?:[-_]doctor)?|directorygenericphoto|member-no-picture|provider-avatar-(?:male|female)(?:-rectangle)?|profile-nopic(?:-e\d+)?(?:-\d+x\d+)?|cropped-cover(?:-\d+)?)\.(?:png|jpe?g|webp)$/i.test(
      path,
    )
  );
}

// A tracking beacon can carry the complete faculty URL as its referrer.
// Never download a known beacon, even from a previously saved review entry.
export function nonPortraitUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return true;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return (
    !/^https?:$/.test(url.protocol) ||
    nonPhotoAsset(imagePath(url)) ||
    /(?:^|\.)(?:doubleclick\.net|googleadservices\.com|google-analytics\.com|googletagmanager\.com|googlesyndication\.com|adsrvr\.org|bat\.bing\.(?:net|com)|px\.ads\.linkedin\.com|[pd]x\.mountain\.com|dtscout\.com|tvspix\.com|avads\.net|ads-engagement\.presage\.io|ad\.ipredictive\.com|adroll\.com|prism\.app-us1\.com|social-plugins\.line\.me|t\.co)$/.test(
      host,
    ) ||
    /facebook\.com\/tr|analytics|[/.]pixel|\/envoyer-cette-page-a-un-ami\b/i.test(
      host + url.pathname,
    )
  );
}

// Query strings, fragments and hostnames can identify the page owner on
// every asset. Retain paths of actual photos served by image optimizers.
function imagePath(url: URL) {
  let path = url.pathname;
  if (/(?:^|\/)(?:image|img|photo|portrait|resize)\/?$/i.test(path)) {
    const target = url.searchParams.get('url') ?? url.searchParams.get('src');
    if (target && URL.canParse(target, url)) {
      const file = new URL(target, url);
      if (/^https?:$/.test(file.protocol) && /\.(?:jpe?g|png|webp|gif|svg)$/i.test(file.pathname))
        path = file.pathname;
    }
  }
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

// A lab owner's name may be part of every URL on the site. Use the
// filename, including named originals served through a rendition URL.
// Some universities expose a person's photo at /<name>/thumbnail.
function namesImage(name: string, path: string): boolean {
  const parts = path.split('/').filter(Boolean);
  const file = parts.at(-1) ?? '';
  if (hasNameEvidence(name, file)) return true;
  if (
    /^(?:thumbnail|photo|headshot|image|portrait|avatar)(?:_[a-z0-9]+)?(?:\.(?:jpe?g|png|webp))?$/i.test(
      file,
    )
  )
    return hasNameEvidence(name, parts.at(-2) ?? '');
  return parts.some((part) => /\.(?:jpe?g|webp|png)$/i.test(part) && hasNameEvidence(name, part));
}

// Use explicit labels only. Alt text can describe a setting or include just
// an academic title and surname. Campus templates sometimes reuse the name
// of a different person, so a disagreement calls for review.
function hasPortraitName(alt: string): boolean {
  const label = alt.trim().replace(/^(?:portrait|picture|photo|headshot) of\s+/i, '');
  if (label === alt.trim()) return false;
  const name = label.replace(/^(?:mr|mrs|ms|dr|prof|professor)\.?\s+/i, '');
  return /^\p{Lu}[\p{L}.'’-]+\s+\p{Lu}[\p{L}.'’-]+/u.test(name);
}

function folderPhoto(name: string, path: string, tag: string): boolean {
  if (!hasNameEvidence(name, path)) return false;
  if (/\/(?:members|auteurs|connections-images)\//i.test(path)) return true;
  const width = Number(tag.match(/\swidth=["']?(\d+)(?:px)?(?=["'\s/>])/i)?.[1]);
  const height = Number(tag.match(/\sheight=["']?(\d+)(?:px)?(?=["'\s/>])/i)?.[1]);
  return width >= 120 && height >= 120 && width / height >= 0.6 && width / height <= 1.55;
}

// The same URL often occurs in both an img tag and a second attribute.
// Constructing a Map from descending scores kept the last, weakest copy.
export function rankedCandidates(candidates: Candidate[]) {
  const best = new Map<string, Candidate>();
  for (const item of candidates) {
    const previous = best.get(item.imageUrl);
    if (!previous || previous.score < item.score) best.set(item.imageUrl, item);
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

export function imageCandidates(html: string, page: Page, person: Person): Candidate[] {
  const candidates: Candidate[] = [];
  // Directory pages can contain hundreds of images. Tokenize the shared
  // evidence once, and only when at least one candidate qualifies.
  let pageWords: Set<string> | undefined;
  const conflictingLabels = new Set<string>();
  const add = (raw: string, context: string, allowUnnamed = true) => {
    const imageUrl = absoluteUrl(cleanUrl(raw), page.url);
    if (!raw.trim() || nonPortraitUrl(imageUrl)) return;
    const parsedUrl = new URL(imageUrl);
    const path = imagePath(parsedUrl);
    if (/\{\{|<svg\b/i.test(path)) return;
    const labels = (
      context.match(/\s(?:class|id|alt|title|aria-label)\s*=\s*(["'])[^"']*\1/gi) ?? []
    ).join(' ');
    const low = `${path} ${labels}`.toLowerCase();
    // Frames and scripts (cookie banners, chat widgets) also match the generic src= pattern.
    // Keep image-serving dynamic endpoints such as photo.php or PhotoHandler.aspx.
    if (
      /\.(?:html?|js|css)$/i.test(parsedUrl.pathname) ||
      (/\.(?:php|aspx?)$/i.test(parsedUrl.pathname) &&
        !/photo|image|img|avatar|portrait|pic|media|file/i.test(parsedUrl.pathname))
    )
      return;
    const urlHasName = namesImage(person.name, path);
    const altMatch = context.match(/\salt\s*=\s*(["'])([^"']*)\1/i);
    const altHasName = Boolean(altMatch && hasNameEvidence(person.name, altMatch[2]));
    // Repeated src-only matches must not erase contradictory alt text.
    if (altMatch && !altHasName && hasPortraitName(altMatch[2])) conflictingLabels.add(imageUrl);
    // Test the path and markup, not the hostname, and match short words whole: "search" used to
    // reject every image on researchmap.jp, research.monash.edu, researchers.mq.edu.au, and so on.
    // Drop event handlers first: Pure portals put a "no-portrait" fallback in every photo's onerror.
    const screened =
      `${parsedUrl.pathname} ${context.replace(/\son[a-z]+=(["'])[\s\S]*?\1/gi, '')}`.toLowerCase();
    if (
      /no[-_ ]?(portrait|photo|image)|place[-_ ]?holder|logo|favicon|sprite|gravatar|wordmark|monogram|banner|silhouette|blank|default[-_ ]?(profile|avatar|image|photo)/i.test(
        screened,
      )
    )
      return;
    if (
      /(?<![a-z])(?:icons?|qr|nav|menu|search|arrow)(?![a-z])/i.test(screened) ||
      (!urlHasName &&
        !altHasName &&
        /(?<![a-z])(?:header|hero|background)(?![a-z])/i.test(screened))
    )
      return;
    const named = urlHasName || altHasName || hasNameEvidence(person.name, labels);
    // Personal sites often label only the role of the image. An unambiguous
    // profile marker or a portrait-sized image in the owner's directory
    // can supply a review lead on a stored page. Neither can authorize storage.
    const profileMarkup =
      allowUnnamed &&
      page.stored &&
      !named &&
      (/profile|portrait|headshot|avatar|mugshot|(?<![a-z])(?:me|photo|pic|bio|self|my picture)(?![a-z])/i.test(
        `${path.split('/').pop()} ${labels}`,
      ) ||
        folderPhoto(person.name, path, context));
    if (!named && !profileMarkup) return;
    pageWords ??= new Set(normalizedWords(html.slice(0, 200_000)));
    const identity = identitySignals(person, named, low, page, pageWords);
    if (profileMarkup) identity.push('profile_markup');
    else if (identity.length < 2) return;
    let score = (profileMarkup ? 0 : 10) + identity.length * 5 + (altHasName ? 4 : 0);
    if (/portrait|headshot|profile|photo|avatar|faculty|people|person|staff/.test(low)) score += 4;
    if (/\.(?:jpe?g|png|webp)(?:[/?#]|$)/i.test(imageUrl)) score += 5;
    // Page previews can be shared across a whole department. Prefer the
    // visible image when the same URL also appears on the page.
    if (/^<meta\b/i.test(context)) {
      identity.push('social_preview');
      score -= 1;
    }
    candidates.push({
      imageUrl,
      page,
      identitySignals: identity,
      urlHasNameEvidence: urlHasName,
      altHasNameEvidence: altHasName,
      score,
    });
  };
  // Exclude non-image elements and one-pixel beacons before any of
  // the attribute fallbacks, including lazy sources and srcset.
  const markup = html
    .replace(/<(?:iframe|script|embed|object)\b[^>]*>/gi, '')
    .replace(/<img\b[^>]*>/gi, (tag) => {
      if (/\s(?:width|height)\s*=\s*["']?[01](?:px)?(?=["'\s/>])/i.test(tag)) return '';
      const alt = tag.match(/\salt\s*=\s*(["'])(.*?)\1/i)?.[2] ?? '';
      return /\b(?:exterior profile of|meets with|poses with|group (?:photo|portrait)|group of)\b/i.test(
        alt,
      )
        ? ''
        : tag;
    });
  for (const match of markup.matchAll(
    /<meta\b[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["'][^>]*>/gi,
  ))
    add(match[1], match[0]);
  for (const match of markup.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi))
    add(match[1], match[0]);
  for (const match of markup.matchAll(
    /<img\b[^>]*\b(?:data-src|data-lazy-src|data-original|data-image)=["']([^"']+)["'][^>]*>/gi,
  ))
    add(match[1], match[0]);
  for (const match of markup.matchAll(
    /\b(?:src|data-src|data-lazy-src|data-original|data-image|imageUrl)=["']([^"']+)["']/gi,
  ))
    add(match[1], match[0]);
  // Some staff cards expose the portrait only in srcset. Preserve their
  // labels. A comma can also occur inside a crop URL or data URI.
  for (const [tag] of markup.matchAll(/<(?:img|source)\b[^>]*>/gi)) {
    // Extra sizes of a lone unnamed portrait do not form a gallery.
    const primary = !/\ssrc=["'](?!data:)[^"']+["']/i.test(tag);
    const alt = tag.match(/\salt\s*=\s*(["'])(.*?)\1/i)?.[2] ?? '';
    for (const match of tag.matchAll(/\s(?:data-)?srcset=["']([^"']+)["']/gi))
      for (const source of match[1].matchAll(/(\S+)(?:\s+[\d.]+[wx]\s*(?:,|$))?/gi))
        add(
          source[1].replace(/,+$/, ''),
          primary || hasPortraitName(alt) ? tag : match[0],
          primary,
        );
  }
  // JSON values are only usable as absolute or root-relative URLs: a bare filename such as Pure's
  // "image" : "u1147545.jpg" isn't relative to the page and resolves to a path that doesn't exist.
  for (const match of markup.matchAll(/"image"\s*:\s*"([^"]+)"/gi))
    if (/^(?:https?:)?\//i.test(match[1])) add(match[1], match[0]);
  for (const match of markup.matchAll(
    /background-image\s*:\s*url\((?:["']?)([^)'"\s]+)(?:["']?)\)/gi,
  ))
    add(match[1], match[0]);
  const ranked = rankedCandidates(candidates);
  for (const item of ranked)
    if (conflictingLabels.has(item.imageUrl)) item.identitySignals.push('conflicting_label');
  // An unnamed profile picture is a review lead only when it stands
  // alone. On a directory or gallery, require person-specific evidence.
  return ranked.length <= 1 ? ranked : ranked.filter((c) => c.identitySignals.includes('name'));
}

export function confidence(candidate: Candidate): Confidence {
  if (
    candidate.page.sourceType === 'scholar_profile' &&
    candidate.page.stored &&
    candidate.identitySignals.includes('name')
  ) {
    return 'HIGH';
  }
  const directSource = candidate.page.sourceType !== 'authoritative_academic';
  const corroborated = candidate.identitySignals.some((signal) =>
    ['institution', 'department', 'rank'].includes(signal),
  );
  // Accept direct stored-page candidates when either the image URL or the <img> alt text names
  // the scholar (still gated by YuNet one-face, size, aspect, and visual review).
  return directSource &&
    !candidate.page.archivedAt &&
    !candidate.identitySignals.includes('social_preview') &&
    !candidate.identitySignals.includes('conflicting_label') &&
    corroborated &&
    candidate.identitySignals.includes('stored_roster_url') &&
    (candidate.urlHasNameEvidence || Boolean(candidate.altHasNameEvidence))
    ? 'HIGH'
    : 'MEDIUM';
}
