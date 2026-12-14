// npm run --silent thesis-leads -- --file /tmp/theses.ndjson.gz [--since 2015]
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { createGunzip } from 'node:zlib';
import type { Roster } from '../src/data.ts';
import { thesisLeads } from './lib/thesis-leads.ts';

const {
  values: { file, since },
} = parseArgs({
  options: { file: { type: 'string' }, since: { type: 'string', default: '2015' } },
});
if (!file) throw new Error('Pass --file with an ABES .ndjson or .ndjson.gz file');
const roster: Roster = JSON.parse(await readFile('public/data.json', 'utf8'));
const raw = createReadStream(file);
const input = file.endsWith('.gz') ? raw.pipe(createGunzip()) : raw;
if (input !== raw) raw.on('error', (error) => input.destroy(error));
const lines = createInterface({ input, crlfDelay: Infinity });
try {
  const report = await thesisLeads(lines, roster, Number(since));
  console.log(JSON.stringify(report, null, 2));
} finally {
  raw.destroy();
  input.destroy();
}
