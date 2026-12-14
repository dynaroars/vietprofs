# VietProfs data audit · 14 December 2026 UTC

**Start with the September education import, then the industry confirmation queue.** A single import accounts for 73 of the 81 undergraduate years without a school. Industry accounts for 228 of 321 unconfirmed entries. For new people, test department staff lists alongside searchable university profiles. Checking a broken link this way surfaced [a new La Trobe candidate](https://github.com/dynaroars/vietprofs/issues/1516).

This audit covers [main at f6fe2873](https://github.com/dynaroars/vietprofs/tree/f6fe2873). It combines full-roster checks with targeted live evidence. It does not estimate population coverage or the proportion of correct facts. The open [portrait PR](https://github.com/dynaroars/vietprofs/pull/1513) is outside this snapshot. No public records, IDs, protected values or scheduled routines were changed.

## Reproduce the counts and review lists

From the repository root with Node 24 and Git history available, run

```sh
npm run --silent audit-roster -- --commit 83177ef0 > /tmp/vietprofs-audit.json
jq '.sectors, (.queues | map_values(length)), .cohort.undergradYear.sample' /tmp/vietprofs-audit.json
jq '.feeders.targets[:10]' /tmp/vietprofs-audit.json
npm run find-roster-matches -- --roster
node scripts/fetch-portraits.ts --status
```

The audit command reads the working tree. Omit `--commit` for a snapshot without Git history. With a hash, it compares an import against its first parent and follows existing IDs into the current roster. `retained` means the same value appears today, even if edited in between. `absent` means the ID is gone. The sample takes up to six IDs per group in ascending SHA-256 order of the literal ID. Lists overlap. A flag calls for checking evidence, never automatic deletion.

| Sector from sectorOf | People | Unconfirmed | Portrait | Website | Scholar | No education institution |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Academia | 4,772 | 59 | 3,341 | 1,016 | 1,085 | 569 |
| Gov & Labs | 379 | 34 | 218 | 51 | 76 | 32 |
| Industry | 361 | 228 | 178 | 36 | 106 | 35 |
| Total | 5,512 | 321 | 3,737 | 1,103 | 1,267 | 636 |

All entries have a profile URL and research areas. Unconfirmed means explicit `confirmed: false`. A missing flag does not prove a live check. Education here covers the five stored institutions including completed postdocs. Optional fields vary by career. In particular, an MD or MFA does not imply a missing PhD. There are 200 public relationship edges involving 232 people. Neither missing edges nor empty honors indicate absence in real life.

## Accuracy findings

### 1. Check the degree and the date together

[83177ef0](https://github.com/dynaroars/vietprofs/commit/83177ef0f837e928658058565cfab108382ff7c0) set or changed 257 undergraduate years on existing IDs. Today 89 have no year, 26 have a different year, five IDs are gone and 137 retain the imported value. Of the 137, 73 lack a bachelor's institution and 64 have one. The history measures edits, not their correctness.

In the [12-record sample and source log](https://github.com/dynaroars/vietprofs/issues/1523), four dates conflict with degree records or a documented sequence, two were explicitly supported and six remained unresolved. The six include a Cork challenge page even after Chromium. Do not extrapolate this deliberately balanced sample to the roster.

| Result | IDs and evidence |
| --- | --- |
| Conflicts | [vp-0457](https://github.com/dynaroars/vietprofs/issues/1521) has an employment unit in the PhD field. [vp-0992](https://github.com/dynaroars/vietprofs/issues/1522) has two bachelor's degrees, neither matching 2014. [vp-0930](https://github.com/dynaroars/vietprofs/issues/1399#issuecomment-7683986119) has a 2023 appointment and a much earlier BS. [vp-0884](https://profiles.stanford.edu/mai-truong) completed a BS before medical school in 2003, inconsistent with 2020. |
| Supported | [vp-0051](https://engineering.tufts.edu/ece/people/faculty/mai-vu) and [vp-0969](https://www.chbe.uh.edu/faculty/vu-binh) have explicit bachelor's years. |
| Unresolved | vp-0793, vp-1351, vp-0618, vp-1008, vp-0459 and vp-1093. Keep uncertainty visible. |

I also checked all seven PhD years without institutions. [Stanford](https://github.com/dynaroars/vietprofs/issues/1515) identifies the stored year as an MD. [Northampton](https://github.com/dynaroars/vietprofs/issues/1517) shows a research activity year and a rank mismatch. [IPAG](https://github.com/dynaroars/vietprofs/issues/1518) describes different doctoral credentials on two pages. The [Tasmania project team](https://ventureout.dementia.utas.edu.au/page/475/about-us) confirms vp-2488's year but omits the awarding institution. Three French dissertation matches are discussed below.

**Recommended control.** Require a source URL, degree type, exact evidence for completion, and check date in each proposed field change. A nearby paper, appointment, grant, residency or enrollment date cannot supply a degree year. Review paired values as well. Keep direct submissions under the owner rules and store evidence in maintenance records or the review trail. Never turn an inferred name into a sourced name.

### 2. Distinguish reachable pages from correct profiles

[The December link report and live follow-up](https://github.com/dynaroars/vietprofs/issues/1514#issuecomment-7683901273) flagged 78 broken URLs including 25 profile links. Rechecking all 25 with GET and redirects gave 20 HTTP 404s, one DNS failure, three live person/title matches and one empty challenge page even in Chromium. Five 404s share Massey's profile template. I verified replacements for [Wollongong](https://scholars.uow.edu.au/lam-phung), [Auckland](https://profiles.auckland.ac.nz/minh-kieu) and [Shippensburg](https://www.ship.edu/academics/business/grove-college-of-business-faculty-and-staff/dr-viet-dao/). Check the degree and rank conflicts in the follow-up before editing. A dead URL says nothing conclusive about employment.

[The workflow](.github/workflows/link-health.yml) omits content verification. [The checker](scripts/check-links.ts) normally tries HEAD and even in content mode accepts either first or last name as a substring anywhere in HTML. A controlled response with no people yielded 384 healthy and 5,128 warnings. This measures a failure mode on artificial input. Reproduce offline at this revision with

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

**Recommended control.** Report transport, usable content and identity separately. Treat challenges, empty shells and failed body reads as unknown. Compare normalized full name variants in a heading or one directory row with the title and unit. Test namesakes, reordered and accented names, multiple unrelated names on one page, redirects, PDFs and JS shells. Require zero identity passes on the generic fixture and inspect false alarms on verified good profiles before enabling new rules. Preserve warning-only runs and a machine-readable failure list. The workflow currently exits early without a broken link and only summarizes most uncheckable hosts.

### 3. Prioritize evidence and identity

- Of 361 industry records, 226 active and two deceased records are unconfirmed. Of the 228, 140 use LinkedIn as profile evidence. Start with employer team pages naming a person and title, then corroborate site, role and dates with an employer publication page or a maintained CV. For the 88 active non-academic records without a PhD or MD institution, 36 are also unconfirmed. Review the original Issue or commit for the doctorate or qualifying publication evidence. Apply the current role rules and never assume a headquarters city.
- The duplicate scan returned the same three pairs judged distinct in [#1388](https://github.com/dynaroars/vietprofs/issues/1388) and [#1512](https://github.com/dynaroars/vietprofs/issues/1512). Melbourne's page remained blank locally. No basis for merging. The check did expose a [Manchester rank and degree discrepancy](https://github.com/dynaroars/vietprofs/issues/1524). Separately, [vp-1473](https://github.com/dynaroars/vietprofs/issues/1519) uses one normalized URL for two roles.
- Of 3,737 stored portraits, 1,420 lack a provenance entry and 16 have a not_found outcome. Thirty have a different recorded image URL. These checks can overlap. Older attempts may describe a different source. Reconcile after the pending portrait PR, using original evidence and review dates. Never invent retrieval metadata or replace protected images.
- At 30 checks per run, six runs per week, [the links rotation](TASKS/AUTOMATION.md) needs at least 184 runs, about 31 weeks for a fixed roster before any repeat work. Six months would require about 36 distinct checks per run over 26 weeks. Report actual unique checks, blocked retries and age since last verification separately from lastUpdatedAt, which tracks edits.

## Getting more verified information

**First use sources already linked.** Of 3,664 PhD institutions, 1,169 lack a year. The audit lists 608 people with a PhD school, year and website but no advisors. Try the CV, then the awarding university repository. Searching theses.fr with name variants and cross-checking subject, year and supervisors led to two HAL deposits explicitly naming the awarding institution for [vp-3344](https://github.com/dynaroars/vietprofs/issues/1315#issuecomment-7683935960) and [vp-3658](https://github.com/dynaroars/vietprofs/issues/1520). [vp-2838](https://github.com/dynaroars/vietprofs/issues/1063#issuecomment-7683936183) needs more identity evidence. Keep the awarding institution separate from the registration operator. Do not infer an advisor from joint papers. For the 636 with no education institution, test structured education sections at Baylor College of Medicine (26), UCLA (25) and UC Irvine (22) before repeating terse directories.

**Measure what discovery actually adds.** The six December 7–12 batches proposed 144 people. The audit outcomes were 22, 25, 25, 25 including a later resolution, 17 and 25 additions respectively ([#1445](https://github.com/dynaroars/vietprofs/issues/1445), [#1454](https://github.com/dynaroars/vietprofs/issues/1454), [#1465](https://github.com/dynaroars/vietprofs/issues/1465), [#1473](https://github.com/dynaroars/vietprofs/issues/1473), [#1482](https://github.com/dynaroars/vietprofs/issues/1482), [#1509](https://github.com/dynaroars/vietprofs/issues/1509)). One was [merged into an older ID](https://github.com/dynaroars/vietprofs/issues/1467). Of 138 surviving new IDs, 87 are Clinical. These batches mix channels and preselect candidates. They cannot establish yield per search or relative population coverage.

**Improve lead selection.** [discover-leads.ts](scripts/discover-leads.ts) starts Crossref at the same first 30 records and takes at most 30 eligible lab seeds out of 526 on this snapshot. It tries only the first two URLs, so appended team and alumni paths never run. Rotate by stable ID, follow real same-site people and alumni links first, and record checked IDs and failure reasons. A name hit can hide a different person, as the La Trobe case illustrates. Keep ambiguous matches for comparison of URLs, department, degrees and former employers. Reuse or restore an existing ID for the same person.

The gap mode counts institution mentions across degrees and postdocs and includes former appointments. Of 134 targets, 32 fall below five distinct people. Excluding emeritus and deceased appointments from current counts adds three, leaving 105 provisional targets. For example, MIT has 66 mentions from 54 people and two active roster entries. Check campus aliases first. “The University of Texas Medical Branch” appears empty while “The University of Texas Medical Branch at Galveston” has 14 active records. A training count is only a search priority. Also reconcile the blanket corporate and program officer exclusions in the guide's lead triage section with its sector-specific inclusion standard before screening.

### Proposed pilots within existing batch limits

| Priority | First comparison | Measure and decision |
| --- | --- | --- |
| 1 | Use the next degree passes on the remaining import values. Mix paired and unpaired years. | Record explicit support, contradiction, insufficient evidence and access failure separately. Require a source for every proposed change. |
| 2 | Compare 15 unconfirmed industry cases with a stored LinkedIn profile against 15 using other sources, matching employer where possible. | Count upgrades supported by a current employer, confirmed corrections and unresolved cases per reviewer hour. Keep unresolved records unconfirmed. |
| 3 | Compare 20 advisor cases with linked sites against 20 with only school and year, across comparable fields. | Count verified complete advisor lists and verified degree additions separately. Stop automatic acceptance on any wrong-person match. |
| 4 | Alternate matched directory and lab alumni searches in two fields, with 25 leads opened per channel and equal reviewer time. Skip recently covered sources. | Log source, attempted, readable, already listed, eligible, added, rejected and later merged. Compare surviving new IDs per hour after independent review and again after 30 days. Repeat before reallocating effort. |

Use [the project routing rules](AGENTS.md) for every result. Review the linked comments on closed Issues when picking up degree work. The pilots above are proposals. No schedule was created.
