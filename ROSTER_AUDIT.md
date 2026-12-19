# VietProfs data audit · 14 December 2026 UTC

We checked all 137 undergraduate years retained from the September import, all 228 unconfirmed industry records, and all 25 primary URLs in the [broken link report](https://github.com/dynaroars/vietprofs/issues/1514).
The proposed corrections would replace 18 years and remove 73.
Official employer profiles established current roles for 14 of the 228 people.
For the 25 flagged links, we located 20 replacements, verified three existing pages, and left two appointments open.

We verified 205 additional relationships and published them on `main`.
Across 608 records with a PhD institution, year and website but no advisors, we found 382 advisor names for 270 people.
The other 338 still need evidence.
The baseline is [f6fe2873](https://github.com/dynaroars/vietprofs/tree/f6fe2873).
The [follow-up results](#follow-up-results) distinguish changes on `main` from pending proposals.
We measured changes to existing IDs independently of new candidate submissions.
These counts cannot tell us how many people qualify worldwide or how often the roster is correct.

## Reproduce the counts and review lists

Run the following commands from the repository root with Node 24, Git history, and `jq` available.

```sh
npm run audit-roster --silent -- --commit 83177ef0 > /tmp/vietprofs-audit.json
jq '.sectors, (.queues | map_values(length)), .cohort.undergradYear.sample' /tmp/vietprofs-audit.json
jq '.feeders.targets[:10], .feeders.possibleVariants' /tmp/vietprofs-audit.json
jq '.relationships.advisorLeads' /tmp/vietprofs-audit.json
npm run find-roster-matches -- --roster
node scripts/fetch-portraits.ts --status
```

The audit command reads the working tree.
Omit `--commit` for a snapshot without Git history.
With a hash, it compares an import against its first parent and follows existing IDs into the current roster.
`retained` means the same value appears today, even if edited in between.
`absent` means the ID is gone.
The sample takes up to six IDs per group in ascending SHA-256 order of the literal ID.
Lists overlap.
A flag calls for checking evidence, never automatic deletion.

`relationships.advisorLeads` compares each recorded doctoral advisor with roster names in either order.
It ignores accents, initials, inferred Vietnamese spellings and the student’s own ID.
It lists every candidate together and skips the name if a matching advisor already has a doctoral relationship to the student.
If the verified advisor has a middle name, the audit also checks for a unique match on the first and last names in that order.
For example, [Son Cao Tran](https://github.com/dynaroars/vietprofs/pull/1616) already has a verified doctoral relationship to `vp-3204`, who lists “Son Tran”.
It still lists candidates for the shorter form when the full name is already on the same student’s list.
Check the dissertation, past appointments and publication lists before choosing an ID.
Follow the [relationship evidence rules](TASKS/discover_academic_relationships.md).

| Sector from sectorOf | People | Unconfirmed | Portrait | Website | Scholar | No education institution |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Academia | 4,772 | 59 | 3,341 | 1,016 | 1,085 | 569 |
| Gov & Labs | 379 | 34 | 218 | 51 | 76 | 32 |
| Industry | 361 | 228 | 178 | 36 | 106 | 35 |
| Total | 5,512 | 321 | 3,737 | 1,103 | 1,267 | 636 |

All entries have a profile URL and research areas.
Unconfirmed means explicit `confirmed: false`.
A missing flag does not prove a live check.
Education here covers the five stored institutions including completed postdocs.
Optional fields vary by career.
In particular, an MD or MFA does not imply a missing PhD.
At the baseline, 200 public relationships involve 232 people.
Neither missing edges nor empty honors indicate absence in real life.

## Accuracy findings

### Find degree values copied from an employer

The first roster snapshots lacked permanent IDs.
For those imports, `audit-roster` uses the [first roster with IDs](https://github.com/dynaroars/vietprofs/commit/7ea5db6e0813590975e03e1de3df0b270f832151) to link the two historical snapshots to the present.
It requires the same name and either the same institution or a matching profile link.
A name variant also requires a matching profile link, institution and compatible name tokens.
Competing matches and multiple claims to an ID are excluded.
Inspect `cohort.identityReview` for unmatched rows across each full snapshot.
The counts below cover the matched rows only.
The command never writes identities.

```sh
npm run --silent audit-roster -- --commit 07b417ca > /tmp/vietprofs-august.json
jq '.cohort.schools.msInstitution, .cohort.identityReview' /tmp/vietprofs-august.json
```

For each of the five training fields, `retained` lists existing IDs with the same value as the import.
Its subset `matchedEmployerAtImport` requires exact equality with the employer string **at import time**, even if the person moved later.
Compare actual values in a commit and its parent.
A change to a trailing comma can change the line history without changing a degree.

| Import | Field | Retained on efd9321f | Matched employer | Examples checked against degree records |
| --- | --- | ---: | ---: | --- |
| [07b417ca](https://github.com/dynaroars/vietprofs/commit/07b417ca) | Master’s | 64 | 11 | [vp-0483](https://github.com/dynaroars/vietprofs/pull/1568) earned the MA at Stanford and works at Chicago. |
| 07b417ca | Undergraduate | 8 | 2 | [vp-0714](https://github.com/dynaroars/vietprofs/pull/1569) earned the BS at UC Irvine and works at UIC. |
| [0e218481](https://github.com/dynaroars/vietprofs/commit/0e218481) | Undergraduate | 87 | 8 | [vp-0454](https://github.com/dynaroars/vietprofs/pull/1527) earned the BA at Penn, and [vp-0192](https://cindyanguyen.com/cv/) earned the BA at UCLA and later joined its faculty. |
| 0e218481 | PhD | 16 | 2 | [vp-0320](https://github.com/dynaroars/vietprofs/pull/1527) earned the doctorate at Otago and works at VCU. |

A match prioritizes a check.
It cannot justify a correction by itself.
Look for the degree label and school together in a CV, university biography or dissertation.
Verify completion dates separately.
Keep the original ID when a confirmed move explains a discrepancy.

### 1. Check the degree and the date together

[83177ef0](https://github.com/dynaroars/vietprofs/commit/83177ef0f837e928658058565cfab108382ff7c0) set or changed 257 undergraduate years on existing IDs.
At the baseline 89 have no year, 26 have a different year, five IDs are gone and 137 retain the imported value.
Of the 137, 73 lack a bachelor's institution and 64 have one.
The history alone cannot establish whether a year is correct.

In the [12-record sample and source log](https://github.com/dynaroars/vietprofs/issues/1523), four dates conflict with degree records or a documented sequence, two were explicitly supported and six remained unresolved.
The six include a Cork challenge page even after Chromium.
Do not extrapolate this deliberately balanced sample to the roster.

| Result | IDs and evidence |
| --- | --- |
| Conflict | [vp-0457](https://github.com/dynaroars/vietprofs/issues/1521) has an employment unit in the PhD field. |
| Conflict | [vp-0992](https://github.com/dynaroars/vietprofs/issues/1522) has two bachelor's degrees, neither matching 2014. |
| Conflict | [vp-0930](https://github.com/dynaroars/vietprofs/issues/1399#issuecomment-7683986119) has a 2023 appointment and a much earlier BS. |
| Conflict | [vp-0884](https://profiles.stanford.edu/mai-truong) completed a BS before medical school in 2003, inconsistent with 2020. |
| Supported | [vp-0051](https://engineering.tufts.edu/ece/people/faculty/mai-vu) and [vp-0969](https://www.chbe.uh.edu/faculty/vu-binh) have explicit bachelor's years. |
| Unresolved | vp-0793, vp-1351, vp-0618, vp-1008, vp-0459 and vp-1093 all needed further evidence. |

We also checked all seven PhD years without institutions.
[Stanford](https://github.com/dynaroars/vietprofs/issues/1515) identifies the stored year as an MD.
[Northampton](https://github.com/dynaroars/vietprofs/issues/1517) shows a research activity year and a rank mismatch.
[IPAG](https://github.com/dynaroars/vietprofs/issues/1518) describes different doctoral credentials on two pages.
The [Tasmania project team](https://ventureout.dementia.utas.edu.au/page/475/about-us) confirms vp-2488's year but omits the awarding institution.
Three French dissertation matches are discussed below.

**Recommended control.**
Require a source URL, degree type, exact evidence for completion, and check date in each proposed field change.
A nearby paper, appointment, grant, residency or enrollment date cannot supply a degree year.
Review paired values as well.
Keep direct submissions under the owner rules and store evidence in maintenance records or the review trail.
Never turn an inferred name into a sourced name.

### 2. Distinguish reachable pages from correct profiles

[The December link report and live follow-up](https://github.com/dynaroars/vietprofs/issues/1514#issuecomment-7683901273) flagged 78 broken URLs including 25 profile links.
Rechecking all 25 with GET and redirects gave 20 HTTP 404s, one DNS failure, three live person/title matches and one empty challenge page even in Chromium.
Five 404s share Massey's profile template.
I verified replacements for [Wollongong](https://scholars.uow.edu.au/lam-phung), [Auckland](https://profiles.auckland.ac.nz/minh-kieu) and [Shippensburg](https://www.ship.edu/academics/business/grove-college-of-business-faculty-and-staff/dr-viet-dao/).
Check the degree and rank conflicts in the follow-up before editing.
A dead URL says nothing conclusive about employment.

At the audited revision, [the workflow](https://github.com/dynaroars/vietprofs/blob/f6fe2873/.github/workflows/link-health.yml) omitted content verification.
[The checker](https://github.com/dynaroars/vietprofs/blob/f6fe2873/scripts/check-links.ts) normally tried HEAD and even in content mode accepted either first or last name as a substring anywhere in HTML.
A controlled response with no people yielded 384 healthy and 5,128 warnings.
This measures a failure mode on artificial input.
Compare the original and updated checker offline with

```sh
node --input-type=module <<'JS' | grep -A4 'Verification Summary'
globalThis.fetch = async () => new Response(
  '<html><body>Welcome to the college of engineering</body></html>',
  { headers: { 'content-type': 'text/html' } }
)
process.argv = ['node','check-links','--field','profileUrl','--verify-content','--no-wayback']
await import('./scripts/check-links.ts')
JS
```

**Follow-up.**
The [monthly workflow](.github/workflows/link-health.yml) now inspects profile HTML, keeps warning-only reports, and saves each failed or uncertain URL in a downloadable JSON artifact.
The [name check](scripts/lib/link-content.ts) requires the significant words together in the page body, allowing reordered names, accents and initials.
The same fixture produces 5,512 warnings and zero passes.
The three replacement profiles and the three stored pages that returned the right person passed a replay of their saved HTML.
Access challenges and empty shells remain unverified.
Check namesakes, rank and unit manually before any edit.

### 3. Prioritize evidence and identity

- Of 361 industry records, 226 active and two deceased records are unconfirmed.
  Of the 228, 140 use LinkedIn as profile evidence.
  Start with employer team pages naming a person and title, then corroborate site, role and dates with an employer publication page or a maintained CV.
  For the 88 active non-academic records without a PhD or MD institution, 36 are also unconfirmed.
  Review the original Issue or commit for the doctorate or qualifying publication evidence.
  Apply the current role rules and never assume a headquarters city.
- The duplicate scan returned the same three pairs judged distinct in [#1388](https://github.com/dynaroars/vietprofs/issues/1388) and [#1512](https://github.com/dynaroars/vietprofs/issues/1512).
  Melbourne's page remained blank locally.
  No basis for merging.
  The check did expose a [Manchester rank and degree discrepancy](https://github.com/dynaroars/vietprofs/issues/1524).
  Separately, [vp-1473](https://github.com/dynaroars/vietprofs/issues/1519) uses one normalized URL for two roles.
- Of 3,737 stored portraits, 1,420 lack a provenance entry and 16 have a not_found outcome.
  Thirty have a different recorded image URL.
  These checks can overlap.
  Older attempts may describe a different source.
  Reconcile after the pending portrait PR, using original evidence and review dates.
  Never invent retrieval metadata or replace protected images.
- At 30 checks per run, six runs per week, [the links rotation](TASKS/AUTOMATION.md) needs at least 184 runs, about 31 weeks for a fixed roster before any repeat work.
  Six months would require about 36 distinct checks per run over 26 weeks.
  Report actual unique checks, blocked retries and age since last verification separately from lastUpdatedAt, which tracks edits.

## Getting more verified information

**First use sources already linked.**
Of 3,664 PhD institutions, 1,169 lack a year.
At the baseline, 608 people had a PhD school, year and website but no advisors.
Try the CV, then the awarding university repository.
Searching theses.fr with name variants and cross-checking subject, year and supervisors led to two HAL deposits explicitly naming the awarding institution for [vp-3344](https://github.com/dynaroars/vietprofs/issues/1315#issuecomment-7683935960) and [vp-3658](https://github.com/dynaroars/vietprofs/issues/1520).
[vp-2838](https://github.com/dynaroars/vietprofs/issues/1063#issuecomment-7683936183) needs more identity evidence.
Keep the awarding institution separate from the registration operator.
Do not infer an advisor from joint papers.
Among 636 people with no recorded training institution, we checked the three largest groups and [documented which records still need evidence](https://github.com/dynaroars/vietprofs/pull/1605#issuecomment-7708195209).

For UC dissertations, group up to eight known item IDs per request.
The [eScholarship check](scripts/lib/escholarship-advisors.ts) spaces requests 32 seconds apart to respect the [two requests per minute limit](https://help.escholarship.org/support/solutions/articles/9000223035-about-escholarship-apis).
Early exploratory requests were closer together before we checked that limit.
A blocked request leaves the claim open.

**Measure what discovery actually adds.**
The six December 7–12 batches proposed 144 people.
The audit outcomes were 22, 25, 25, 25 including a later resolution, 17 and 25 additions respectively ([#1445](https://github.com/dynaroars/vietprofs/issues/1445), [#1454](https://github.com/dynaroars/vietprofs/issues/1454), [#1465](https://github.com/dynaroars/vietprofs/issues/1465), [#1473](https://github.com/dynaroars/vietprofs/issues/1473), [#1482](https://github.com/dynaroars/vietprofs/issues/1482), [#1509](https://github.com/dynaroars/vietprofs/issues/1509)).
One was [merged into an older ID](https://github.com/dynaroars/vietprofs/issues/1467).
Of 138 surviving new IDs, 87 are Clinical.
These batches mix channels and preselect candidates.
They cannot establish yield per search or relative population coverage.

**Improve lead selection.**
The audited version started Crossref at the same first 30 records and took at most 30 eligible lab seeds out of 526 on this snapshot.
It tried only the first two URLs, so appended team and alumni paths never ran.
[discover-leads.ts](scripts/discover-leads.ts) now rotates seeds by ID, supports an explicit cursor, follows linked same-site directories and records attempted seeds and failures.
Lab discovery keeps the accents and the title in a directory row together.
Both the coauthor and lab channels retain active and retired ID hits in `nameMatches`, separate from new leads.
Checking a broken link led us to [a different person at La Trobe](https://github.com/dynaroars/vietprofs/issues/1516).
Keep ambiguous matches for comparison of URLs, department, degrees and former employers.
Reuse or restore an existing ID for the same person.

The old gap mode counted institution mentions across degrees and postdocs and included former appointments.
Of 134 targets, 32 fall below five distinct people.
Excluding emeritus and deceased appointments from current counts adds three, leaving 105 provisional targets.
For example, MIT has 66 mentions from 54 people and two active roster entries.
Check campus aliases first.
The audit lists 21 pairs of similar institution names in `possibleVariants`, including translated labels, typographic variants and genuinely distinct campuses.
Five of the pairs surfaced by checking translations are French.
For example, the eight active entries under “Aix-Marseille Université” would be easy to miss when searching for “Aix-Marseille University”.
Each pair is a prompt for manual review.
The audit keeps the counts separate.
“The University of Texas Medical Branch” appears empty while “The University of Texas Medical Branch at Galveston” has 14 active records.
A training count is only a search priority.
The guide now refers to the sector-specific eligibility criteria for corporate research staff and scientific program officers during triage.

### Search French doctoral records in both directions

Download the compressed JSON Lines file from [ABES on data.gouv.fr](https://www.data.gouv.fr/datasets/theses-soutenues-en-france-depuis-1985).
Keep the file and results outside the repository.
For a reproducible example, the [17 November 2026 export](https://static.data.gouv.fr/resources/theses-soutenues-en-france-depuis-1985/20261119-135227/2026-11-17-02-00-01-datagouv-results.jsonl.gz) has SHA-1 `ed6cae4d231e9dfcac81cd16b6bf319f0bd303f8`.

```sh
npm run --silent thesis-leads -- --file /tmp/theses-soutenues.jsonl.gz --since 2015 > /tmp/thesis-leads.json
jq '.authorLeads[] | select(.rosterIds | length == 1)' /tmp/thesis-leads.json
jq '.yearReview[] | select(.nearbyIds == [])' /tmp/thesis-leads.json
jq '.supervisorLeads[] | select(.rosterIds == [])' /tmp/thesis-leads.json
```

- **Authors.**
  Search all years for missing doctoral fields.
  Compare normalized name tokens, including sourced Vietnamese forms, with at least two tokens and a defense within two years of a known degree year.
  Review every possible ID.
  A single hit can still be a namesake.
  Check the subject and institution against a CV or university page.
  Verify the actual award year separately.
- **Check years separately.**
  A wrong year can hide the correct dissertation.
  The [Cornell review](https://github.com/dynaroars/vietprofs/pull/1576) found a 2010 doctorate recorded as 2014.
  For the French export, `yearReview` keeps exact name matches beyond two years in a separate list.
  Each row gives the institution and discipline of the defense, the more distant IDs and their recorded degree details, and any closer namesakes.
  Start with matching subjects and schools.
  Compare the CV, author name, thesis title and awarding institution before accepting a match.
  A year discrepancy alone establishes neither an error nor an advisor.
- **Supervisors.**
  `--since` applies only to supervisor discovery.
  The bulk screen looks for a surname and a given name from the project's lexicon.
  This can miss people.
  It cannot establish heritage or a current appointment.
  IdRef distinguishes homonyms where available.
  Run `npm run find-roster-matches` with all identity URLs, including for results with no ID matches here, and check current eligibility before filing a candidate Issue.
- **Verification.**
  Open the linked thesis and check each explicit role.
  `advisor-fill` can verify the corresponding `.rdf` record.
  Keep names, ordering and institutional roles separate.
  The command writes only a review report to standard output and counts skipped records.
  The two discovery examples [#1544](https://github.com/dynaroars/vietprofs/issues/1544) and [#1545](https://github.com/dynaroars/vietprofs/issues/1545) include the extra evidence needed for review.

### Measure changes on the same people

Use an earlier commit with unique roster IDs as a baseline.
The working tree supplies the outcomes.
This also works on an unmerged review branch.

```sh
npm run --silent audit-roster -- --compare f6fe2873 > /tmp/vietprofs-comparison.json
jq '.comparison | .industryLinkedIn, .advisorWebsite' /tmp/vietprofs-comparison.json
jq '.comparison.queues | map_values(map_values(if type == "array" then length else . end))' /tmp/vietprofs-comparison.json
```

`comparison.queues` follows each ID from the original group, even if the entry changes or disappears.
The industry, advisor and pagination groups include former appointments.
An ID can leave the advisor queue because its website or PhD year disappeared.
Count `advisorListAdded` directly and inspect `absent` separately.
The `paginatedProfile` group flags numeric page or offset parameters.
Some lead to individual profiles (e.g., a page of publications).
Open the link and check the faculty member’s name, title, and department.

`profileSourceReview` checks the primary link of active entries that lack an explicit `confirmed: false`.
It flags personal LinkedIn and Scholar profiles, ORCID and RePEc records, NSF award pages, common hosting services, and some domains that match the person’s name.
The 37 baseline matches include an [NSF award that outlasted a faculty appointment](https://github.com/dynaroars/vietprofs/issues/1629).
Employers also use these services, as the [Valeo team page](https://valeoai.github.io/team/) illustrates.
Read the page before proposing a status change.
In each comparison group, `confirmationFlagAdded` tracks a change to unconfirmed status and `confirmationFlagCleared` tracks a change in the other direction.
A profile URL can change without either flag changing.

Both matched groups are selected **from the baseline alone**.
The audit excludes emeritus and deceased entries and uses SHA-256 of each ID for a stable order.
The first ID in each pair has the specified link.
The second is a comparison record, used once.

- **Industry.**
  Among active unconfirmed industry records, match the exact employer string.
  A LinkedIn link in either the dedicated or primary field counts.
  Within each employer, pair the first linked person with the first unlinked person, then the second with the second and so on.
  Keep up to 15 pairs in linked ID hash order.
- **Advisors.**
  Start with a doctoral school and year and an empty advisor list.
  Match a person with a separate website to one with no additional website, Scholar or LinkedIn link.
  A Scholar or LinkedIn primary URL excludes someone from the comparison group.
  Require the same doctoral institution, directory sector and broad field.
  In linked ID hash order, take the unused match with the nearest recorded year within five years.
  Break ties by ID hash.
  Keep up to 20 pairs.
  This greedy procedure prioritizes reproducibility and can leave some possible pairs unused.

`available` counts pairs before the cap.
Outcome lists contain IDs and may overlap.
The audit reports missing IDs separately and counts a person only once for each measure, including when several degree facts or advisor names were added.
Degree additions cover undergraduate, master’s, medical and doctoral schools and undergraduate and doctoral years.
Corrections to existing values and postdoctoral placements are outside that measure.
Check each change against the linked evidence before counting it as verified.
A cleared confirmation flag alone cannot establish a current role.
The groups can differ in other ways, including previous review effort and the availability of primary sources.

## Follow-up results

We compared [main at 55e98cf9](https://github.com/dynaroars/vietprofs/tree/55e98cf9) and a local copy with the [63 audit PRs](maintenance/audit-proposals.tsv) through [#1636](https://github.com/dynaroars/vietprofs/pull/1636).
The PRs propose 2,013 field changes on 873 people.
Twenty-six people appear in two PRs.
All 5,512 IDs, their order and all protected values stayed the same.
Two other branches, [#1513](https://github.com/dynaroars/vietprofs/pull/1513) and [#1531](https://github.com/dynaroars/vietprofs/pull/1531), are outside this comparison.
The last column depends on independent review.

| Measure | Baseline | Main | Main with proposals |
| --- | ---: | ---: | ---: |
| Undergraduate years without a school | 81 | 81 | 26 |
| Of the original 73 unpaired import years, still unpaired | 73 | 73 | 18 |
| Of 228 unconfirmed industry entries, still unconfirmed | 228 | 228 | 214 |
| Unconfirmed across all 361 industry entries | 228 | 228 | 234 |
| Unconfirmed across the whole roster | 321 | 321 | 328 |
| Of 608 with a PhD school, year and website but no advisors, now with advisors | 0 | 12 | 270 |
| People with a PhD advisor list across the whole roster | 320 | 367 | 880 |
| Recorded advisor names, counting each student separately | 419 | 496 | 1,263 |
| People without any of the five training institutions | 636 | 636 | 618 |
| People with a stored portrait | 3,737 | 3,737 | 3,777 |
| Public relationships | 200 | 405 | 405 |

**How to check the comparison.**
The [table of PRs](maintenance/audit-proposals.tsv) gives the head commit and counts of changed profiles and fields in `public/data.json`.
The `sharedIds` column identifies people whose other fields appear in another PR.
Two PRs update maintenance records only.
For each head, compare the roster with its merge base against `55e98cf9` and group changes by ID and field.
Apply a change in a scratch copy only if the old value still matches.
None of the 2,013 changes overlapped on the same field of the same person.
For maintenance records, compare by ID and include the 43 portrait files separately.
Run `npm run normalize` to stamp update times, then run the comparison above.
Count each person once for each outcome.
The combined roster passed 285 unit tests, 40 browser tests including the mobile checks, the build and lint.
We checked the degree institutions in the structured data on all 5,512 generated pages.
Each branch also built independently on GitHub.
An auditor still needs to check evidence and rerun tests on the current branch before merging.

**Degree years.**
Of the original 137, the proposals leave 46 years unchanged, replace 18, and remove 73.
Sources supported 17 of the 46 unchanged years.
Of the other 29, we found insufficient evidence for 24, learned more about the training of two without verifying the year, and encountered blocked sources for three.
A blank field can be the right correction when a CV contradicts the imported year.
See the [137 individual checks](https://github.com/dynaroars/vietprofs/pull/1527), [follow-up evidence](https://github.com/dynaroars/vietprofs/pull/1592) and [example with two possible years](https://github.com/dynaroars/vietprofs/issues/1638).

**Degree types.**
Before [86f20d62](https://github.com/dynaroars/vietprofs/commit/86f20d62), 11 entries listed Medicine as the PhD major and one listed Dentistry.
[One correction](https://github.com/dynaroars/vietprofs/pull/1580) and [seven more](https://github.com/dynaroars/vietprofs/pull/1626) remove medical schools from the PhD field.
[Tri Giang Phan](https://github.com/dynaroars/vietprofs/pull/1636) and [Joe T. Nguyen](https://github.com/dynaroars/vietprofs/pull/1627) earned separate research doctorates.
The [UNSW biography](https://www.unsw.edu.au/staff/tri-phan) confirms Phan’s 1994 medical degree from Sydney and names his PhD supervisors.
The Centenary Institute lists the same thesis under [2004 submissions](https://www.centenary.org.au/wp-content/uploads/2015/05/CentenaryAnnualReport2004.pdf#page=29) and [2005 awards](https://www.centenary.org.au/wp-content/uploads/2015/05/CentenaryAnnualReport2005.pdf#page=39).
The proposal uses 2005 for the doctorate.
The [LSU medical degree](https://github.com/dynaroars/vietprofs/issues/1624) and [Charité Dr. med.](https://github.com/dynaroars/vietprofs/issues/1634) still need review.
The [granting school for Chau T. Dang](https://github.com/dynaroars/vietprofs/issues/1625) is a separate question.

At Baylor College of Medicine, UCLA, and UC Irvine, hospital and faculty pages supplied a first training institution for three of 26, five of 25, and three of 22 people, respectively.
For the [remaining 62](https://github.com/dynaroars/vietprofs/pull/1605#issuecomment-7708195209), check new clinical bios or CVs before repeating a directory search.

**Links.**
The [primary review](https://github.com/dynaroars/vietprofs/pull/1528) and [NUS follow-up](https://github.com/dynaroars/vietprofs/issues/1514#issuecomment-7692709830) leave `vp-5078` and `vp-5268` awaiting current appointment evidence.
The [other 53 flags](https://github.com/dynaroars/vietprofs/issues/1514#issuecomment-7686564185) cover several kinds of links.
In a separate test of 167 UC Profiles pages, [25 had no usable appointment details](https://github.com/dynaroars/vietprofs/issues/1514#issuecomment-7708153088), even after browser rendering.
Most (24) had passed the full-name check.
We found [23 replacements](https://github.com/dynaroars/vietprofs/pull/1606).
Irvine moved one faculty member from page 179 to page 180.
The audit flagged 15 paginated URLs at the baseline and a 16th in the [RAPSODEE proposal](https://github.com/dynaroars/vietprofs/pull/1596).
The [nine Irvine replacements](https://github.com/dynaroars/vietprofs/pull/1607) point directly to faculty cards.

**Current appointments and supervision.**
The [industry review](https://github.com/dynaroars/vietprofs/pull/1537) includes 226 active records and two memorials.
We left the two proposed employer changes unconfirmed because the public evidence did not establish a current employer listing.
Across the original 228, 122 records have proposed or published changes, including 33 profile replacements and 66 new advisor lists.
A [second screen](https://github.com/dynaroars/vietprofs/pull/1628) covered the other 133 industry entries.
It found 19 current roles without sufficient employer evidence, in addition to [one earlier case](https://github.com/dynaroars/vietprofs/pull/1575).
This explains why the unconfirmed total for industry rises by six even after confirming 14 roles.
An unconfirmed appointment does not imply a job loss.

Of the 37 original primary links flagged by `profileSourceReview`, 19 would change and 18 would gain an unconfirmed flag.
Three records would receive both changes.
The [Clarkson](https://github.com/dynaroars/vietprofs/issues/1629), [Apple](https://github.com/dynaroars/vietprofs/issues/1630) and [Meta](https://github.com/dynaroars/vietprofs/issues/1631) cases still need decisions.
The proposed roster has five flags, including the [Valeo team](https://github.com/dynaroars/vietprofs/pull/1537) and [RePEc with separate IMF evidence](https://github.com/dynaroars/vietprofs/pull/1584).

The advisor search found 382 names for 270 of the original 608.
For the remaining 338, look first for the degree grantor’s thesis record and a labeled role on the title page (e.g., [Auburn](https://github.com/dynaroars/vietprofs/pull/1597)).
If a scan is missing, try the [supervisor’s CV](https://github.com/dynaroars/vietprofs/pull/1620) or [dated placement list](https://github.com/dynaroars/vietprofs/pull/1636).
A publication or a committee list alone cannot identify the supervisor.
The 405 public relationships involve 335 roster members.
A name on a thesis can be useful even when the advisor has no roster ID.
For example, the seven similar names for `vp-0442` require checking the [Saskatchewan advisor](https://github.com/dynaroars/vietprofs/issues/1609) before adding any relationship.

### Matched comparisons

The table counts people in each group with at least one change since the baseline.
For industry, all five changes to confirmed status have an employer page in the review.
For advisors, we could form 55 pairs and used the first 20 under the rule above.

| Starting group | People | Confirmed | Profile URL changed | Advisor list added | Degree fact added |
| --- | ---: | ---: | ---: | ---: | ---: |
| Industry with LinkedIn | 15 | 2 | 4 | 7 | 3 |
| Same employers without LinkedIn | 15 | 3 | 9 | 7 | 5 |
| PhD with separate website | 20 | 0 | 1 | 11 | 3 |
| Same doctoral institution and field without additional links | 20 | 0 | 1 | 9 | 4 |

An employer page resolved cases in both industry groups.
We identified supervisors for 11 people with a separate website and nine without one.
Keep both groups in the rotation.
These small comparisons cannot identify a causal effect.
Searches overlapped, and we did not record separate reviewer hours per group.

### Discovery comparison

Two directory leads met the criteria for a new entry.
[Hau Trung Ngo](https://github.com/dynaroars/vietprofs/issues/1613) and [Peter Bui](https://github.com/dynaroars/vietprofs/issues/1614) await independent review.
The other 23 directory leads matched existing IDs, including a [rank discrepancy at UT Dallas](https://github.com/dynaroars/vietprofs/issues/1615).
Alumni pages also supplied evidence for existing records.
For example, Brown’s [placement list](https://h2r.cs.brown.edu/people/) and the [Haverford scholar’s account](https://thao-nguyen-ai.github.io/) identify one Thao Nguyen, while [UW](https://homes.cs.washington.edu/~sewoong/index.html) lists a [different graduate at Anthropic](https://thaonguyen19.github.io/).

| Source | Pages read / tried | Initial destinations read / tried | Leads with a readable destination | Prior IDs | Excluded | Unresolved | New submissions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Department directories and appointment pages | 146 / 178 | 30 / 32 | 22 | 23 | 0 | 0 | 2 |
| Lab, alumni and placement pages | 144 / 162 | 36 / 38 | 21 | 6 | 8 | 11 | 0 |

We alternated channels and searched 18 surnames in computer science and electrical engineering.
Each channel had two query patterns per field and surname, with up to three pages from the first pattern and two from the second.
We skipped known sources from earlier searches and reused no page across channels.
The [source log](maintenance/discovery-comparison.tsv) gives each selection slot, URL and retrieval result.
It omits search tracking parameters and uses the Manitoba lab’s individual biography for one malformed search URL.

We selected names from readable pages before matching them with active and retired IDs.
Each group contains 13 leads from computing queries and 12 from engineering queries.
The field identifies the query and can differ from a graduate’s specialty.
We allowed two name searches and up to three initial destination checks per lead.
A destination can be a CV, biography or directory.
We counted a readable page once per lead, even when it mentioned a namesake.
Later checks of titles, employers, credentials and identity links are outside those counts.
The [alumni log](maintenance/network-discovery.json) records the next check for each open lead.

To reproduce the source counts, run the command below from the repository root.
It prints the channel, pages tried and read, destinations tried and read, leads with a readable destination, prior IDs, exclusions, unresolved leads and submissions.

```sh
awk -F '\t' 'NR > 1 {
  c = $1
  pages[c]++
  read[c] += $15 == "ok"
  tried[c] += $8
  dest[c] += $9
  reached[c] += $9 > 0
  n[c,$10]++
}
END {
  for (c in pages) print c, pages[c], read[c], tried[c], dest[c], reached[c],
    n[c,"already-listed"]+0, n[c,"excluded"]+0, n[c,"unresolved"]+0, n[c,"submitted"]+0
}' maintenance/discovery-comparison.tsv
```

At the checkpoint on 14 December, independent review had accepted or rejected neither submission.
Count surviving IDs after review and again 30 days after inclusion.
The sample is small, we chose leads by hand, and we did not measure reviewer time.
Repeat the comparison before changing the search schedule.
