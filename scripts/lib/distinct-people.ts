// Pairs of roster entries confirmed to be distinct people despite sharing a name/institution/PhD.
// Shared between scripts/validate-data.ts and scripts/find-roster-matches.ts.
export const DISTINCT_PEOPLE = new Set<string>([
  'vp-0606 vp-2074', // Mai Xuan Nhat Chi Nguyen (Manchester Metropolitan, TESOL, Hue graduate) and Mai Nguyen (Griffith, marketing, consumer behaviour), both Griffith PhDs
  'vp-0677 vp-5124', // Linh Nguyen (Melbourne, banking and finance, 2014) and Thuy-Linh Nguyen (ACU, computer science), separate Monash PhDs
  'vp-0681 vp-5126', // Hung Nam Ho-Nguyen (optimization) and Nam Ho (accounting), separate dissertations and advisors on the same page of Carnegie Mellon's 2019 hooding program
  'vp-5580 vp-5581', // Jenny Nguyen (Plastic Surgery; MD Texas Tech) and Jenny Nguyen (Hospital Medicine; BS LSU 2015, MD LSUHSC 2019), Baylor College of Medicine: separate BCM people-search pages 27547 and 27695 (#1465)
  'vp-2203 vp-5128', // Khoa B. Nguyen (Dermatology) and Dieu-Thu Khoa Nguyen (HS Associate Clinical Professor of Medicine, Olive View), UCLA: separate profiles.ucla.edu pages, different departments
  'vp-4696 vp-5151', // David Truong Bui (Anesthesiology, surname Bui) and David Truong (DPM, Orthopaedic Surgery), UT Southwestern: different surnames and departments
  'vp-1892 vp-5061', // Yen Tran (Associate Professor, innovation; ORCID 0009-0007-6169-9918) and Yen Tran (Assistant Professor, finance, joined 2025; ORCID 0000-0001-5336-3284), Heriot-Watt EBS: separate portal profiles
  'vp-2345 vp-4695', // Thu Tran (Family and Community Medicine) and Amanda Hien Thu Tran (Pediatric Anesthesiology), UT Southwestern: separate UTSW profiles
  'vp-2370 vp-4796', // Vinh Nguyen (Associate Professor) and Brian Vinh Nguyen (2026 residency graduate, Assistant Professor), Minnesota Anesthesiology: separate UMN bios
  'vp-0313 vp-4886', // Mai Thi Nguyen (Urban Studies and Planning) and Mai H. Nguyen (San Diego Supercomputer Center), UC San Diego: different fields and middle initials
  'vp-2305 vp-4614', // Julie L. Le (Psychiatry and Family Medicine) and Julie Le (Breast Surgery), UC San Diego: separate UCSD profiles in different departments
  'vp-0880 vp-4577', // Matthew Thai-Khang Nguyen (Emergency Medicine) and Matthew D. Nguyen (Ophthalmology), Weill Cornell: separate WCM profiles with different middle names
  'vp-4378 vp-4567', // Phuc D. Nguyen and Phuc X. Nguyen, UTHealth Houston Family and Community Medicine: two separate McGovern faculty pages (phuc-d-nguyen-md, phuc-x-nguyen-md)
  'vp-4432 vp-4567', // Phuc P. Nguyen (Cardiovascular Medicine) and Phuc X. Nguyen (Family and Community Medicine), UTHealth Houston: separate McGovern faculty pages
  'vp-3452 vp-4508', // Thanh D. Nguyen (Radiology, Associate Professor) and Alana Thanh Huyen Nguyen (Hematology and Medical Oncology, Assistant Professor), Weill Cornell: separate WCM Scholars profiles
  'vp-0437 vp-4483', // Khoa Tran (Biology, Tufts School of Arts and Sciences) and Khoa Tran (Pediatric Gastroenterology, Tufts School of Medicine, MD): separate Tufts profiles in different schools
  'vp-4378 vp-4432', // Phuc D. Nguyen (Family and Community Medicine) and Phuc P. Nguyen (Cardiovascular Medicine), UTHealth Houston: separate McGovern faculty pages with different middle initials
  'vp-0186 vp-4169', // Thuy Linh Nguyen Tu (Social and Cultural Analysis, NYU FAS) and Thuy Nguyen (Cardiothoracic Surgery, NYU Langone MD): separate NYU profiles
  'vp-0972 vp-0973', // Katherine Nguyen (Rheumatology) and Katherine Nguyen Williams (Psychiatry), UC San Diego: separate UCSD profiles
  'vp-0673 vp-2019', // Lan K. Nguyen (SAiGENCI, cancer systems biology) and Lan Phuong Nguyen (Accounting and Finance), Adelaide: separate researcher profiles lan.nguyen and lanphuong.nguyen
  'vp-0673 vp-1700', // Lan K. Nguyen (Biochemistry) and Lan Nguyen (Accounting), Monash: separate Monash research profiles (#223)
  'vp-1744 vp-1996', // Thanh Le (Business, Associate Professor) and Thanh Le Hoang (Computing, Lecturer in AI), Wollongong: separate UOW Scholars profiles
  'vp-2322 vp-2323', // David Quang-Nam Pham (Anesthesiology) and Nam Pham (Endocrinology, MD PhD), UT Southwestern: separate UTSW profiles 182203 and 94529
  'vp-0129 vp-2340', // Tran N. H. Nguyen (Biomedical Engineering, PhD) and Tran T. Nguyen (Hospital Medicine, MD), UT Southwestern: separate UTSW profiles
  'vp-2416 vp-2417', // Hong Loan Nguyen (General Internal Medicine) and Loan T. Nguyen (Pediatrics Hospital Medicine), Baylor College of Medicine: separate BCM profiles 27617 and 27539
  'vp-0020 vp-0414', // Truong X. Tran (Computer Science, Harrisburg; Alabama-Huntsville PhD) and Tran Truong (Linguistics, University Park; Chicago PhD): separate PSU profiles (#559)
  'vp-0653 vp-3458', // Peter V. Nguyen (Physiology, Alberta, emeritus neuroscientist) and Peter Nguyen (Religious Studies, Holy Cross, theologian): both Toronto PhDs, separate official profiles
  'vp-3077 vp-3582', // John Hoang (plasma etch, Lam Research) and John Dzung Hoang Mai (BioMEMS, USC Biomedical Engineering): both UCLA PhDs, different surnames and fields
  'vp-2127 vp-3662', // Vu Hoang (PDE and fluid dynamics, UTSA Mathematics) and Hoang Thai Duong Vu (numerical hydraulics, KIT IWU, PhD 2018): both KIT PhDs, different fields and profiles
  'vp-0150 vp-3663', // Nguyen Pham (Marketing, Monmouth) and Pham Huy Nguyen (soft robotics, Empa, PhD 2020): both ASU PhDs, different fields and profiles
  'vp-1135 vp-2974', // Tuan Minh Nguyen (Materials Science Division, UC Irvine PhD) and Tuan H. Nguyen (Global Security Directorate / CGSR, Iowa State PhD), Lawrence Livermore National Laboratory: separate LLNL profiles
  'vp-0105 vp-5573', // Tran B. Nguyen (Environmental Toxicology, UC Davis, PhD) and Quy Nguyen-Hoang Tran (Internal Medicine hospitalist, profiles.ucdavis.edu/quy.tran): separate UC Davis profiles, different fields
  'vp-4702 vp-5602', // Huong T. Le-Petross (Professor, Breast and Abdominal Imaging; profiles/huong_le-petross) and Huong Le (Assistant Professor, Rheumatology; MD UTMB 2018; profiles/huong_le), MD Anderson: separate faculty pages (#1473)
  'vp-1740 vp-5719', // Thanh-Thuy Nguyen (Accounting, Information Systems and Supply Chain; PhD Kobe; profiles/n/thuy-nguyen21) and Thuy Nguyen (Project Management, Education Focused; PhD UT Austin; academics.rmit.edu.au/thuy-nguyen3), RMIT: separate profiles (#1644)
  'vp-3923 vp-5733', // Tony (Thao) Nguyen (ECU Perth, corporate finance; ORCID 0009-0002-9839-8629, Waikato PhD 2020, thao.nguyen@ecu.edu.au) and Tony Nguyen (Monash Banking and Finance, Caulfield, Tony.T.Nguyen@monash.edu): both listed on their own university's current staff pages, in different cities (#1445)
  'vp-5609 vp-5610', // Linh Nguyen (Assistant Professor, Anesthesiology, 2026 hire) and Linh Nguyen, MD, MEd, EdD (Associate Professor, Geriatric and Palliative Medicine; MD UT Health San Antonio 2006), UTHealth Houston: separate McGovern faculty pages (#1473)
  'vp-0023 vp-5735', // Duong Nguyen (EECS, PhD Michigan State 2021; uwyo.edu/eecs/.../duong-nguyen) and Tran Duong Nguyen (Construction Management, incoming 2027, PhD Georgia Tech 2026; uwyo.edu/civil/.../tran-nguyen), Wyoming: separate department profiles (#1654)
]);

export function areDistinctPeople(idA: string, idB: string): boolean {
  return DISTINCT_PEOPLE.has([idA, idB].sort().join(' '));
}
