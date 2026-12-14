# VietProfs manuscript notes

This file is the single working companion to `paper.tex`.
It collects reproducibility instructions, the current snapshot, the repository-claim audit, useful implementation evidence, and work still needed before publication.
The manuscript itself remains authoritative for prose and citations; `ROSTER_MAINTENANCE.md` remains authoritative for eligibility and evidence policy.

## Reproducing the snapshot

Run from the repository root:

```bash
npm run analyze > /tmp/vietprofs-roster-analysis.json
npm run figures
```

`scripts/analyze-roster.ts` reads `public/data.json` and imports the canonical `fieldOf`, `FIELDS`, and `countBy` implementations from `src/data.ts`.
Its field counts therefore match the site rather than approximating its taxonomy.
`npm run figures` rebuilds the site before capturing the fixed manuscript screenshots.
Regenerate the analysis, this file's snapshot values, figures, and the corresponding `paper.tex` claims together after any cited roster change.

## Current snapshot

Generated on 2026-12-14 from `public/data.json` (and `public/relationships.json`) with `npm run analyze`.

| Metric | Value | Caveat |
|---|---:|---|
| roster records | 5,512 | current maintained snapshot, not a census |
| sectors (Academia / Gov & Labs / Industry) | 4,772 / 379 / 361 | derived via `sectorOf` in `src/data.ts` |
| institutions | 1,596 | exact canonicalized roster strings |
| countries | 49 | current-country field |
| U.S. / international records | 3,224 / 2,288 | missing country defaults to U.S. in the app |
| broad fields | 17 | canonical rules plus explicit overrides |
| accepted tracks | 10 | across all three sectors |
| profile URLs | 5,512 | presence, not live HTTP validity |
| Scholar URLs | 1,267 | presence, not identity correctness |
| LinkedIn URLs | 1,299 | presence only |
| personal/lab websites | 1,103 | presence only |
| local portraits | 3,737 | verified local WebP assets |
| explicit PhD institutions / years / advisors | 3,664 / 2,502 / 364 | recorded evidence only; year range 1939--2026 |
| honors-bearing records | 311 | 582 eligible stored honors (185 career, 149 major, 113 fellow, 97 distinguished professorship, 38 academy) |
| diacritic Vietnamese names | 2,767 | 1,584 sourced (`vietnameseName`) + 1,183 inferred (`vietnameseNameInferred`) |
| protected direct-field records | 158 | entries with `directFields` |
| verified academic relationships | 401 | across 332 scholars in `public/relationships.json` (265 coauthor, 106 doctoral-advisor, 8 postdoc-mentor, 7 grant, 7 patent, 6 master's, 2 undergrad) |

Track counts are Tenure-line 2,894, Clinical 1,282, Research 516, Industry Research 359, Teaching 270, Emeritus 79, Government & Defense 47, Policy & Think Tank 31, Deceased 24, and Admin and Staff 10.
The largest exact institutional groups are Baylor College of Medicine (85), UC Irvine (83), UCLA (80), UT Southwestern Medical Center (61), Stanford University (59), UCSF (59), UC San Diego (54), Monash University (52), Loma Linda University (51), and USC (44).
Top countries are United States (3,224), Australia (507), France (396), United Kingdom (266), Canada (228), Japan (174), Germany (104), Taiwan (79), Singapore (64), and Norway (53).
Top U.S. states are California (898), Texas (422), New York (158), Massachusetts (133), Illinois (114), and Florida (107).

Conservative observations supported by the analysis include:

- Health Sciences (1,829), Business & Economics (754), Computer & Information Sciences (625), Engineering (624), and Mathematics (276) are the five largest broad fields.
- California and Texas contain 1,320 of the 3,224 U.S. records (41%). This is a roster observation, not evidence about population size, prestige, causation, or migration.
- Health Sciences accounts for 48% of U.S. entries and 13% of international entries, whereas Business & Economics (23% vs. 7%), Engineering (18% vs. 7%), and Computing (16% vs. 8%) hold higher shares internationally. Coverage and selection differences prevent population inference.
- Missingness is measurable: the education, portrait, and external-link counts above are coverage signals, not correctness claims.

Runtime facts should remain computed from roster fields and follow the stricter wording and sample rules in `ROSTER_MAINTENANCE.md`.
Do not preserve hand-written snapshot facts in the application.

## Repository claims and evidence

| Claim | Evidence | Status |
|---|---|---|
| The application is a static Vite site loading public JSON in the browser. | `README.md`, `src/data.ts`, `src/main.ts` | supported |
| Eligibility covers three sectors (Academia, Gov/Defense & Labs, Industry) and 10 tracks outside Vietnam. | `ROSTER_MAINTENANCE.md`, `src/data.ts` | supported |
| Names are discovery signals rather than identity proof. | `ROSTER_MAINTENANCE.md` | supported |
| Scheduled cloud routines open PRs/Issues and an independent nightly auditor re-verifies and merges them. | `TASKS/AUTOMATION.md`, `TASKS/AUDIT_ISSUES_PRS.md` | supported |
| The relationships routine commits verified relationship batches directly to `main`. | `AGENTS.md`, `TASKS/AUTOMATION.md` | supported |
| Runtime observations are recomputed from the current roster. | `src/data.ts`, `src/main.ts`, tests | supported |
| Profile pages, hubs, and manuscript figures are generated deterministically. | generation/capture scripts | supported |
| The system is completely autonomous. | review and uncertainty paths contradict this | do not claim |
| Recall, precision, token cost, and freshness are measured. | no controlled evaluation or telemetry | unsupported |

External scholarly claims must remain cited in `paper.tex` and `references.bib`.
Recheck repository claims against the current branch before submission because both code and roster continue to change.

## Historical implementation evidence

Representative public Git events used by the manuscript include:

- `2aa15c0`: merged duplicate University of Dayton records for Tam V. Nguyen.
- `9a4a171`: removed an entry under the inclusion policy.
- `ba71beb`: corrected a Teaching record to Clinical after appointment review.
- `c1f4380`: corrected an affiliation.
- `c0c0603` and `4212955`: repaired identity suffixes, a duplicate, and university names.
- `9b31b95`: recorded a bounded Taiwan sweep with no eligible additions.

These commits demonstrate maintenance operations, not independently reconstructed biographies.
Git history is a partial event record; it does not supply a complete candidate denominator, rejection taxonomy, or review-cost log.

## Evaluation and publication checklist

- Confirm authors, affiliations, snapshot date, publication status, and archival release/tag.
- Instrument candidate outcomes, rejection/defer reasons, review outcomes, change types, elapsed time, model/tool identity, token/API cost, and external-change-to-detection latency.
- Build a labeled evaluation set for eligibility, exclusion, identity resolution, and changed-page detection; report precision/recall and reviewer agreement.
- Decide whether prompts and agent transcripts can be published, with credentials and private contact data removed.
- Add evidence snapshots/hashes, stable event identifiers, and field-level provenance if stronger reproducibility is required.
- Confirm all named real-person cases and public source URLs immediately before submission.
