// Older Vaasa dissertations can have scanned front matter followed by
// text-searchable journal articles. Treat the printed supervisor table
// independently of the articles, acknowledgments and examination committee.
import { execFileSync } from 'node:child_process';
import { stripDiacritics } from '../../src/utils.ts';

export function readVaasaPage(pdf: Buffer, page: 3 | 4): string {
  const n = String(page);
  const image = execFileSync(
    'pdftoppm',
    ['-singlefile', '-f', n, '-l', n, '-scale-to', '1800', '-gray', '-'],
    { input: pdf, maxBuffer: 4 << 20, timeout: 20_000 },
  );
  return execFileSync('tesseract', ['stdin', 'stdout', '-l', 'eng', '--psm', '6'], {
    input: image,
    timeout: 20_000,
    env: { ...process.env, OMP_THREAD_LIMIT: '1' },
  }).toString();
}

type Input = {
  url: string;
  responseUrl: string;
  institution?: string;
  year?: number;
  graduate: string;
  advisors: string[];
  quote: string;
  readPage: (page: 3 | 4) => string;
};

function fold(value: string) {
  return stripDiacritics(value.normalize('NFKC'))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function checkVaasaDissertation(input: Input): string | null {
  const { url, responseUrl, institution, year, graduate, advisors, quote, readPage } = input;
  if (
    institution !== 'University of Vaasa' ||
    !year ||
    url !== responseUrl ||
    !/^https:\/\/osuva\.uwasa\.fi\/server\/api\/core\/bitstreams\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\/content$/.test(
      url,
    )
  )
    return 'expected a dated University of Vaasa dissertation PDF';

  const defense = fold(readPage(3));
  if (
    !/^academic dissertation\b.*\buniversity of vaasa for public examination on\b/.test(defense) ||
    defense.match(/\b\d{4}\b/g)?.join() !== String(year)
  )
    return 'different or missing Vaasa defense record';

  const lines = readPage(4)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const author = lines.filter((line) => /^Author\s+/i.test(line));
  if (
    author.length !== 1 ||
    fold(author[0].split(/https?:\/\/orcid\.org\//i)[0]) !==
      fold(`Author ${graduate.split(' - ')[0]}`)
  )
    return 'different or missing Vaasa author';

  // A Custos chairs the examination. This person can also appear as a
  // supervisor, so end the table at the label, before the repeated name.
  const start = lines.findIndex((line) => /^Supervisors?\b/.test(line));
  const end = lines.findIndex((line) => /^Custos\b/.test(line));
  if (start !== lines.indexOf(author[0]) + 1 || end <= start || (end - start) % 2 !== 0)
    return 'missing or ambiguous supervisor rows';
  const rows = lines.slice(start, end);
  if (fold(quote) !== fold(rows.join(' '))) return 'expected the complete Vaasa supervisor table';
  if (rows.length !== 2 * advisors.length || new Set(advisors.map(fold)).size !== advisors.length)
    return 'incomplete or duplicate Vaasa supervisors';
  for (const [index, name] of advisors.entries()) {
    const row = index === 0 ? rows[0].replace(/^Supervisors?\s+/, '') : rows[2 * index];
    const listed = /^(?:(?:Assistant |Associate )?Professor|Dr\.?)\s+(.+)$/.exec(row);
    if (
      !listed ||
      fold(name).split(' ').length < 2 ||
      fold(name) !== fold(listed[1]) ||
      !/^University of Vaasa\. School of [\p{L} ,&-]+\.?$/u.test(rows[2 * index + 1])
    )
      return 'different or unreadable Vaasa supervisor';
  }
  return null;
}
