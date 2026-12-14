import assert from 'node:assert/strict';
import test from 'node:test';
import {
  confidence,
  imageCandidates,
  nonPortraitUrl,
  rankedCandidates,
} from '../scripts/lib/portrait-candidates.ts';

const person = {
  id: 'vp-0001',
  name: 'Linh Tran',
  university: 'Example University',
  profileUrl: 'https://example.edu/people/linh-tran',
};
const page = { url: person.profileUrl, stored: true, sourceType: 'official_faculty' } as const;
const candidates = (html: string) => imageCandidates(`Example University ${html}`, page, person);

test('tracking pixels and share widgets never become portrait candidates', () => {
  for (const u of [
    'https://dx.mountain.com/spx',
    'https://px.mountain.com/st',
    'https://e.dtscout.com/e/',
    'https://bat.bing.net/action/0',
    'https://tvspix.com/t.png',
    'https://nocookie.avads.net/v1/tracking',
    'https://social-plugins.line.me/widget/share',
    'https://ads-engagement.presage.io/script',
    'https://ad.ipredictive.com/d/track/event',
    'https://prism.app-us1.com/',
    'https://d.adroll.com/cm/b/out',
    'https://t.co/1/i/adsct',
    'https://example.edu/fr/envoyer-cette-page-a-un-ami',
    'https://www.facebook.com/tr/',
    'https://www.google-analytics.com/collect',
    'https://ad.example.org/pixel.gif',
  ]) {
    const raw = `${u}?url=${encodeURIComponent(page.url)}`;
    assert.ok(nonPortraitUrl(raw));
    assert.deepEqual(candidates(`<img alt="Linh Tran" src="${raw}">`), []);
  }
  for (const tag of [
    '<img src="https://unknown.example/track?ref=https://example.edu/linh-tran">',
    '<img src="/blank.png#linh-tran">',
    '<img src="/other.png#linh-tran">',
    '<img src="https://linh-tran.example.edu/other.png">',
    '<iframe src="/people/linh-tran"></iframe>',
    '<script src="/collect/linh-tran"></script>',
    '<img alt="Linh Tran" height=1 src="linh-tran.png" data-src="/ph/linh-tran.png">',
    '<img width="0" srcset="linh-tran.png 1x" src="/linh-tran.png">',
    '<img alt="Linh Tran" src="">',
  ])
    assert.deepEqual(candidates(tag), [], tag);
});

test('image handlers, lazy images and image optimizers retain direct evidence', () => {
  for (const html of [
    '<img src="/PhotoHandler.ashx?NodeID=7" alt="Linh Tran">',
    '<img src="/photo.php?id=44" alt="Linh Tran">',
    '<img data-lazy-src="/faculty/LinhTran.jpg">',
    '<img src="/_next/image?url=https%3A%2F%2Fcdn.example.edu%2Fstaff%2Flinh-tran.webp&amp;w=600">',
    '<source srcset="/photos/linh%20tran.jpg 2x">',
    '<script type="application/ld+json">{"image":"/people/linh-tran.jpg"}</script>',
    '<img src="/linh-tran.jpg" onerror="this.src=&quot;/no-portrait.jpg&quot;">',
  ]) {
    const found = candidates(html);
    assert.equal(found.length, 1, html);
    assert.equal(confidence(found[0]), 'HIGH', html);
  }
  const [generic] = candidates('<img src="/profile.jpg?return=/people/linh-tran">');
  assert.equal(confidence(generic), 'MEDIUM');
  assert.ok(!generic.identitySignals.includes('name'));
});

test('a repeated URL retains its strongest evidence without combining fields', () => {
  const [direct] = candidates('<img src="/profile.jpg" alt="Linh Tran">');
  const [generic] = candidates('<img src="/profile.jpg">');
  assert.equal(direct.altHasNameEvidence, true);
  assert.equal(confidence(direct), 'HIGH');
  assert.equal(confidence(generic), 'MEDIUM');
  for (const refs of [
    [direct, generic],
    [generic, direct],
  ])
    assert.deepEqual(rankedCandidates(refs), [direct]);
  const [archived] = imageCandidates(
    '<img alt="Linh Tran" src="/linh_tran.jpg"> Example University',
    { ...page, archivedAt: '2025-01-01' },
    person,
  );
  assert.equal(confidence(archived), 'MEDIUM');
});

test('ambiguous staff galleries cannot select the first unnamed headshot', () => {
  const gallery =
    '<img class="i-member-pic" src="/a.jpg" alt="Someone Else"><img class="i-member-pic" src="/b.jpg" alt="Another Person">';
  assert.deepEqual(candidates(gallery), []);
  const direct = '<img alt="Linh Tran" src="/c.jpg">';
  assert.deepEqual(candidates(gallery + direct), candidates(direct));
  const solo = candidates('<img id="profile-picture" src="/me.jpg">');
  assert.equal(solo.length, 1);
  assert.equal(confidence(solo[0]), 'MEDIUM');
  const suffix = imageCandidates('<img src="/example-university.jpg">', page, {
    ...person,
    name: 'Linh Tran - Example University',
  });
  assert.deepEqual(suffix, []);
});

test('social previews need review unless the photo also appears with the person', () => {
  const preview = '<meta property="og:image" content="/linh-tran.jpg">';
  const [lead] = candidates(preview);
  assert.equal(confidence(lead), 'MEDIUM');
  assert.ok(lead.identitySignals.includes('social_preview'));
  const photo = '<img src="/linh-tran.jpg" alt="Linh Tran">';
  assert.deepEqual(candidates(preview + photo), candidates(photo));
});

test('appointment evidence can span the page and one image, but never two images beyond the page excerpt', () => {
  const marks = imageCandidates(
    'Example Informatics ' +
      ' '.repeat(200_000) +
      '<img src="/university/linh-tran.jpg" class="systems">' +
      '<img src="/faculty/linh-tran.jpg">',
    page,
    { ...person, department: 'Informatics Systems' },
  );
  assert.equal(marks.length, 2);
  assert.deepEqual(marks[0].identitySignals, [
    'name',
    'institution',
    'department',
    'stored_roster_url',
  ]);
  assert.deepEqual(marks[1].identitySignals, ['name', 'stored_roster_url']);
  assert.deepEqual(marks.map(confidence), ['HIGH', 'MEDIUM']);
});
