import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { inspectHtml, redirectWarning } from '../scripts/lib/link-content.ts';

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

test('a Profiles RNS heading above an empty profile panel needs review', () => {
  const row = (body: string) =>
    '<div id="profilesMainRow"><div itemtype="http://schema.org/Person">' +
    '<h2>Minh Le</h2><div class="panelMain">' +
    body +
    '</div></div></div><footer>Profiles is managed by the university</footer>';
  for (const body of [' ', '\n<!-- placeholder -->', '<script>bootstrap()</script>']) {
    assert.match(inspectHtml(row(body), 'Minh Le').warning ?? '', /Empty Profiles RNS panel/);
  }
  assert.deepEqual(inspectHtml(row('<p>Professor of Medicine</p>'), 'Minh Le'), {});
  assert.deepEqual(inspectHtml('<h2>Minh Le</h2><div class="panelMain"></div>', 'Minh Le'), {});
  assert.deepEqual(inspectHtml(row('')), {});
});

test('unreadable responses are separated from suspected bad links', () => {
  for (const html of [
    '<title>Just a moment...</title>',
    '<title>CrowdSec Challenge</title><h1>Security Check</h1>',
    "<h1>Making sure you're not a bot!</h1><p>Loading...</p>",
    '<title>Making sure you&#39;re not a bot!</title>',
    '<h2>\nThe request / response that are contrary to the Web firewall security policies have been blocked.\n</h2>',
    '<title>Radware Captcha Page</title><h1>We apologize for the inconvenience</h1>',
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

test('recognizes login redirects without exposing user data or flagging campus sign-in links', () => {
  const from = 'https://sites.google.com/view/minhle';
  for (const host of ['accounts.google.com', 'login.microsoftonline.com', 'login.live.com']) {
    const to = `https://${host}/v3/signin?user=private&continue=${from}`;
    const message = redirectWarning(from, to, 'profileUrl') ?? '';
    assert.match(message, /sign-in page/);
    assert.ok(message.includes(host));
    assert.doesNotMatch(message, /private|continue|signin/);
  }
  assert.equal(
    redirectWarning(from, 'https://accounts.google.com.example/staff/le', 'profileUrl'),
    undefined,
  );
  assert.deepEqual(
    inspectHtml('<a href="https://accounts.google.com">Sign in</a><h1>Minh Le</h1>', 'Minh Le'),
    {},
  );
});

test('distinguishes a missing staff profile from a JavaScript portal with a browser fallback', () => {
  const fallback =
    '<div style="display:none"><h1>Browser Not Supported</h1><p>Your browser (Internet Explorer or other legacy browser) is not supported by this application.</p></div>';
  const portal = `<title>Discovery</title><div id="root"></div>${fallback}`;
  assert.deepEqual(inspectHtml(portal, 'Minh Le'), {
    unverifiable: 'Empty HTML or JavaScript shell',
  });
  assert.deepEqual(inspectHtml(`${portal}<p>Minh Le</p>`, 'Minh Le'), {});
  const missing = '<p>The staff profile you are trying to view does not exist.</p>';
  assert.match(inspectHtml(`<p>Minh Le</p>${missing}`, 'Minh Le').warning ?? '', /soft 404/);
  assert.deepEqual(inspectHtml(`<template>${missing}</template><p>Minh Le</p>`, 'Minh Le'), {});
  assert.deepEqual(inspectHtml('<h1>Minh Le</h1><p>CrowdSec Challenge</p>', 'Minh Le'), {});
});

type LinkRow = { id: string; name: string; profileUrl: string; websiteUrl?: string };
const ids = (records: { id: string }[]) => records.map((r) => r.id);

async function runChecker(
  t: TestContext,
  rows: LinkRow[],
  fixture: string,
  after = '',
  expected = 1,
) {
  const { mkdtemp, mkdir, readFile, rm, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const dir = await mkdtemp(join(tmpdir(), 'links-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const script = new URL('../scripts/check-links.ts', import.meta.url);
  await mkdir(join(dir, 'public'));
  await writeFile(join(dir, 'public/data.json'), JSON.stringify(rows));
  const runner = `
    ${fixture}
    process.argv = ['node','check-links','--verify-profiles','--no-wayback','--report','findings.json'];
    await import(${JSON.stringify(script.href)});
    ${after}
  `;
  const run = spawnSync(process.execPath, ['--input-type=module'], {
    input: runner,
    cwd: dir,
    encoding: 'utf8',
  });
  assert.equal(run.status, expected, run.stderr);
  assert.equal(run.stderr, '');
  const report = JSON.parse(await readFile(join(dir, 'findings.json'), 'utf8'));
  return { report, stdout: run.stdout };
}

test('profile-only mode separates failures and warnings, preserving unknowns in JSON', async (t) => {
  const rows = [
    'good',
    'wrong',
    'gone',
    'challenge',
    'error',
    'pdf',
    'directory',
    'headGone',
    'search',
  ].map((key) => ({
    id: key,
    name: 'Minh Le',
    profileUrl: `https://example.org/profile/${key}`,
    websiteUrl: key === 'headGone' ? 'https://example.org/retry' : 'https://example.org/portfolio',
  }));
  const { report, stdout } = await runChecker(
    t,
    rows,
    `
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
      if (key === 'search') Object.defineProperty(res, 'url', {value:'https://example.org/search?q=private'});
      return res;
    };

  `,
  );
  assert.equal(report.checked, 18);
  assert.deepEqual(ids(report.broken), ['gone']);
  assert.deepEqual(ids(report.warnings), ['wrong', 'directory', 'search']);
  assert.deepEqual(ids(report.unverifiable), ['challenge', 'error', 'pdf']);
  assert.doesNotMatch(JSON.stringify(report), /private/);
  assert.match(stdout, /Reachable without warnings:\s+11/);
});

test('a redirect can lose a profile even when search results include the name', () => {
  assert.deepEqual(inspectHtml('<h1>Search results</h1><li>Hoa Nguyen (8)</li>', 'Hoa Nguyen'), {});
  const src = 'https://example.org/author/hoa-nguyen';
  for (const path of [
    '/search',
    '/search?q=mai+le',
    '/search?query=N17-1987',
    '/directory?up=true',
    '/directory?up=%2Fdirectory%2F',
    '/fsb/directory/?up=%2Fdirectory%2F..',
    '/directory?up=%2Fdirectory%2Fuser%2Fextra',
    '/staff?query=keyword',
    '/school/search-results/',
    '/en/staff',
    '/department/people/',
    '/Directory.aspx',
    '/',
    '/faculty',
    '/researchers?utm_source=site',
    '/directory?session=abcd',
    '/search?lang=en&sort=name',
  ]) {
    assert.match(
      redirectWarning(src, `https://www.example.org${path}`, 'profileUrl') ?? '',
      /Check manually/,
    );
  }
  const lost = redirectWarning(
    'https://example.org/staff?id=123',
    'https://example.org/staff/?lang=en',
    'profileUrl',
  );
  assert.ok(lost);
  assert.ok(redirectWarning(`${src}/staff?query=N17-1987`, `${src}/staff`, 'profileUrl'));
  assert.ok(
    redirectWarning(
      'https://example.org/directory/?up=/directory/me',
      'https://example.org/directory/',
      'profileUrl',
    ),
  );
  assert.doesNotMatch(lost, /123|lang/);
});

test('URL normalization and retained person parameters are not lost-profile warnings', () => {
  const host = 'https://example.org';
  for (const [a, b] of [
    ['/staff', '/staff/'],
    ['/a/profile', '/people?id=2'],
    ['/people?id=1', '/people/?id=1'],
    ['/staff#le', '/staff'],
    ['/author/mai-le', '/people/mai-le/'],
    ['/Search?q=le', '/search/?q=le'],
    ['/faculty/mai-le', '/directory?person=mai+le'],
    ['/profile', '/?person=123'],
    ['/people/', '/people/?hl=en'],
    ['/staff/name', '/people?profile_id=123'],
    ['/staff/name', '/people?resId=A10'],
    ['/staff/name', '/fsb/directory/?up=%2Fdirectory%2Fnguyen49'],
    ['/staff/name', '/en/staff?query=N17-1987'],
  ]) {
    assert.equal(redirectWarning(`${host}${a}`, `${host}${b}`, 'profileUrl'), undefined);
  }
  assert.equal(redirectWarning('bad', 'https://example.org/', 'profileUrl'), undefined);
  assert.equal(
    redirectWarning('https://example.org/lab', 'https://example.org/staff', 'websiteUrl'),
    undefined,
  );
  assert.ok(
    redirectWarning('https://example.org/~faculty-member', 'https://example.org/', 'websiteUrl'),
  );
});

test('recheck only broken profiles, retain the second result and count distinct failing pages', async (t) => {
  const urls = {
    recovered: 'a.test/recovered',
    removed: 'a.test/staff?id=1',
    missing: 'a.test/staff?id=2',
    dns: 'a.test/dns',
    transient: 'a.test/transient',
    blocked: 'a.test/blocked',
    timeout: 'a.test/timeout',
    challenge: 'a.test/challenge',
    changed: 'a.test/changed',
    one: 'b.test/directory#one',
    two: 'b.test/directory#two',
  };
  const rows = Object.entries(urls).map(([id, url]) => ({
    id,
    name: 'Minh Le',
    profileUrl: `https://${url}`,
  }));
  const { report, stdout } = await runChecker(
    t,
    rows,
    `
    const attempts = new Map();
    globalThis.fetch = async (url, options) => {
      const id = ${JSON.stringify(rows)}.find(p => p.profileUrl === url).id;
      if (!options.headers['User-Agent'].startsWith('VietProfs/')) throw new Error('missing project identity');
      const n = (attempts.get(id) ?? 0) + 1;
      attempts.set(id, n);
      if (options.method !== 'GET') throw new Error('GET expected');
      if (id === 'dns' || (id === 'recovered' && n === 1))
        throw new Error('lookup failed', {cause: {code: 'ENOTFOUND'}});
      if (id === 'timeout') throw new DOMException('aborted', 'TimeoutError');
      if (id === 'challenge') return new Response('<title>Radware Captcha Page</title>', {headers:{'Content-Type':'text/html'}});
      if (id === 'blocked' || (id === 'transient' && n > 1)) return new Response(null, {status:429});
      if (id === 'removed') return new Response(null, {status:410});
      if (id !== 'recovered' && (id !== 'changed' || n === 1)) return new Response(null, {status:404});
      return new Response(id === 'changed' ? '<p>Other Person</p>' : '<p>Minh Le</p>', {headers:{'Content-Type':'text/html'}});
    };

  `,
    'console.log(JSON.stringify(Object.fromEntries(attempts)));',
  );
  assert.equal(report.checked, rows.length);
  assert.deepEqual(ids(report.broken), ['removed', 'missing', 'dns', 'one', 'two']);
  assert.deepEqual(ids(report.unverifiable), ['transient', 'blocked', 'timeout', 'challenge']);
  assert.deepEqual(ids(report.warnings), ['changed']);
  assert.deepEqual(report.brokenProfileHosts, [{ host: 'a.test', broken: 3, checked: 9 }]);
  assert.equal(report.profileRetries.length, 8);
  assert.deepEqual(report.profileRetries[0], { id: 'recovered', initial: 'ENOTFOUND', final: 200 });
  assert.match(stdout, /a\.test — 3 of 9 distinct pages/);
  const attempts = JSON.parse(stdout.trim().split('\n').at(-1) ?? '');
  for (const { id } of rows)
    assert.equal(attempts[id], ['timeout', 'blocked', 'challenge'].includes(id) ? 1 : 2, id);
});

test('a transient failure can clear without leaving a stale error or a failing exit code', async (t) => {
  const rows = [{ id: 'recovered', name: 'Minh Le', profileUrl: 'https://example.org/le' }];
  const { report, stdout } = await runChecker(
    t,
    rows,
    `
    let n = 0;
    globalThis.fetch = async () => ++n === 1 ? new Response(null,{status:404}) :
      new Response('<h1>Minh Le</h1>',{headers:{'Content-Type':'text/html'}});
  `,
    '',
    0,
  );
  assert.deepEqual(report.profileRetries, [{ id: 'recovered', initial: 404, final: 200 }]);
  assert.deepEqual(report.brokenProfileHosts, []);
  assert.deepEqual(report.broken, []);
  assert.deepEqual(report.unverifiable, []);
  assert.match(stdout, /Reachable without warnings:\s+1/);
});
