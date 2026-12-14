import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import {
  formatPortraitQueue,
  mergePortraitQueue,
  PORTRAIT_QUEUE_FILE,
  type PortraitQueueItem,
} from '../scripts/maintenance-logs.ts';

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'vietprofs-portraits-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'public'));
  mkdirSync(join(cwd, 'maintenance'));
  const file = join(cwd, PORTRAIT_QUEUE_FILE);
  const ledger = join(cwd, 'maintenance/portrait-provenance.json');
  const roster = join(cwd, 'public/data.json');
  const run = (...args: string[]) =>
    execFileSync(process.execPath, [resolve('scripts/fetch-portraits.ts'), '--status', ...args], {
      cwd,
      stdio: 'pipe',
    });
  return { run, file, ledger, roster, cwd };
}

test('portrait sync repairs absent batch numbers and preserves attempts across repeated runs', (t) => {
  const { run, file, ledger, roster } = fixture(t);
  const ids = Array.from({ length: 12 }, (_, i) => `vp-${1000 + i}`);
  const broken = ids.map((id, i) => ({
    id,
    batch: i === 0 ? 7 : i === 1 ? undefined : null,
    status: 'unresolved',
    note: 'already checked',
  }));
  const before = JSON.stringify([...broken, { id: 'retired', batch: 4, status: 'pending' }]);
  writeFileSync(file, before);
  writeFileSync(roster, JSON.stringify([...ids, 'vp-2000', 'vp-2001'].map((id) => ({ id }))));
  writeFileSync(
    ledger,
    JSON.stringify({ version: 1, entries: { 'vp-2000': { outcome: 'not_found' } } }),
  );
  run();
  assert.equal(readFileSync(file, 'utf8'), before);
  run('--sync');
  const saved = readFileSync(file, 'utf8');
  const items: PortraitQueueItem[] = JSON.parse(saved);
  assert.deepEqual(
    items.map(({ id }) => id),
    [...ids, 'vp-2000', 'vp-2001'],
  );
  assert.deepEqual(
    items.map(({ batch }) => batch),
    [7, ...Array(10).fill(8), 9, 10, 10],
  );
  assert.ok(
    items
      .slice(0, 12)
      .every((item) => item.note === 'already checked' && item.status === 'unresolved'),
  );
  assert.equal(items[12].status, 'unresolved');
  assert.equal(items[13].status, 'pending');
  run('--sync');
  assert.equal(readFileSync(file, 'utf8'), saved);
});

test('targeted portrait runs leave unrelated pending, added and retired IDs alone', () => {
  const original: PortraitQueueItem[] = [
    { id: 'vp-0001', batch: 4, status: 'pending' },
    { id: 'vp-0002', batch: 5, status: 'unresolved', note: 'retry later' },
  ];
  const updated: PortraitQueueItem[] = [
    { ...original[0], status: 'fetched' },
    { id: 'vp-0003', batch: 6, status: 'pending' },
    { id: 'vp-0004', batch: 6, status: 'unresolved' },
  ];
  const merged = mergePortraitQueue(original, updated, new Set(['vp-0001', 'vp-0004']));
  assert.deepEqual(JSON.parse(formatPortraitQueue(merged)), [original[1], updated[2]]);
});

test('portrait sync does not overwrite unreadable queue or provenance JSON', (t) => {
  const { run, file, ledger, roster } = fixture(t);
  writeFileSync(roster, '[{"id":"vp-0001"}]');
  writeFileSync(file, '[');
  assert.throws(() => run('--sync'), /SyntaxError/);
  assert.equal(readFileSync(file, 'utf8'), '[');
  writeFileSync(file, '[]');
  writeFileSync(ledger, '{');
  assert.throws(() => run('--sync'), /SyntaxError/);
  assert.equal(readFileSync(ledger, 'utf8'), '{');
  assert.equal(readFileSync(file, 'utf8'), '[]');
});

test('review excludes old tracking links without changing the evidence ledger', (t) => {
  const { file, ledger, roster, cwd } = fixture(t);
  const records = [
    { id: 'vp-1001', imageUrl: 'https://dx.mountain.com/spx?plh=/people/linh-tran' },
    { id: 'vp-1002', imageUrl: 'https://example.edu/images/linh-tran.jpg' },
  ];
  const entries = Object.fromEntries(
    records.map(({ id, imageUrl }) => [
      id,
      { outcome: 'needs_review', imageUrl, retrievedAt: '2026-01-01' },
    ]),
  );
  const source = JSON.stringify({ version: 1, entries });
  writeFileSync(ledger, source);
  writeFileSync(roster, JSON.stringify(records.map(({ id }) => ({ id }))));
  writeFileSync(file, '[]');
  const reviewed = execFileSync(
    process.execPath,
    [resolve('scripts/fetch-portraits.ts'), '--review'],
    {
      cwd,
      encoding: 'utf8',
    },
  );
  assert.deepEqual(JSON.parse(reviewed), [records[1]]);
  assert.equal(readFileSync(ledger, 'utf8'), source);
});

test('a preview or unsuccessful replacement preserves the published photo evidence', (t) => {
  if (process.platform === 'win32') return t.skip('The offline curl fixture uses a POSIX shell');
  const { file, ledger, roster, cwd } = fixture(t);
  const published = {
    id: 'vp-1001',
    name: 'Linh Tran',
    university: 'Example University',
    profileUrl: 'https://example.edu/linh',
    portrait: 'portraits/linh.webp',
    portraitSource: 'https://example.edu/original.jpg',
  };
  const records = [
    published,
    { ...published, id: 'vp-1002', directFields: ['portraitSource'] },
    {
      id: 'vp-1003',
      name: 'Anh Dao',
      university: published.university,
      profileUrl: 'https://example.edu/anh',
    },
  ];
  const previous = {
    outcome: 'found',
    imageUrl: published.portraitSource,
    note: 'Checked the staff card',
  };
  const entries = { 'vp-1001': previous, 'vp-1002': previous };
  const source = JSON.stringify({ version: 1, entries });
  const queue = '[{"id":"vp-1003","batch":1,"status":"pending"}]';
  writeFileSync(ledger, source);
  writeFileSync(roster, JSON.stringify(records));
  writeFileSync(file, queue);
  writeFileSync(
    join(cwd, 'maintenance/portrait-audit-sample.json'),
    JSON.stringify({
      knownGood: ['vp-1001'],
      missing: ['vp-1003'],
      knownBad: [],
      blocked: [],
      commonNames: [],
    }),
  );
  // A named candidate is returned for the stored portrait. The short second
  // response fails the download size check, before any decoding or detection.
  writeFileSync(
    join(cwd, 'curl'),
    `#!/bin/sh
for arg do url="$arg"; done
case "$url" in
  */linh) echo 'Example University <img src="/linh-tran.jpg">' ;;
  */anh) echo 'Example University <img src="/profile.jpg">' ;;
  *) echo 'short' ;;
esac
`,
    { mode: 0o755 },
  );
  const python = join(cwd, 'python');
  writeFileSync(python, '#!/bin/sh\n[ "$1" = "-c" ]\n', { mode: 0o755 });
  const run = (...args: string[]) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [resolve('scripts/fetch-portraits.ts'), '--no-render', '--no-wayback', ...args],
        { cwd, encoding: 'utf8', env: { ...process.env, PATH: cwd, PORTRAIT_PYTHON: python } },
      ),
    ).results;
  const preview = run('--sample');
  assert.equal(preview[0].imageUrl, 'https://example.edu/linh-tran.jpg');
  assert.equal(preview[1].imageUrl, 'https://example.edu/profile.jpg');
  assert.equal(readFileSync(ledger, 'utf8'), source);
  assert.equal(readFileSync(file, 'utf8'), queue);
  const attempts = run('--ids=vp-1001,vp-1002,vp-1003', '--apply', '--replace');
  assert.equal(attempts[0].result, 'not_found');
  assert.equal(attempts[1].result, 'protected');
  assert.equal(attempts[2].result, 'needs_review');
  const saved = JSON.parse(readFileSync(ledger, 'utf8')).entries;
  assert.deepEqual(saved['vp-1001'], previous);
  assert.deepEqual(saved['vp-1002'], previous);
  assert.equal(saved['vp-1003'].imageUrl, 'https://example.edu/profile.jpg');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), [
    { id: 'vp-1003', batch: 1, status: 'unresolved' },
  ]);
  assert.equal(readFileSync(roster, 'utf8'), JSON.stringify(records));
});
