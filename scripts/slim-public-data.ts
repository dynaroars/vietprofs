import { access, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Roster } from '../src/data.ts';

// The deployed copies of the roster JSON drop bookkeeping the site never shows and are minified.
// public/ keeps the full source of truth; only dist/ (what visitors download) is slimmed.
// portraitSource stays shipped because submit.ts prefills and diffs it in edit mode.
const UNSHIPPED_FIELDS = ['directFields'] as const;

const dist = resolve(import.meta.dirname, '..', 'dist');

async function rewrite(file: string, transform: (value: unknown) => unknown) {
  const path = resolve(dist, file);
  try {
    await access(path);
  } catch {
    return;
  }
  const before = await readFile(path, 'utf8');
  const after = JSON.stringify(transform(JSON.parse(before)));
  await writeFile(path, after);
  console.log(
    `Slimmed dist/${file}: ${Math.round(before.length / 1024)} KB -> ${Math.round(after.length / 1024)} KB`,
  );
}

const slimRoster = (roster: unknown) =>
  (roster as Roster).map((person) => {
    const shipped: Record<string, unknown> = { ...person };
    for (const field of UNSHIPPED_FIELDS) delete shipped[field];
    return shipped;
  });

await rewrite('data.json', slimRoster);
await rewrite('relationships.json', (database) => database);
