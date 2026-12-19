import { load } from 'cheerio/slim';

/** Parse once and keep source offsets for the profile-link footer heuristic. */
export function parsePage(html: string) {
  const $ = load(html, { xml: { xmlMode: false, withStartIndices: true } });
  $('script,style,template,noscript').remove();
  return $;
}

export function stripHtml(html: string): string {
  const $ = parsePage(html);
  $('head').remove();
  $('*').before(' ').after(' ');
  return $.root()
    .text()
    .replace(/\uFFFD/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
