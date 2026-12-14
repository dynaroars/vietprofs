// Match the quoted passage. A surname elsewhere on the page, including in a
// bibliography or a different student's record, cannot corroborate an advisor.
import { nameTokens, namesMatch } from '../../src/identity.ts';
import { stripDiacritics } from '../../src/utils.ts';

const cue =
  /\b(?:advis(?:or|er)s?|advised by|studied under|ph ?d under|d ?phil under|under (?:professor|prof|dr)|under the (?:guidance|direction|supervision|mentorship)|supervis(?:ors?|ed by|ion)|mentors?|mentored by|directed by|directors?|promotor(?:s|es)?|promoteur|betreuer(?:in)?|unter der betreuung von|betreut (?:von|durch)|doktorvater|doktormutter|direct(?:eurs?|rices?)|direction de|sous la (?:co ?)?direction (?:du|des|d)|encadre[es]? par|major professor)\b/;

function normalized(value: string) {
  return stripDiacritics(value.normalize('NFKC'))
    .toLowerCase()
    .replace(/\u00ad/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function checkAdvisorPassage(
  page: string,
  quote: string,
  advisors: string[],
): string | null {
  if (!advisors.length || new Set(advisors.map(normalized)).size !== advisors.length)
    return 'missing or duplicate advisor';
  const passage = normalized(quote);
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
    if (!name || !(padded.includes(` ${name} `) || padded.includes(` ${inverted} `))) {
      return `advisor not in quote: ${advisor}`;
    }
  }
  return null;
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
