# Scholar Portrait Retrieval, Visual Auditing, and Quality Assurance (`fetch_portraits.md`)

> **Autonomous Goal Directive (`/goal TASKS/fetch_portraits.md`):**  
> When invoked as `/goal TASKS/fetch_portraits.md`, the agent MUST execute the full portrait discovery and auditing workflow batch by batch until every pending or unresolved entry in `maintenance/portrait-queue.json` has been processed (across runs; a scheduled run stops at its batch cap per `AGENTS.md`). Process in bounded 10-profile batches, perform thorough visual/image inspection, submit a GitHub PR (or Issue) for each batch that yields verified portraits, return to `main`, and **IMMEDIATELY PROCEED TO THE NEXT BATCH**.

---

## ⚡ Multi-Batch Loop & PR/Issue Submission Protocol

1. **Batching:** Keep going batch after batch in interactive runs; scheduled runs stop at the batch cap in `AGENTS.md`. Skip entries touched by an open portrait PR.
2. **Routing:** Follow the "Where each kind of change lands" table in `AGENTS.md` (portrait edits → PR; never commit directly to `main`).
3. **Bounded Batches, Newest First:** Work in bounded batches of **20–40 profiles per batch**, selected with `--next=40` (section 4): never-attempted entries first, newest roster id first, because recently added entries have freshly verified profile URLs. Review up to 25 `needs_review` candidates (`--review`) first, then `--next=40`, then `--refused=10` (entries whose photo was found but refused by the old 0.70 aspect gate). Don't use `--retry` on old unresolved entries in scheduled runs; the `links` rotation fills missing portraits from live official pages instead.
4. **Thorough Verification Per Candidate:** For every candidate, open the image and look at it, run the face check (`python3 scripts/portrait_faces.py`), check aspect ratio (0.60–1.55), and confirm single-person headshot identity before accepting.
5. **Per-Run PR Pipeline:** (commands in section 4)
   - Before the first batch, create one topic branch for the run: `git checkout -b maintenance/portraits-$(date -u +%Y%m%d)` (never reuse an old branch name).
   - After each 10-profile batch: validate (`npm run normalize && npm test && npm run build && git diff --check`) and commit it on that branch with `git add public/data.json public/updates.json public/portraits/ maintenance/portrait-provenance.json maintenance/portrait-queue.json` and message `fix(portraits): recover missing portraits (<first id>–<last id>)`.
   - Continue with the next batch on the same branch until the run's batch cap is reached.
   - Push (`git push -u origin HEAD`), open one PR for the run listing every batch, and return to `main`.
6. **Auditing & Merging Delegation:** Do NOT merge PRs yourself. The dedicated audit agent running `TASKS/AUDIT_ISSUES_PRS.md` will review, test, squash-merge, and delete PR branches.

---

## 1. Core Objective & Quality Standard

The goal is to acquire a high-confidence, individual human portrait headshot for every eligible faculty entry in `public/data.json`.

- **Quality Priority:** A missing portrait (`portrait: undefined`) is far better than an incorrect, hallucinated, low-quality, or non-person image.
- **Confidence Requirement:** Only commit portraits with `HIGH` or verified `MEDIUM` confidence. Never commit `LOW` confidence or unverified headshots.
- **Protected Fields:** If `portrait` or `portraitSource` is protected by `directFields`, automated maintenance must never replace or overwrite it without explicit owner instructions.

---

## 2. CRITICAL WARNING: Non-Person and Hallucinated Image Rejection

Automated web scraping and superficial web search frequently return non-person images. You MUST thoroughly inspect every candidate image before adding it to the repository.

### Strictly Prohibited Images (Rejection Rules)

1. **Default Silhouettes & Generic Avatars:** Neutral head outlines, grey user icons, default CMS avatar silhouettes.
2. **University Logos & Department Wordmarks:** Institutional crests, school seals, hospital badges, corporate logos.
3. **Campus Buildings, Facilities, & Scenery:** Photos of university halls, laboratory equipment, landscapes, or stock backgrounds.
4. **Group Photos & Uncropped Crowd Shots:** Lab group photos, panel discussions, or event photos where an individual scholar cannot be cleanly isolated into a headshot.
5. **Wrong-Person Headshots:** Headshots of co-authors, department chairs, administrative staff, or unrelated namesakes.
6. **Low-Resolution / Heavily Pixelated Thumbnails:** Images under 120×120px or with severe compression artifacts.

---

## 3. Image Inspection & Automated Validation Tools

Before adding or updating any portrait, run the face check and look at the image:

### A. Face Check (`scripts/portrait_faces.py`)
The face check runs OpenCV's YuNet detector and reports
`ok` (one dominant face), `multiple` (a group), `none` (no face: building, logo, scenery, chart),
or `tiny` (a person lost in a scene). `fetch-portraits.ts --apply` rejects anything but `ok`.
```bash
python3 -m pip install opencv-python-headless numpy && python3 -m pip install --force-reinstall --ignore-installed pillow   # once per environment (cloud: replaces the broken system Pillow)
python3 scripts/portrait_faces.py public/portraits/a.webp ...   # specific images
python3 scripts/portrait_faces.py --roster                      # every stored portrait (~15 s)
```
Locally, `PORTRAIT_PYTHON=/path/to/venv/bin/python` points the scripts at a Python that has OpenCV.
A non-`ok` verdict means "look at the image", not "delete": the detector can miss a real face
(profile view, heavy shadow), so confirm visually before removing a portrait.

### B. Removing a Wrong Portrait
Remove a confirmed non-human or wrong portrait by hand, only after looking at the image: delete the
file under `public/portraits/`, drop `portrait`/`portraitSource` from the entry (never on an
entry whose `directFields` protect them); `npm run normalize` stamps `lastUpdatedAt`. Aspect ratio alone is not
evidence — a ratio-only bulk purge once removed 103 valid headshots (#106).

### C. Visual Inspection Protocol
When processing portraits manually or reviewing automated candidates:
- Open the downloaded image with your image-capable file reader (e.g. Claude Code's Read tool) and look at it.
- Confirm the image displays a single, clearly identifiable human face matching the scholar's identity.
- Verify aspect ratio (width/height ratio must be between **0.60 and 1.55**; a 2:3 headshot (0.67) is fine, since cards crop with `object-fit: cover`).

---

## 4. Per-Batch Procedure

Run one batch at a time and stop at the first failing step; don't wrap this in a loop that
swallows errors.

```bash
git checkout main && git pull --ff-only
npx playwright install chromium                    # once per session: headless fallback for JavaScript-built pages and curl-blocked images
node scripts/fetch-portraits.ts --status         # preview the current queue and next pending IDs
node scripts/fetch-portraits.ts --status --sync  # save a full reconciliation when needed
node scripts/fetch-portraits.ts --next=10 --apply      # newest never-attempted 10; stores HIGH-confidence candidates
node scripts/fetch-portraits.ts --refused=10 --apply   # 10 entries whose photo was refused by the old size/aspect gate
node scripts/fetch-portraits.ts --ids=vp-0123,vp-0456 --apply   # specific entries (the links rotation uses this)
python3 scripts/portrait_faces.py $(git status --porcelain public/portraits | awk '{print $2}')   # every added image must be `ok`
```

When a stored page yields nothing live (down, under maintenance, or refusing us) even after
rendering, the script reads its Wayback Machine copy. Candidates from a snapshot are always
review-only: the ledger note gives the snapshot date, and you should look for a current photo on
the live page or a newer official source before accepting one. An image whose live URL fails is
also fetched from its archived copy, so the stored bytes still match `portraitSource`. Pass
`--no-wayback` to skip both lookups.

Run `node scripts/fetch-portraits.ts --sample` to preview the regression sample.
Without `--apply`, searches print the candidate page, image and outcome and leave
the evidence log, queue and roster alone. For an existing portrait, only a
successful `--replace --apply` updates its provenance. A blocked page or a
rejected replacement leaves the published source in place.

Targeted `--ids`, `--refused`, `--sample` and `--store` runs keep unrelated queue rows unchanged.
A full sync restores missing batch numbers, drops retired IDs and adds missing portraits.
It preserves existing batch numbers and retry status.

Then open every portrait this batch added (`git status --porcelain public/portraits/`) and look at
it against the section 2 rejection rules. For any that fail, remove that entry's `portrait` and
`portraitSource` from `public/data.json`, delete the image file, and mark the entry `not_found` in
`maintenance/portrait-provenance.json` with the rejection reason. The queue sync then re-queues it
as `unresolved`, so the next run doesn't fetch the same image again. (`maintenance/portrait-queue.json`
lists only the work left: `{ id, batch, status, note? }` for pending and unresolved entries.)
Only then:

```bash
npm run normalize && npm test && npm run build && git diff --check
git checkout -b maintenance/portraits-$(date -u +%Y%m%d)   # first batch only; later batches stay on it
git add public/data.json public/updates.json public/portraits/ maintenance/portrait-provenance.json maintenance/portrait-queue.json
git commit -m "fix(portraits): recover missing portraits (<first id>–<last id>)"
git push -u origin HEAD                             # after the run's last batch
# open the PR (gh pr create, or the GitHub MCP tools in cloud sessions), then:
git checkout main
```

**Review the MEDIUM candidates too** (up to 10 per run, before the `--next` batches). The script
stores only HIGH candidates by itself; a MEDIUM one (the photo sits by the person's name on their
page, but the image URL doesn't carry the name) is logged as `needs_review` and stays missing until
someone looks at it. Until 2026-10-14 nobody did, so most found photos were never stored.

```bash
node scripts/fetch-portraits.ts --review        # needs_review candidates still missing a portrait
```

A URL in a query string can be a tracking referrer. The scanner ignores
known beacons, sharing widgets, Profiles RNS expand and collapse controls,
and common stock avatars. The same exclusions apply to saved candidates in
`--review` and `--store`. When a review entry points at a control, return to
the person’s profile or affiliated hospital page to look for a labeled image.
The scanner recognizes names in image filenames, labels and
individual photo endpoints. A shared lab directory alone cannot identify a
person. If the filename and an explicit portrait label disagree, check the
person's card and a second named source before accepting a `conflicting_label`
candidate. Image optimizers can supply a nested image filename. A social preview alone
(`social_preview`) requires manual review. A generic `profile_markup` lead
must be the only candidate on its page. For directories, check the individual
profile and the image label on that person's card, including the original
language if the English page lacks a label.

For each one, reject it on sight if the URL is a logo, a default or placeholder avatar, or another
person's name. Otherwise open `pageUrl` and confirm the image is the one beside this person's
name: the caption or alt text that names them, not a neighboring card, a lab banner, or the page's
og:image. Then store the accepted ids together:

```bash
node scripts/fetch-portraits.ts --store=vp-0001,vp-0002   # size, aspect, and face checks still apply
```

Open every stored image with the Read tool, as for a batch. A rejected candidate stays
`needs_review`; mark it `not_found` in `maintenance/portrait-provenance.json` with the reason, so
`--review` stops listing it.

If the batch added nothing, still commit the ledger/queue updates on the same kind of branch: they
mark those entries attempted, so the next run moves on instead of repeating them. When a run does more
than one batch, stay on the first batch's branch: run the next `--next=10` there (the queue now
marks the first ten attempted, so it picks the following ten), commit it as a second commit, and
open one PR for the run listing every batch.
