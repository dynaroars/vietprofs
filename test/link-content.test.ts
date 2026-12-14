import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectHtml } from '../scripts/lib/link-content.ts';

test('name screening accepts accents, reversed order, name initials and inline markup', () => {
  for (const html of [
    '<h1>Đỗ Anh-Thu</h1>',
    '<p>Anh T. Thu <strong>Do</strong></p>',
    '<li>&#x110;&#7895; Anh Thu</li>',
  ]) {
    assert.deepEqual(inspectHtml(html, 'Anh-Thu Do - Test University'), {});
  }
});

test('generic or unrelated pages cannot match by substring or hidden name', () => {
  for (const html of [
    '<html><body>Welcome to the college of engineering</body></html>',
    '<p>Le Tran</p><p>Minh Nguyen</p>',
    '<li>Minh</li><li>Le</li>',
    '<h1>Minh Lee</h1>',
    '<style>Minh Le</style><script>Minh Le</script><p>Directory</p>',
    '<title>Minh Le</title><h1>Page not found</h1>',
  ])
    assert.ok(inspectHtml(html, 'Minh Le').warning);
});

test('unreadable responses are separated from suspected bad links', () => {
  for (const html of [
    '<title>Just a moment...</title>',
    '<body>Request unsuccessful. Incapsula incident ID</body>',
    '<script>Minh Le</script><div id="app"></div>',
    '<head><title>Minh Le</title></head><body><div id="app"></div></body>',
    '<title>Example | Anti-DDoS Flood Protection</title><p>Please wait</p>',
  ]) {
    assert.ok(inspectHtml(html, 'Minh Le').unverifiable);
  }
  assert.deepEqual(inspectHtml('<h1>Department</h1>'), {});
  assert.ok(inspectHtml('<h1>404</h1>').warning);
});

test('maintenance pages and expired domains are separate from missing profiles', () => {
  for (const html of [
    '<title>Service Outage | The University</title><h1>Outage</h1>',
    '<title>CESP Maintenance</title><h1>Site du centre U1018 en maintenance</h1>',
    '<h1><strong>Site temporarily unavailable</strong></h1>',
    '<h1>Website under maintenance</h1>',
  ]) {
    assert.deepEqual(inspectHtml(html), { unverifiable: 'Temporary outage or maintenance' });
    assert.deepEqual(inspectHtml(html, 'An Nguyen'), {
      unverifiable: 'Temporary outage or maintenance',
    });
  }
  for (const html of [
    '<title>Squarespace - Website Expired</title>',
    '<h1>This domain is for sale</h1>',
  ])
    assert.match(inspectHtml(html).warning ?? '', /expired or parked/);
  for (const html of [
    '<title>Service outage prediction</title><p>An Nguyen</p>',
    '<h1>Infrastructure maintenance</h1><p>An Nguyen</p>',
    '<p>An Nguyen</p><footer>Service outage | This domain is for sale</footer>',
    '<template><h1>Service outage</h1></template><p>An Nguyen</p>',
  ])
    assert.deepEqual(inspectHtml(html, 'An Nguyen'), {});
});

test('profile-only mode separates failures and warnings, preserving unknowns in JSON', async (t) => {
  const { mkdtemp, mkdir, readFile, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const dir = await mkdtemp(join(tmpdir(), 'links-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const script = new URL('../scripts/check-links.ts', import.meta.url);
  await mkdir(join(dir, 'public'));
  const rows = ['good', 'wrong', 'gone', 'challenge', 'error', 'pdf', 'directory', 'headGone'].map(
    (key) => ({
      id: key,
      name: 'Minh Le',
      profileUrl: `https://example.org/profile/${key}`,
      websiteUrl:
        key === 'headGone' ? 'https://example.org/retry' : 'https://example.org/portfolio',
    }),
  );
  await writeFile(join(dir, 'public/data.json'), JSON.stringify(rows));
  const runner = `
    globalThis.fetch = async (url, options) => {
      if (url.endsWith('/portfolio')) return new Response(null, { status: options.method === 'HEAD' ? 200 : 410 });
      if (url.endsWith('/retry')) return new Response(null, { status: options.method === 'HEAD' ? 410 : 200 });
      if (options.method !== 'GET') throw new Error('GET expected');
      const key = url.split('/').pop();
      const res = new Response(key === 'wrong' ? '<p>Engineering</p>' : key === 'challenge' ? '<title>Just a moment</title>' : '<p>Minh Le</p>', {
        status: key === 'gone' ? 404 : 200,
        headers: { 'content-type': key === 'pdf' ? 'application/pdf' : 'text/html' },
      });
      if (key === 'error') res.text = async () => { throw new Error('body failed') };
      if (['gone', 'directory'].includes(key)) Object.defineProperty(res, 'url', {value:'https://example.org/people?session=private'});
      return res;
    };
    process.argv = ['node','check-links','--verify-profiles','--no-wayback','--report','findings.json'];
    await import(${JSON.stringify(script.href)});
  `;
  const run = spawnSync(process.execPath, ['--input-type=module'], {
    input: runner,
    cwd: dir,
    encoding: 'utf8',
  });
  assert.equal(run.status, 1, run.stderr);
  assert.equal(run.stderr, '');
  const json = await readFile(join(dir, 'findings.json'), 'utf8');
  const report = JSON.parse(json);
  const ids = (records: { id: string }[]) => records.map((r) => r.id);
  assert.equal(report.checked, 16);
  assert.deepEqual(ids(report.broken), ['gone']);
  assert.deepEqual(ids(report.warnings), ['wrong', 'directory']);
  assert.deepEqual(ids(report.unverifiable), ['challenge', 'error', 'pdf']);
  assert.doesNotMatch(json, /private/);
  assert.match(run.stdout, /Reachable without warnings:\s+10/);
});
