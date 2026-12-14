// A supervisor's CV has two separate pieces of evidence. The byline identifies
// the supervisor, and a dated row under a doctoral supervision heading identifies
// the graduate. Neither an occurrence elsewhere nor a user-supplied excerpt can
// set the boundaries of the section or drop the second supervisor.
import { stripDiacritics } from '../../src/utils.ts';

const spaces = (s: string) => s.trim().replace(/\s+/g, ' ');
const fold = (s: string) => stripDiacritics(spaces(s)).toLowerCase();
const fullName = /^\p{L}[\p{L}.’'-]*(?: \p{L}[\p{L}.’'-]*)+$/u;

type Row = { text: string; student: string; year: number; second?: string };

function numbered(body: string, detailed: boolean): Row[] {
  const rows: Row[] = [];
  const entries = body.split(/(?=^\d+\. )/m);
  for (const entry of entries) {
    const [first, ...rest] = entry.trim().split('\n');
    const match = detailed
      ? /^(\d+)\. (.+?), Ph\.D\., [A-Za-z]{3,9}\.? (\d{4})$/.exec(first)
      : /^(\d+)\. (.+?) ?\(Ph\.?D\.? (\d{4})(?:, co-advised with (.+))?\)$/.exec(first);
    if (!match || Number(match[1]) !== rows.length + 1 || !fullName.test(match[2])) break;
    let second = match[4];
    let text = first;
    if (detailed) {
      const co = /^\((.+), co-advis[eo]r\)$/.exec(rest[0]);
      if (co) {
        second = co[1];
        text += ` ${rest.shift()}`;
      }
      // The following two fields delimit the advising block in detailed lists.
      const tail = rest.join('\n');
      if (
        !/^Dissertation Title: .+/.test(tail) ||
        !/\nEmployment: .+/.test(tail) ||
        /\b(?:advis[eo]rs?|supervis\w*|committee|examiners?|mentors?|students?)\b/i.test(tail)
      )
        break;
    } else if (rest.length) break;
    if (second && !fullName.test(second)) break;
    rows.push({ text, student: match[2], year: Number(match[3]), second });
  }
  return rows;
}

function dated(body: string, institution: string): Row[] {
  const rows: Row[] = [];
  // These rows can wrap in the middle of a date. Consume complete rows only,
  // stopping before the next heading (often external examination).
  for (const line of body.split(/(?<=\d{4}\.)\n/)) {
    const text = spaces(line);
    const match =
      /^([^,]+), Graduate School of [\p{L} &-]+, ([^,]+), [\p{L} ]+, [A-Z][a-z]+\.? \d{4}[–-][A-Z][a-z]+\.? (\d{4})\.$/u.exec(
        text,
      );
    if (!match || !fullName.test(match[1]) || fold(match[2]) !== fold(institution)) {
      // A note or an extra role after a date may qualify the preceding row.
      if (text && !/^PhD Thesis \(External\) Examiner\b/.test(text)) return [];
      break;
    }
    rows.push({ text, student: match[1], year: Number(match[3]) });
  }
  return rows;
}

export function checkSupervisorCV({
  page,
  graduate,
  institution,
  year,
  advisors,
  quote,
}: {
  page: string;
  graduate: string;
  institution?: string;
  year?: number;
  advisors: string[];
  quote: string;
}): string | null {
  if (!year || !institution || !advisors.length) return 'expected a dated doctorate';
  const cv = page
    .normalize('NFKC')
    .replace(/\r\n?|\f/g, '\n')
    .trim();
  const front = cv.slice(0, 400);
  const header =
    /^(?:(?:Vita [–-] |Curriculum Vitae\n+)([^\n]+)|([^\n]+)\nCurriculum Vitae)\n/i.exec(front);
  const author = header?.[1] ?? header?.[2];
  if (
    !author ||
    !fullName.test(author) ||
    fold(author) !== fold(advisors[0]) ||
    !front
      .split('\n')
      .slice(1, 9)
      .some((line) =>
        fold(line)
          .split(', ')
          .some((part) => part.replace(/\.$/, '') === fold(institution)),
      )
  )
    return 'expected the supervisor’s CV and doctoral institution';

  const headings = [
    ...cv.matchAll(
      /^(Supervision\nPh\.D\. Students|Ph\.D\. Dissertations Supervised|PhD Thesis Advis[eo]r)\n/gm,
    ),
  ];
  if (headings.length !== 1) return 'expected one explicit doctoral supervision section';
  const head = headings[0];
  const body = cv.slice(head.index + head[0].length);
  const rows = head[1].startsWith('PhD Thesis')
    ? dated(body, institution)
    : numbered(body, head[1].endsWith('Supervised'));

  // Allow omission of a roster middle initial, never a different full name.
  const name = fold(graduate.split(' - ')[0]);
  if (!fullName.test(name) || advisors.some((person) => name === fold(person)))
    return 'expected a distinct graduate and supervisor';
  const matches = rows.filter(
    ({ student }) =>
      fold(student) === name || fold(student) === name.replace(/ \p{L}\.?(?= )/gu, ''),
  );
  if (
    matches.length !== 1 ||
    matches[0].year !== year ||
    spaces(quote.normalize('NFKC')) !== matches[0].text
  )
    return 'expected one complete doctoral student row with the recorded year';
  if (advisors.some((person) => fold(matches[0].student) === fold(person)))
    return 'expected a distinct graduate and supervisor';
  const second = matches[0].second;
  if (
    second
      ? advisors.length !== 2 || fold(advisors[1]) !== fold(second) || fold(second) === fold(author)
      : advisors.length !== 1
  )
    return 'different co-advisor on the student row';
  return null;
}
