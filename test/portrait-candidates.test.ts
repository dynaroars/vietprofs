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

test('image evidence survives unquoted sources and reordered preview attributes', () => {
  const [image] = candidates('<img alt="Linh Tr&#7847;n" src=/p.jpg>');
  assert.equal(image.altHasNameEvidence, true);
  const [preview] = candidates('<meta content=/linh-tran.jpg property=og:image>');
  assert.ok(preview.identitySignals.includes('social_preview'));
  assert.deepEqual(candidates('<!-- <img src=/linh-tran.jpg> -->'), []);
});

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

test('a shared site path does not turn a lab gallery into portraits of its owner', () => {
  const gallery = [
    '<img src="/linh_tran/files/2024/guest.jpg" alt="Chris Lewis">',
    '<img src="/linh_tran/files/2025/guest-headshot.jpg" alt="Rachel Park">',
    '<img src="/linh_tran/files/2026/other-headshot.jpg" alt="Quinn Lane">',
    '<img src="https://cdn.example.org/linhtran.net/posts/drawing.png">',
  ].join('');
  const direct = '<img src="/linh_tran/files/staff.jpg" alt="Linh Tran">';
  assert.deepEqual(candidates(gallery), []);
  assert.deepEqual(candidates(gallery + direct), candidates(direct));
  assert.equal(candidates(gallery + direct)[0].urlHasNameEvidence, false);
});

test('named photo endpoints and renditions still identify the scholar', () => {
  for (const src of [
    '/linh-tran/thumbnail',
    '/linh.tran/photo',
    '/researchers/linh-tran/avatar.jpg',
    '/staff/linh_tran.jpg/_jcr_content/renditions/small.jpg',
    '/files/Tran-Linh.png/32790',
  ]) {
    const [candidate] = candidates(`<img src="${src}">`);
    assert.equal(candidate.urlHasNameEvidence, true, src);
    assert.equal(confidence(candidate), 'HIGH', src);
  }
});

test('responsive sources keep embedded commas, drop data and reject template paths', () => {
  const [cropped, large] = candidates(
    '<source srcset="data:image/gif;base64,AA== 1x, /linh-tran.jpg?crop=1,2,5,6&#038;w=200 2x,/linh-tran-large.jpg 3x">',
  );
  assert.equal(cropped.imageUrl, 'https://example.edu/linh-tran.jpg?crop=1,2,5,6&w=200');
  assert.equal(large.imageUrl, 'https://example.edu/linh-tran-large.jpg');
  for (const url of ['{{ photo }}', '%7B%7BimageUrl%7D%7D', '%3Csvg%20height=64']) {
    assert.deepEqual(candidates(`<img alt="Linh Tran" src="${url}">`), []);
  }
});

test('responsive staff cards retain the image label even when there is no src', () => {
  for (const attr of ['srcset', 'data-srcset']) {
    const [candidate] = candidates(
      `<img width="160" height="180" alt="Photo of Linh Tran" ${attr}="/user/8842.jpg 1x">`,
    );
    assert.ok(candidate.altHasNameEvidence);
    assert.equal(confidence(candidate), 'HIGH');
  }
});

test('a plausible portrait in a personal folder stays available only for review', () => {
  const lead = '<img width="268" height="360" src="/linh.tran/images/lt.jpg">';
  const [candidate] = candidates(lead);
  assert.equal(confidence(candidate), 'MEDIUM');
  assert.ok(candidate.identitySignals.includes('profile_markup'));
  assert.deepEqual(candidates(lead + lead.replace('lt.jpg', 'another.jpg')), []);
  assert.deepEqual(candidates(lead.replace('268', '950')), []);
});

test('explicit label conflicts survive generic copies of the same URL', () => {
  const generic = '<img src="/linh-tran.jpg">';
  const conflict = '<img src="/linh-tran.jpg" alt="Picture of Drew Wilson">';
  for (const tags of [conflict, conflict + generic, generic + conflict]) {
    const [lead] = candidates(tags);
    assert.equal(confidence(lead), 'MEDIUM');
    assert.ok(lead.identitySignals.includes('conflicting_label'));
  }
  for (const label of [
    'Photo of Professor Tran',
    'Headshot of Dr. Linh Tran',
    'Photo of a person seated',
  ]) {
    const [lead] = candidates(conflict.replace('Picture of Drew Wilson', label));
    assert.equal(confidence(lead), 'HIGH');
  }
});

test('profile controls and stock images stay out of discovery, review and storage', () => {
  for (const file of [
    'Profile/Modules/PropertyList/images/minusSign.gif',
    'plusSIGN.gif',
    'missing.jpg',
    'default-doctor.png',
    'DirectoryGenericPhoto.png',
    'member-no-picture.jpg',
    'provider-avatar-male-rectangle.png',
    'Profile-nopic-157x180.jpg',
    'Profile-nopic-e1751028192403-157x180.jpg',
    'flag-red.png',
    'elsevier.svg',
    'default.svg',
    'photo_default.svg',
    'fallback-profile-picture.svg',
  ]) {
    const url = `https://example.edu/${file}?person=linh-tran`;
    assert.ok(nonPortraitUrl(url), file);
    assert.ok(nonPortraitUrl(`https://example.edu/image?url=${encodeURIComponent(url)}`), file);
    assert.deepEqual(candidates(`<img alt="Linh Tran" src="${url}">`), [], file);
  }
  for (const file of [
    'avatar.jpg',
    'linh-tran.gif',
    'headshot.svg',
    'missing-tran.jpg',
    'people/photo.png',
  ]) {
    const url = `https://example.edu/sites/default/files/${file}`;
    assert.equal(nonPortraitUrl(url), false, file);
    assert.equal(candidates(`<img alt="Linh Tran" src="${url}">`)[0].imageUrl, url);
  }
});

test('default avatars, covers and group descriptions do not identify a portrait', () => {
  for (const tag of [
    '<img alt="Linh Tran" src="/img/default.png">',
    '<img alt="Linh Tran" src="/files/cropped-Cover-3.png">',
    '<img alt="Linh Tran meets with students" src="/visit.jpg">',
    '<img alt="Group photo with Linh Tran" src="/students.jpg">',
    '<img alt="Exterior profile of the library" src="/campus.jpg">',
  ])
    assert.deepEqual(candidates(tag), [], tag);
});

test('responsive sizes cannot bypass a group label or hide a single review lead', () => {
  const image = '<img src="/photo-160.jpg" srcset="/photo-320.jpg 2x">';
  const [lead] = candidates(image);
  assert.equal(lead.imageUrl, 'https://example.edu/photo-160.jpg');
  assert.equal(confidence(lead), 'MEDIUM');
  const responsive =
    '<img alt="Group photo of Linh Tran" src="/linh-tran.jpg" srcset="/linh-tran-2.jpg 2x">';
  assert.deepEqual(candidates(responsive), []);
  const conflict = candidates(
    responsive.replace('Group photo of Linh Tran', 'Portrait of Jo Daniels'),
  );
  assert.equal(conflict.length, 2);
  assert.ok(conflict.every((item) => confidence(item) === 'MEDIUM'));
});
