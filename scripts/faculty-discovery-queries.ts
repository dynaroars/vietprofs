#!/usr/bin/env node

import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    university: { type: 'string', default: '' },
    field: { type: 'string', default: '' },
    domain: { type: 'string', default: '' },
    'given-names': { type: 'boolean', default: false },
  },
});

const university = values.university.trim();
const field = values.field.trim();
const domain = values.domain.trim();
const includeGivenNames = values['given-names'];

if (!university || !field) {
  console.error(
    'Usage: ./scripts/faculty-discovery-queries.ts --university "..." --field "..." [--domain example.edu] [--given-names]',
  );
  process.exit(1);
}

const site = domain ? `site:${domain}` : '';
// Surnames only by default. Huynh, Duong, Truong, Dang, Ngo, Mai, and Dao were added after a
// roster token-frequency scan showed they are common Vietnamese surnames missing from the
// original ten-name list, not just given-name components. Trinh, Quach, Nghiem, Trieu, and
// Ton-That were added after the 2026-11 audit of discover Issues #503-#512, where every
// candidate found under them (13 in all) was verified and added; as Vietnamese romanizations
// they rarely collide with Chinese spellings of the same names (Guo/Kwok, Zhao/Chiu).
// Hoang, Dinh, Doan, Phung, Vuong, Luong, and Kieu were added after a 2026-11 token-frequency
// scan across the 2,530-entry roster showed they are frequent family-name tokens (51, 32, 27,
// 17, 15, 11, and 5 entries respectively) with low non-Vietnamese collision rates.
const surnames = [
  'Nguyen',
  'Tran',
  'Le',
  'Pham',
  'Vo',
  'Vu',
  'Bui',
  'Do',
  'Phan',
  'Lai',
  'Huynh',
  'Duong',
  'Truong',
  'Dang',
  'Ngo',
  'Mai',
  'Dao',
  'Trinh',
  'Quach',
  'Nghiem',
  'Trieu',
  'Ton-That',
  'Hoang',
  'Dinh',
  'Doan',
  'Phung',
  'Vuong',
  'Luong',
  'Kieu',
];
// Common Vietnamese given/middle-name tokens. These produce more false positives than a surname
// search (they match any person with that token anywhere in their name, not just as a family
// name), so they are opt-in via --given-names and always carry the exclusion terms below.
// "Liem" is intentionally excluded: it is also a common Chinese-Indonesian surname (e.g. Liem
// Sioe Liong), and an unrestricted search for it returned a plausible-looking but non-Vietnamese
// false positive before this list was even institution-restricted.
const givenNames = [
  'Thanh',
  'Quang',
  'Minh',
  'Hoang',
  'Anh',
  'Tuan',
  'Van',
  'Hung',
  'Quan',
  'Quoc',
  'Ngoc',
  'Viet',
  'Phuong',
  'Huy',
  'Kim',
  'Nam',
  'Long',
  'Linh',
  'Toan',
  'Hieu',
  'Chinh',
  'Thai',
  'Hai',
  'Dinh',
  'Quynh',
  'Thuy',
  'Duc',
  'Trung',
  'Thu',
  'Trang',
  'Duy',
  'Thao',
  'Xuan',
  'Khanh',
  'Hien',
  'Vinh',
  'Cuong',
  'Khoa',
  'Tien',
  'Tung',
  'Giang',
  'Huong',
  'Phong',
  'Binh',
  'Tri',
  'Thinh',
  'Chau',
  'Dung',
];
const names = includeGivenNames ? [...surnames, ...givenNames] : surnames;
const givenNameExclusions = includeGivenNames ? ' -Vietnam -student -postdoctoral' : '';
const queries = [
  `${site} "${university}" "${field}" faculty`,
  `${site} "${university}" "${field}" professor`,
  `${site} "${university}" people "${field}"`,
  `${site} "${university}" directory "${field}"`,
  `${site} "${university}" news "${field}" professor`,
  `${site} "${university}" research center "${field}" faculty`,
  ...names.map((name) => `${site} "${university}" "${name}" "${field}"${givenNameExclusions}`),
  ...names.map((name) => `"${university}" "${name}" "${field}" professor${givenNameExclusions}`),
  `site:sites.google.com "${field}" "${university}" professor`,
  `"${university}" professor moved from`,
];

console.log(`# Faculty discovery queries: ${university} / ${field}`);
for (const query of queries) console.log(query.replace(/\s+/g, ' ').trim());
