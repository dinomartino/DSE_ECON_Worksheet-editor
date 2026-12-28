# Past paper bank 歷屆試題庫 (k-0443, k-0444, k-0447)

Status: step B (k-0443) and step C (k-0444) built, 2026-11-16, on `develop` (not released). Long questions: format and reading built
2026-12-05 on `develop`; published since 2026-12-08 (§ Long questions). Plan: k-0441 `PLAN.md` § 15
(the past-paper bank's own session), approved by the user with the data in a separate public repo,
questions and official answers only (u-58jj). The user then asked for it to be **a bank of
its own, not mixed into the 題庫** (u-xpin).

## What it is

A second question bank beside the teacher's own: HKCEE, HKALE and HKDSE MC questions with
answers, by topic, English and 中文 in one record. Read-only. It is not stored in the
teacher's documents and never counts as one; questions taken from it are ordinary copies.

## Where it sits

- **Start screen → Library**: a row of its own, *Past paper bank 歷屆試題庫*, under *Question
  bank 題庫*. It opens its own screen (view `pastpapers`): topics down the left, the topic's
  questions as they print (Student version, an Answer chip), search (this topic, or every
  topic by the list's search index), Exam chips (HKCEE / HKALE / HKDSE), Years, Paper (one
  paper of every topic, in question order: "HKDSE 2016 Paper 1"), the paper language
  (EN / 中文), and a tray of picks: Add to → New
  worksheet / New Paper 1 / one of your papers, or Copy to my question bank.
- **Names are paper words** (user u-cs6l): topic names, paper names, question sources and the
  search cards follow the question language (the screen's EN / 中文; the open document's mode in
  the 題庫 tab, both names for a bilingual paper's topic list), never the interface language,
  as curriculum names do (SYSTEM_ARCHITECTURE § Curriculum names are paper-side). One helper,
  `src/pastpapers/pack.ts:packName`. Proof: `scripts/pastpaper-language-verify.mjs`.
- **Tables sized to their words** (user u-zhww): the export leaves every table without a width,
  which the editor reads as the whole column. The loader (`src/pastpapers/pack.ts:withFittedTables`,
  through `src/model/tableFit.ts:fitTableToContent`) stores a width from the words (both
  languages, typed tabs to the 0.5 in grid), centres a narrower stem or passage table, keeps an
  option's table in its half of a two-by-two grid (≤ 0.9), centres figures and a short heading
  row, and sizes for the narrower of the bank's page and a new paper's. A stored width (export or
  teacher) is kept. The table bar's Fit to content / Full width reuse it
  (`src/model/tableFit.ts:refitTable`).
- **Editor → 題庫 tab**: a switch at its top, *My bank* / *Past papers*. Past papers lists a
  topic's questions with Insert (after the insert anchor; one ⌘Z; the review bar) and
  marks those already in the paper. The switch is not drawn when the bank is off.

- **By topic / By year** (k-0497, user u-nlb5): a switch at the top of the screen's left column
  and of the 題庫 tab's Past papers side. By year lists the exams (HKDSE, then HKCEE, then HKALE),
  each year newest first (HKDSE 2026 … 2012, then the Practice and Sample papers), with the paper
  and question count; a year opens to its questions in paper, then question-number order. A year
  with more than one paper (HKALE) lists its papers under it, to narrow to one, and the questions
  get a heading at each paper. Built only from the source tags of the list's search index
  (`src/pastpapers/years.ts`), so the list needs no topic downloaded; each question downloads its
  topic when scrolled to, as a search of every topic does. Without an index (an older export) only
  the years of opened topics are listed, with a Download every year button. Exam chips and Years
  narrow the list (the open year follows when they drop it); the Paper filter is hidden (the list
  is it); search is This year / Every year (every year in year order). Keyboard: ↑ ↓ the year
  above or below, Home / End, → ← a year's papers. The view is remembered on this computer
  (`view` in `econgen.settings.pastPapers`), the open year for the session; going to By year opens
  the paper the Paper filter had chosen. Picks of one paper across topics make a new worksheet
  named after the paper ("HKDSE 2019 Paper 1"). The tab has a year picker instead of the list.
  Proof: `src/pastpapers/years.test.ts`, `scripts/pastpaper-years-verify.mjs` (EN and 中, live bank).

The user's "the top part" was read as these two tops: the Library's list of banks, and the
top of the 題庫 tab. A fourth sidebar tab was the alternative (the 400 px sidebar holds three).

## Data, and the switches

Static files from one address (`src/pastpapers/config.ts:BUILT_IN_SOURCE`):
`manifest.json` (the list) and `topics/<id>.json` (one editor `kind: 'bank'` document per
topic). Read on demand: the list when the bank is opened, a topic when it is opened.

- Kept in IndexedDB `econ-pastpaper-bank` (web and desktop), not in the ~5 MB of document
  storage and not in backups. A topic is read from there while its `sha256` matches the
  list's; the list is checked at every opening (through `latest.json` since k-0447, below),
  and the kept copy is used offline.
- Off for everyone at their next opening: `"enabled": false` in `manifest.json` (it also
  drops every kept topic of that source). Gone from a build: `BUILT_IN_SOURCE = ''`.
  Per computer: Settings → Past paper bank → Built-in / Off / Another address (https; http
  only on localhost; or a path on the app's origin). Remove downloads is there too.
- The desktop app needs no permission for it: the webview's own fetch, as the AI requests
  (the desktop CSP allows `connect-src https:`; no Tauri plugin). The download is a GET with no credentials and no body.
- **The public data repo is live** (2026-11-17, u-qbmp):
  `https://raw.githubusercontent.com/dinomartino/dse-econ-question-bank/main/` (`BUILT_IN_SOURCE`).
  Its manifest names no format; question ids start `pp-`, root ids `pp:`. This repo is public
  too: the exporter's private names never appear here (u-qbmp).

## Hosting and caching (k-0447)

The user's question (u-1vja): GitHub limits with many teachers. Plan and measurements:
the k-0447-bank-caching notes (outside the repo); accepted as recommended (u-mzws): topic files from
jsDelivr pinned to a commit, a tiny `latest.json` on GitHub, topics kept by fingerprint,
GitHub at the commit as the fallback, offline for opened topics; one extra commit per publish
and jsDelivr seeing teachers' IP addresses are accepted.

**How the editor reads a GitHub repo** (`BUILT_IN_SOURCE`, or any other address of the form
`https://raw.githubusercontent.com/<owner>/<repo>/<branch>/`; `config.ts:gitHubSource`):

1. `latest.json` from GitHub raw on the branch, revalidated at every opening (usually
   "304 unchanged": the only request that reaches GitHub).
2. It names the commit whose list is kept → nothing else is downloaded.
3. A new commit → its `manifest.json` once from `https://cdn.jsdelivr.net/gh/<repo>@<commit>/`,
   else `https://raw.githubusercontent.com/<repo>/<commit>/` (`config.ts:pinnedSource`). Topics
   come from the same two, in that order, when opened. A file at a commit never changes, so
   jsDelivr and the browser keep it for a year (`immutable`, measured).
4. Topics are kept under the bank's own address and the file's name (`<branch base>|topics/x.json`),
   never the commit's or the mirror's, and checked by `sha256`: a publish re-downloads only the
   topics whose fingerprint changed. The copies kept before k-0447 stay valid.
5. GitHub can't be reached (no connection, or it throttles the school's address: 429) → the
   kept list, with the topics at its commit; with nothing kept, jsDelivr's copy of
   `latest.json` (`…@<branch>/latest.json`, up to 12 h old), never preferred over a kept list.
6. **No `latest.json` (404), or one this build can't read** → the branch, exactly as before
   k-0447 (`<base>manifest.json` fresh, topics from the branch). This is today's published repo:
   the editor keeps working with it until the publish step below lands (proof: step 0 of
   `scripts/pastpaper-cache-verify.mjs`). It costs one 404 per opening until then.
7. The web build asks the browser once to keep the store (`navigator.storage.persist()`,
   `bank.ts:keepDownloads`; Firefox may ask the teacher). Safari can still clear it after 7
   days unused; the desktop app is not affected.

Another address that is not a GitHub repo root (a local export, `/pastpaper-bank/`) is read
as before: `manifest.json` fresh, files beside it; it never asks for `latest.json`.

Settings → Past paper bank → Built-in says: "Downloaded from jsDelivr, a public service that
mirrors dinomartino/dse-econ-question-bank on GitHub, and from GitHub itself. Like any
website, both see your computer's IP address."

Measured in Chrome against the live bank (`scripts/pastpaper-cache-verify.mjs`, live commit
`96d99386`, `latest.json` served by the script, the publish simulated): first visit = `latest.json`
+ the list and opened topics from jsDelivr at the commit; second visit = `latest.json` only; a
publish changing one topic = `latest.json` + the new list + that topic; jsDelivr down = the same
files from GitHub raw at the commit; no connection = opened topics show, others say they can't
be downloaded; no `latest.json` = the branch.

### `latest.json`: what the export side must do (the private exporter; not built in this repo)

**The file.** At the root of the public repo, on `main`, beside `manifest.json`. UTF-8, no BOM,
one line and a newline:

```json
{"version":1,"commit":"<40 lower-case hex>","enabled":true,"published":"2026-11-20T09:15:00Z"}
```

- `version`: `1`. A different version is ignored by this build (it reads the branch), so a
  change of meaning bumps it; a new optional key does not.
- `commit`: the **full** id of the commit that holds the `manifest.json` and `topics/` being
  published (the *data commit*). Never a short id, a branch or a tag.
- `enabled`: `true`. `false` is the off switch: `{"version":1,"enabled":false}` (no commit
  needed) turns the bank off at every teacher's next opening and drops what their computer
  kept. A takedown also sets `"enabled": false` in `manifest.json` on `main`, for the branch
  fallback.
- `published`: when, ISO 8601 UTC. Informational; the editor does not compare it.
- Nothing else in it (the editor ignores unknown keys; keep it tiny).

**The exporter** must:

1. Keep writing `manifest.json` and `topics/<id>.json` exactly as now, with a `sha256` (hex of
   the file's exact UTF-8 bytes) and `bytes` on **every** topic row: the fingerprint is what
   lets a publish re-download only changed topics (a row without one re-downloads at every
   publish). Deterministic output stays required (same bank → same bytes).
2. Never put `latest.json` in the export folder: the export cannot know the data commit.
3. Offer the writer, so the publish step does not hand-type JSON: e.g. `<exporter> latest-json --commit <sha> --out <public clone>/latest.json` (and `--disabled` for the
   off switch), which refuses anything but 40 lower-case hex, writes the bytes above, and
   checks in the public clone that `git cat-file -e <sha>:manifest.json` succeeds and that
   every topic row of that manifest has a `sha256`. The exact command name is the exporter's call;
   the bytes and checks are not.
4. Keep every topic file under 20 MB (jsDelivr's per-file limit; the largest today is 6.2 MB).
   A larger file still works through the GitHub fallback, but loses the mirror.

**The publish step on the publisher's machine** (the k-0441-question-bank notes (outside the repo), steps 10–11)
must become:

1. Step 10 as now: copy `manifest.json` and `topics/` into the clean clone, check the diff,
   commit them (the data commit; same neutral author, same message rules). `latest.json`
   must **not** be in this commit.
2. Then, still in step 10: `DATA=$(git rev-parse HEAD)`; write `latest.json` naming `$DATA`
   (the exporter's writer); `git add latest.json`; `git commit -m "Publish: latest.json
   names <first 8 of $DATA>"`. Proof: `git show --stat HEAD` lists `latest.json` only, and
   `git show HEAD~1 --stat` is the data commit. The proof line in step 10 that "only
   `manifest.json` and `topics/` change" applies to the data commit; the second commit
   changes `latest.json` only.
3. Step 11: show both commits (`git log -2 --stat --format='%h %an <%ae> %s'`) and wait for
   the OK; then **one** `git push origin main` sends both (no force, no tags, as now). If the
   push is rejected: stop; never rebase or amend (that would orphan the commit `latest.json`
   names).
4. After the push, three checks (GitHub's cache can lag up to 5 min; try again once):
   ```
   curl -sL https://raw.githubusercontent.com/dinomartino/dse-econ-question-bank/main/latest.json   # names $DATA
   curl -sL https://cdn.jsdelivr.net/gh/dinomartino/dse-econ-question-bank@$DATA/manifest.json | shasum -a 256
   shasum -a 256 "$PUBLIC/manifest.json"                                                              # the same hash
   ```
   No jsDelivr purge is needed: an address with a commit id is new by construction.
5. A takedown: write `latest.json` with `--disabled`, set `"enabled": false` in
   `manifest.json`, commit both together, OK, push.

**Live since 2026-11-17 (u-k7hq):** data repo `main` 8272b9c, `latest.json` naming
`ce84ba12` (the syllabus manifest). `node scripts/pastpaper-cache-verify.mjs <out> --live`
passed 17/17 against it, nothing supplied: first visit (GitHub `latest.json`, then the list and
topics from jsDelivr at `ce84ba1`), second visit (`latest.json` only), GitHub down with a kept
list (no jsDelivr `latest.json`; a new topic from jsDelivr), GitHub down with nothing kept
(jsDelivr's `latest.json`), jsDelivr down (GitHub raw at the commit), no connection, A–J parts;
`scripts/pastpaper-topics-verify.mjs` all passed with no `--codes`.

The first `latest.json` can come with k-0448's syllabus republish: data commit (manifest gains
`syllabus`), then the `latest.json` commit naming it.

## Copies

Every way out copies (`copyQuestion`): fresh ids, `lineage.rootId` kept (`pp:CE2011/P2/Q8`),
so "Already in this paper" and the teacher's bank see two copies as one question. A shared
stimulus goes in once, in front of its questions, with `span` = how many came along; its
range is derived by the paper, as every stimulus's is (`src/library/stimuli.ts`).

Copy to my question bank (k-0444) keeps the passage too: in the teacher's bank document,
right before the copies it serves, with their count as its span. And the 題庫's own Insert
brings a passage with any question it serves in its document, a bank or a paper
(`loadBankCopies` reads `stimuliServing`; `commitBankCopies` plans one copy per group). A
question inserted alone gets the passage with span 1; inserting its partner later brings a
second copy of the passage (nothing links two copies of one passage).

No change to the stored document shape for copies: a copy is an ordinary MCQ (and stimulus).

**Show source (year + question no.)** (user u-w7gs, 2026-11-18): a box in the tray and in the
editor's Past papers tab. Every bank question already carries its source as `provenance`
("HKDSE 2019 Paper 1 Q12" / "香港中學文憑考試 2019 卷一 第 12 題"), which until now printed only in
the teacher's copy and the answer key. With the box ticked, a paper that gets its first sourced
questions turns on `Worksheet.showQuestionSources` in the same commit (one ⌘Z), and each
question prints its source in brackets on its own line above the question, at the number's left edge (`render/questionSource.ts`; at the right of the numbered line until u-tchj).
After that the paper's own switch rules (Setup → Page), so adding more never flips a paper; in the
tab the box then reads "Show sources on this paper" and is that switch. The choice is remembered
in `econgen.settings.pastPapers` (`showSources`), off by default. One optional paper field, in
`KNOWN_KEYS`; no schema bump; nothing stored on the copies.

**Source format** (user u-z6ft, 2026-11-19): beside the box, a picker (`SourceFormatSelect`):
Full "(HKDSE 2019 Paper 1 Q12)" (default), Short "(DSE2019/P1/Q12)", Short Roman
"(DSE2019/I/Q12)". Short labels are the bank's own tag shape, one string on both language
sides (so a bilingual paper prints it once): CE / AL / DSE, a year or SP / PP / SP2025, `P<n>` or a
Roman numeral, `Q<n>`. They are read off the printed `provenance` (`questionSource.ts:sourceParts`,
English side first, then Chinese), never off `tags`, so a source the teacher rewrote in their own
words prints in full. Stored per paper as `Worksheet.questionSourceFormat` only when not full
(`KNOWN_KEYS`, no schema bump); remembered as `sourceFormat` in `econgen.settings.pastPapers`.
The bank sets it with the switch in the insert's commit (`actions.ts:sourcesPatch`); after
that Setup → Page and the tab's picker are the paper's. Position and the own-line rule are
unchanged.

## Questions whose options are pictures (k-0444)

The editor already had the shape: an MC option may carry blocks (`McqOption.blocks`), and
with `optionLayout: 'columns2'` they print as a grid, two per row, each letter (and caption)
directly above its own figure: A B, then C D (`registry/mcq.ts`, an `optionRow` per row, a
borderless layout table in Word). k-0444 adds:

- The loader gives `columns2` to a question whose every option holds a picture, diagram or
  table and which sets no layout (`pack.ts:withPictureGrid`), so the trial export prints right.
- A figure wider than its half of the page prints at the cell's width (height in proportion;
  the stored size is untouched), and a table option takes at most 90% of its cell, so two
  tables never read as one.
- The whole question stays on one page: an MC is kept whole by the page flow, and the `.docx`
  breaks its pages where the preview's sheets do (`joinWithPageBreaks`), so Word draws the
  same pages.
- The Chinese picture prints in 中文 in options as in the stem, and now in a table cell too
  (`CellImage.srcZh`, nested, additive).
- A table may draw no lines at all (`TableBorders` `none`, additive: an older build draws it
  ruled): the placing grid for diagrams numbered (1) to (4). Also offered in the table's
  context bar ("No lines" / 無框線).

Checked on the 17 picture-option questions of the trial export (preview, the editor, the
`.docx` of the real Export dialog in English and 中文, drawn by LibreOffice) and on two
synthetic questions for the variants not yet exported (numbered diagrams, table options).
Not opened in real Word.

## The web build's 5 MB (k-0444)

A browser keeps about 5 MB (5 Mi UTF-16 units) for all of a site's documents; pictures are
stored inside documents. `src/storage/webQuota.ts` measures it (web only; desktop saves files).
The toolbar's save status says "Storage nearly full" once a save leaves it 80% full; the Past
paper bank's tray says how full the picks would make it, and refuses Add and Copy to my
question bank when they would not fit.

## What the editor needs from the export

The loader is tolerant (unknown fields ignored, a bad entry drops only itself, a question
of a type this build does not know is left out and counted), so the export may change.
What it reads:

1. `manifest.json`: `topics[]` with `id` and `file` (relative, inside the source). Optional:
   `title {en, zh}`, `syllabusOrder`, `questions`, `bytes`, `sha256` (hex of the file's UTF-8
   bytes), `enabled`, `questions` total, optional `format: "question-bank-pack"` (the published bank names none).
   **`syllabus`** (k-0446): per topic, the editor's topic codes it covers (`["C.ped", "C.pes"]`,
   `["G"]`; `src/model/topics.ts`), the same codes the export already stamps on the topic's
   questions. The picker groups topics under the part of the first code it knows (A to J,
   EL1/EL2; names from `model/topics.ts`, never from the bank), inside a part in the list's
   order; topics without a known code go last under "Other topics"; a list where no topic
   names one is listed flat, as before (`src/pastpapers/groups.ts`). **Requested change:**
   the exporter writes it from the same table it tags questions with.
2. Each topic file opens in the editor's loader (`migrate`) as a document.
3. Per question: a tag `CE2011/P2/Q8` (`(CE|AL|DSE)(year|SP|PP|SP2025)/P<n>/Q<n>`; `SP2025` = HKEAA's Sample Paper (2025), for the exam from 2028, k-1149) for the filters and
   the printed number; `provenance {en, zh}` for the source line; a stable `lineage.rootId`.
4. A shared stimulus: a `stimulus` layout element directly before its questions in `flow`.
   **Requested change:** export its lead sentence as the stimulus's `prefix`/`suffix` without
   the numbers (and `span`), since the editor prints "Questions N and M" itself. Until then the
   loader lifts it (`src/pastpapers/pack.ts:liftStimulusLead`) only when both languages name
   exactly the questions that follow (23 of the trial export's 26 stimuli); the other 3 print
   their sentence as exported, beside the editor's.
5. **Questions whose options are pictures** (the bank's `picture-options`): export them as
   `type: "mcq"`, as the trial export already does, plus `"optionLayout": "columns2"`
   (add it to the exporter's allowed keys). Per variant:
   - **Four pictures A to D**: each option `{ id, text, blocks: [image] }`; `text` is the
     caption under the letter ("Chilled chicken"), or empty `{ "en": [], "zh": [] }`.
     Each image ≤ 302 px wide (half the 621 px column less 8 px), with `srcZh` when the
     Chinese picture differs. The editor prints a wider one at that width.
   - **Diagrams numbered (1) to (4), options A to D are combinations**: the stem holds, after
     its question paragraph, one table `{ kind: "table", borders: "none", rows: [two rows of
     two cells] }`; each cell `{ id, text: "(1)" in both languages, align: "center",
     vAlign: "top", image: { src, srcZh?, widthPx ≤ 290, heightPx, altText } }`. The options
     are ordinary text ("(1) and (2) only"); `statements` stays absent. A build before k-0444
     draws that table with lines and the English picture in 中文.
     The editor prints each "(n)" at its picture's upper-left corner, as on the papers, whatever
     the cell's `align` (k-0555: `TableNodeCell.labelAtImage`, `src/render/figureLabel.ts`); a
     build before k-0555 centres it, as the export's `align: "center"` says.
   - **Four tables as options**: each option `{ id, text: empty, blocks: [table] }`, the table
     as any other (no picture inside a cell of it).
   An unknown `type` still works as before: older builds leave it out and count it.
6. **The search index** (k-0444, below).
7. **Long questions**, optionally: an `lq` block in `manifest.json` and files under `lq/`
   (§ Long questions below). Their marks and marking schemes are HKEAA's official ones only.

## The search index (k-0444)

A `search` block in `manifest.json`, so a search across the bank needs no topic downloaded:
the screen lists what matches from it at once, and each question's topic downloads only
when its card is scrolled to. Without it (an older export) "Every topic" offers to download
the whole bank once, as before. Reference implementation: `scripts/pastpaper-index.mjs`
(`node scripts/pastpaper-index.mjs <pack> <out>`), which made the trial pack's.

```json
"search": {
  "version": 1,
  "questions": [
    { "topic": "quantity-theory-of-money", "source": "DSE2016/P1/Q34",
      "en": "According to the classical quantity theory of money, which of the following diagrams …",
      "zh": "根據古典貨幣數量理論，當每年的貨幣供應以一固定的百分率增長時，下列哪幅圖是正確的？",
      "pictures": 4 }
  ]
}
```

- One row per question of every topic file. `topic` is the topic's `id`; `source` its source
  tag (the key that finds it in the topic file; one row per tag).
- `en` / `zh`: the question's plain words in reading order: its shared passage (when it has
  one), the stem (paragraphs, table cells, captions, source labels), the statements, the
  options (text, then any text in their blocks). Runs joined, formatting dropped, whitespace
  collapsed to single spaces. No answer, no explanation.
- `pictures`: pictures in the question and its passage; omitted when none.
- `version: 1`. A later version is ignored by this build (it falls back to downloading), so
  a change of meaning bumps it; a new optional field does not.
- The editor matches every typed word against both languages, the source tag and the source
  line it builds from the tag ("HKDSE 2016 Paper 1 Q34", "香港中學文憑考試 2016 卷一 第 34
  題"), so those need not be repeated in `en` / `zh`.
- Size on the trial pack: 1,741 rows, the list 1.24 MB (338 kB compressed, as GitHub serves
  it), against 34 MB for the topics. Kept on the computer with the list.

## Arrange 編排 (k-0556)

The teacher's own order of the bank (users u-dqw8 + u-o86n): the screen's third view lists
every question by syllabus part and bank topic, off the list's search index, each with its
source in the editor's Short form (DSE2024/P1/Q38, `pack.ts:shortSourceLabel`); its papers print sources Short. The teacher reorders inside a topic, moves questions between topics (drag, Alt + ↑ ↓,
Move to…), ticks a part or topic whole, and makes a worksheet from a part, a topic or the
ticked set in that order: copies from several topics get a heading per topic (the teacher's
topic, in the teacher's order), and sources print Short only when Arrange's own Show source
tick (off each visit; in the bottom bar just before Add to / New worksheet, and shown there with
nothing ticked so a part's or topic's own button follows it, k-0566 u-ttj3) is on. Arrange is in the editor's 題庫 tab too (u-jwar): the same order and ticks, Add into the open
paper, New worksheet opens a new one. The order is a view only: kept per bank address in localStorage
(`econgen.pastPaperArrange.v1`, only the topics changed, by source tag), never in a document,
a backup or the bank. A later publish's new questions go to the end of their own topic; a
question or topic the bank drops leaves the lists. Code: `src/pastpapers/arrange.ts`,
`src/components/pastpapers/PastPaperArrange.tsx`.

## Long questions (format v1; editor reading built, published)

Long questions (Paper 2, and HKCEE Paper 1) go into the same pack, beside MC, without
changing a byte of MC. Status: the format below and the editor's reading of it are built on
`develop` and tested on a made-up pack (`src/test/pastpaper-lq/`). The exporter writes LQ, and
the public pack has carried them since 2026-12-08 (564 excerpts in 50 topics at its README's
count then). ✦ Draft an LQ (k-0797) reads them as models for an AI-written question in a teacher's
own paper; it never writes anything back, so an AI-written scheme can never reach the pack.

### Marks and marking schemes are HKEAA's official ones, and only those

A long question in the public pack carries **the marks printed on the paper and the official
HKEAA marking scheme, and nothing else**:

- the marks of every part, sub-part and question are the ones the paper prints;
- the scheme's points, their marks and their rules (`n@`, any N, first N only, `max: N`, `/`,
  OR, levels, EC) are HKEAA's, read from the official marking scheme;
- never a teacher's, a class's, a tutor's or any app's own answers or marking (no class notes,
  no model answers written elsewhere, no AI-written scheme);
- nothing is "fixed": where HKEAA's points add up to more or less than the printed marks, the
  pack keeps both as they are, and the editor shows its usual mismatch warning on the teacher's
  copy. The export never adds a `max` or changes a mark.

An exporter that cannot match a question to its official scheme leaves the question out, or
(when the scheme exists but cannot be read into points) gives its official wording as `answer`
text, line for line; it never substitutes other answers.

### Principles

1. **One IR.** An LQ topic file is an editor document (`kind: "bank"`) that the editor's own
   loader (`migrate`) opens, exactly as an MC topic file. The pack invents no LQ JSON of its
   own: a long question is the editor's `structured` question, its scheme the editor's
   `MarkScheme` (`src/model/markSchemeTypes.ts`).
2. **Released builds never see LQ.** Every released build already accepts `structured` as a
   known type, so LQ mixed into `topics[]` would show there under MC topic names with no answer,
   and their search would drop rows. A separate `lq` block keeps them out (§ Backward
   compatibility below).
3. **The pack shows what the public by-topic booklets show.** Per topic, the same excerpts, in
   source-tag order (HKCEE by year, then HKDSE Practice and Sample papers, then HKDSE by year),
   with the official scheme.
4. **Derived stays derived.** Part letters, totals and "(n marks)" lines come from the editor
   (`src/model/numbering.ts`, `src/model/marks.ts`, `src/model/markScheme.ts`). The export
   stores leaf marks and scheme rules only.

### `manifest.json`: the `lq` block

```json
{
  "version": 1, "enabled": true, "order": "year", "editorSchemaVersion": 1,
  "topics": [ … MC rows, unchanged … ],
  "questions": 1759,
  "search": { … the MC index, unchanged … },

  "lq": {
    "version": 1,
    "editorSchemaVersion": 4,
    "questions": 933,
    "topics": [
      { "id": "opportunity-cost", "title": { "en": "Opportunity Cost", "zh": "機會成本" },
        "syllabusOrder": 3, "syllabus": ["A.scarcity"], "questions": 22,
        "file": "lq/opportunity-cost.json", "bytes": 412883, "sha256": "…64 hex…" }
    ],
    "search": { "version": 1, "questions": [ … see the LQ search index … ] }
  }
}
```

- **Rows have the MC rows' shape** and are read by the same code
  (`src/pastpapers/pack.ts:parseLq`, sharing the MC row reader).
- **`file` lives under `lq/`**, so it never collides with an MC file; jsDelivr and GitHub paths
  work unchanged, and the download cache keeps both (keys are the file's path).
- **Topic ids:** a topic that is also an MC topic uses the MC id (`opportunity-cost`), so the
  editor offers MC | LQ inside one topic. An LQ-only topic has its own id (`elective-1`,
  `elective-2`). `syllabus` is required for LQ topics, in the editor's codes
  (`src/model/topics.ts`; electives `EL1` / `EL2`), so the A–J grouping works. In memory the
  editor prefixes LQ topic ids with `lq:` (`src/pastpapers/pack.ts:LQ_TOPIC_PREFIX`), so an MC
  topic and its LQ namesake never meet in the picker, the download store or a pick.
- **Counts:** `lq.questions` counts excerpts. The top-level `questions` stays the MC count,
  which released builds print.
- **The off switch:** `lq.enabled: false` hides LQ only. The top-level `enabled: false` and a
  disabled `latest.json` still turn off everything.
- **Version:** `lq.version: 1`. A build that finds a later version ignores the `lq` block and
  keeps MC, as for `search.version`.

### An LQ topic file

`lq/<id>.json` is an editor document like `topics/<id>.json`:

- `schemaVersion: 4`, since answer tables and diagrams use v4 shapes (`MarkPoint.blocks`,
  `answerBlocks`). Only builds that read the `lq` block open these files, all v4 or later. A
  teacher's paper becomes v4 only when a copy brings a v4 shape.
- `questions`: the excerpts, `type: "structured"`.
- `flow`: one `{ "type": "question" }` per excerpt, in public order. No `stimulus` layout
  elements: a Paper 2 question's shared data belongs to that one question.
- `id`: `pp-lq-<topic id>`. Title, fonts and page setup as in the MC files.

### One excerpt

An excerpt is a question's stem plus **only the parts filed under that topic**, as the public
booklets print them. One question's parts often sit in several topics, so the same question
appears in several topic files, with different parts.

| Field | Rule |
|---|---|
| `id` | `pp-<EXAM><WHEN>_P<n>_Q<n>`, then `_<parts>` when the excerpt is not the whole question: `pp-DSE2090_P2_Q4_a`, two parts `…_Q4_b_c`, a sub-part `…_Q5_bii` (letter, then the sub-part's numeral). Unique across the LQ pack. The editor reads the excerpt's parts off this suffix (`src/pastpapers/pack.ts:excerptParts`) and keeps them only when each names a part the question holds by root id. |
| `type` | `"structured"` |
| `blocks` | The question's stem as printed: paragraphs, tables (`borders` as on the paper), pictures, `source` panels. **Always carried, even when a booklet left it out.** |
| `parts[]` | Only the parts this topic takes, in paper order. A part whose sub-parts are split across topics keeps its lead line and only the sub-parts taken. |
| `parts[].blocksBefore` | A lead-in that revises the scenario ("Suppose the government now…"). An excerpt that starts after a lead-in the paper printed earlier carries that lead-in before its first part. |
| `marks` | On the leaf, **as the paper prints it**. A label a group shares ("(4 marks)" under (i)–(ii)) goes on the part, with none on the sub-parts (`src/model/marks.ts:partMarks` reads this). A question with no parts carries its own `marks`. |
| Third level `(I)(II)` | HKCEE only. Folded into the sub-part: hanging paragraphs "(I) …" / "(II) …" in its `blocks`, the marks label on the sub-part, the scheme's groups headed "(I)" and "(II)". Every word and mark is kept; only the separate "(n marks)" of (I) and (II) is not. |
| `scheme` | Per leaf, the **official** scheme: on the sub-part, the part, or the question when it has no parts (next section). |
| `answer` | Absent, except as the official scheme's text when it cannot be read into points. |
| `answerSpace`, `answerGraph` | Absent: writing room is the teacher's paper's decision on insert. |
| `tags` | The source tag `DSE2090/P2/Q4` (the question, never the part), as MC. Topic codes go **per part** (`parts[].tags`, `subParts[].tags`; `src/model/tagSlots.ts`). |
| `provenance` | `{en: "HKDSE 2090 Paper 2 Q4(a)", zh: "香港中學文憑考試 2090 卷二 第 4(a) 題"}`. A whole question has no part suffix. Several parts: "Q4(b), (c)" / "第 4(b)、(c) 題"; a sub-part "Q5(b)(ii)" / "第 5(b)(ii) 題". |
| `lineage.rootId` | `pp:DSE2090/P2/Q4`: the question, the same for every excerpt of it. |
| `parts[].rootId`, `subParts[].rootId` | `pp:DSE2090/P2/Q4/a`, `pp:DSE2091/P2/Q5/b/ii`: they carry the paper's own letter, and every copy keeps them. |
| `showTotalMarks` | Absent. |

**Part letters are renumbered.** The editor numbers the parts it holds, so an excerpt of
Q4(b), (c) prints as (a), (b); its source line keeps the paper's letters ("Q4(b), (c)"), and
Show source in Short prints `DSE2090/P2/Q4(b),(c)` (`src/render/questionSource.ts:sourceParts`
reads the part suffix; a build before it prints such a source in full).

Section C electives are ordinary excerpts in their own topics, `elective-1` and `elective-2`.

### The official marking scheme as `MarkScheme`

| HKEAA notation | Stored as |
|---|---|
| a point mark "(1)" | `point.marks: 1`, its wording without "(1)" |
| several points | `group.points[]`, one per line |
| "@1; max: 2" | `group.each: 1, group.max: 2` |
| "Any two of …" | `group.take: 2` (with `max` when stated) |
| "[Mark the FIRST TWO points only.]" | `group.firstOnly: true` with `take` |
| "any other relevant point" | an ordinary point without marks (it counts nothing) |
| an underlined heading ("Verbal elaboration:") | `group.heading`, one group per heading |
| "OR" between whole answers | `routes[]`, one per answer |
| "/" between whole wordings worth one mark | `point.alternatives`; an unclear "/" stays in the text |
| a table or diagram in the answer | `point.blocks` on the point it belongs to, or `answerBlocks` when it belongs to none |
| level descriptors | `levels[]`, the points as indicative content, `contentMax` when stated |
| Effective Communication | `ec` |
| a marker's note ("[Mark the FIRST example only.]") | `firstOnly` with `take: 1`; any other note a second group of unmarked points |

Rules for the exporter:

1. **The official English scheme is the skeleton**; the official 中文 scheme fills the same
   points, matched by position (`MarkPoint.text` is one BiText).
2. **Marks come from the official English scheme**, never from an OCR of the Chinese one.
3. **Both languages or held.** A question whose two schemes do not line up, or with a side
   missing, is left out and listed for review, never exported half-done.
4. **Totals are checked, never written.** The export runs the editor's arithmetic
   (`src/model/markScheme.ts`) and lists every leaf whose scheme total differs from its printed
   marks. It reports; it does not "fix" (see above: HKEAA's numbers are kept as they are).
5. **No LaTeX.** Formulae become plain runs, sub- and superscripts as run formatting.
6. **An unclear `/` stays in the text**: a wrong split changes how a teacher marks.
7. **Text fallback.** A leaf whose official scheme cannot be read into points goes out as
   `answer` text, line for line, with no `scheme`.

### Languages and pictures

- Every text field is BiText, and an excerpt goes out only when both sides are complete, so a
  中文 paper never prints an empty part.
- Chinese pictures become `srcZh` on the image (or on a picture in a table cell), as for MC.
  JPEG/PNG as `data:` URLs, metadata stripped, pixels untouched, at most the 621 px column wide
  (a picture in a cell at most its cell), `altText` from the figure caption.
- Figures stay pictures; redrawing them as editor diagrams is not the pack's job.
- No third-party marks: no site watermarks, page numbers or OCR credits in any text or picture.
- Every LQ topic file stays under 15 MB (jsDelivr's limit is 20 MB).

### The LQ search index (`lq.search`, version 1)

```json
{ "topic": "types-of-market-structures", "source": "DSE2090/P2/Q4", "parts": ["b", "c"],
  "en": "Kwan runs a small bakery in a housing estate. Suppose three new bakeries open …",
  "zh": "阿君在一個屋邨經營一間小麵包店。假設屋邨內新開了三間麵包店。…",
  "marks": 5 }
```

- **The key is `source` + `parts`** (`src/pastpapers/pack.ts:sourceKey`, `DSE2090/P2/Q4(b),(c)`).
  `parts` is absent for a whole question; each entry is a part letter, or a letter and the
  sub-part's numeral (`"b/ii"`). One row per excerpt; a row whose `parts` the editor cannot read
  is dropped, alone.
- **The words** are the stem, then each taken part's lead-in, words and sub-parts' words, in
  reading order: no answer, no scheme. Joined and whitespace collapsed, as for MC.
- **`marks`** is the excerpt's total as the editor counts it (`src/model/marks.ts:questionMarks`),
  so a card or the ≤ N marks filter needs no download. `pictures` as for MC.
- **Reference implementation:** `scripts/pastpaper-index.mjs` (it writes `lq.search` when the list
  has an `lq` block). The exporter's output must match it byte for byte, as for MC.

### Whole questions (`lq.whole`, version 1, k-0830)

A data-response question (DRQ) filed by topic loses its Sources' letters: "Refer to Source B" points at
nothing. So the pack may also hold such a question whole, beside its excerpts:

```json
"whole": { "version": 1, "questions": [
  { "source": "DSE2091/P2/Q12", "kind": "drq", "marks": 18, "sources": ["A", "B", "C"],
    "topics": { "a/i": "basic-supply-demand", "b": "opportunity-cost" },
    "en": "Pier Town plans …", "zh": "碼頭鎮計劃…", "pictures": 1,
    "file": "lq/whole/DSE2091_P2_Q12.json", "bytes": 12910, "sha256": "…64 hex…" } ] }
```

- **One row and one file per question.** The file is an editor document with that one question: its opening
  line, one `source` block per Source (letter in the caption, `footnote` apart) and every part.
- **Ids:** question `pp-DSE2091_P2_Q12`, root `pp:DSE2091/P2/Q12`, each part's root id the excerpt's own
  (`pp:DSE2091/P2/Q12/a/i`), so a paper that holds an excerpt already holds that part.
- **`topics`**: the LQ topic each leaf is filed under, keyed as the root id ends; `kind`: only `drq` so far, any
  other is dropped. `en`, `zh`, `marks` and `pictures` are the search row's, by the same rules.
- **Marks are HKEAA's**, as everywhere in the public LQ bank, and the parts add up to the question's total.
  A question with any word, mark or Source open is left out whole; its excerpts are unaffected.
- **Older builds** read `lq.topics` and `lq.search` only: v1.0.0's own code reads the list the same with and
  without `whole` (`src/test/corpus/lq-pack-release-reads.json`, `lqReleases`); earlier ones ignore `lq`.

### Ids at a glance

| Thing | MC | LQ |
|---|---|---|
| topic file | `topics/efficiency.json` | `lq/efficiency.json` |
| topic doc id | `pp-bank-efficiency` | `pp-lq-efficiency` |
| question id | `pp-DSE2090_P1_Q1` | `pp-DSE2091_P2_Q3` (whole), `pp-DSE2090_P2_Q4_a` (excerpt) |
| block ids | `pp-…-s-1` | `pp-…-s-1`; parts `pp-…-a`, sub-parts `pp-…-a-ii`, scheme `pp-…-a-ms-r1-g1-p2` |
| root id | `pp:DSE2090/P1/Q1` | `pp:DSE2090/P2/Q4`, part `pp:DSE2090/P2/Q4/a` |
| search key | `source` | `source` + `parts` |

Ids are deterministic (same bank, same bytes), with no counters that change when another topic
changes.

### Backward compatibility

| Reader | What it does with a pack that has `lq` | Safe? |
|---|---|---|
| Released editors (v0.9.0 to v0.11.2) | Ignore the unknown `lq` key; `topics[]`, `search` and the MC files are byte-identical, so nothing re-downloads | Yes |
| This build | Reads `topics` and `lq`; MC and LQ side by side | Yes |
| `latest.json` | Unchanged; it names the one data commit holding both | Yes |
| Readers of `topics[]` only (other apps) | Never see an LQ id, as long as LQ never enters `topics[]` | Yes |
| Teachers' papers with an LQ copy | An ordinary structured question; v4 only when it brought a point table or diagram, which v0.11.1 and later open | Yes |
| `KNOWN_KEYS` | No new stored field: part `rootId`, `lineage`, `provenance` and `tags` already exist | Nothing to add |

Proof: `src/pastpapers/lqPack.test.ts` (the list with `lq` reads, for MC, deep-equal to the list
without it) and `scripts/lq-pack-release.test.ts`, run inside each release tag's own checkout,
recorded in `src/test/corpus/lq-pack-release-reads.json`: v0.9.0, v0.9.1, v0.10.0, v0.10.1,
v0.11.1 and v0.11.2 read the made-up pack exactly as without `lq`, and would download only
`manifest.json` and the MC topic files.

### What this build does with LQ

- **The MC | LQ switch** (`src/components/pastpapers/PastPaperControls.tsx:KindSwitch`): under By
  topic / By year on the screen, under the view switch in the 題庫 tab, drawn only when the list
  has an `lq` block. LQ lists `lq.topics` in the same topic picker (A–J); switching keeps the
  topic when the other kind has it. Arrange reads MC only for now.
- **By year → LQ: every long question** (k-1083, user u-lqct): a year lists its long questions in number order,
  from `lq.search` and `lq.whole` alone (`src/pastpapers/years.ts:longByYear`). A question held whole shows whole;
  any other shows its By-topic excerpts together under its number
  (`src/components/pastpapers/PastPaperQuestionGroup.tsx:PastPaperQuestionGroup`), never merged into one question:
  each excerpt was edited to stand alone, and in 95 of the 134 questions split over topics the openings differ.
  So a pick, a copy or a reference is the same item as By topic. Years and counts count questions, not cards. The
  studio's reference picker lists the same way and never leaves By year for LQ. It offers a whole DRQ only to a
  caller that can plan a DRQ (`takesDrq`), always lists the DRQ's By-topic parts under it, and says why when the
  whole one is not offered: the LQ writer writes no Sources and at most five parts.
  Proof: `src/pastpapers/years.test.ts`, `scripts/pastpaper-longyears-verify.mjs` (made-up or live pack).
- **Whole questions in By year** (k-0830), from `lq.whole`. Its card says DRQ, its Sources and marks, draws the
  paper as printed and has the Marking scheme button. Part chips (a), (b)… take some of its parts: the opening line
  and every Source stay, and the copy is `Q12(a), (c)` like an excerpt (`src/pastpapers/whole.ts:takeParts`). A
  part the paper already holds counts as held, whichever way it came. By topic is unchanged: excerpts only.
  Browser proof: `scripts/pastpaper-whole-verify.mjs`.
- **Part-aware identity** (`src/pastpapers/identity.ts`): two excerpts of one question are two
  picks and two copies; a paper (or the teacher's bank) holds an excerpt only when it holds all
  its parts, so inserting Q4(a) leaves Q4(b), (c) insertable, and the tab says "1 of 2 parts in
  this paper" where some are. MC is unchanged (by root id).
- **Tables inside parts are fitted** like a stem's: every part's and sub-part's words, lead-in,
  answer blocks and the tables under scheme points (`src/pastpapers/pack.ts:withFittedTables`).
- **Search walks parts**, both the index and a downloaded topic, and finds the part-aware source
  ("q4(b),(c)"). A **Marks ≤ N** filter (LQ only) uses the index's `marks`.
- Cards show the excerpt's marks; Add to offers New Paper 2 when long questions are picked.
- **The card's marking scheme on demand** (k-0784; `src/components/pastpapers/PastPaperLqCard.tsx`):
  a Marking scheme button on every long question's card (screen and 題庫 tab), folded by default,
  44 px tall under a finger. Open, the card draws the **Teacher version** of the question
  (`pastPaperPreview.ts:pastPaperPreviewHtml` with `scheme`): each part's official answer and
  scheme under it, by the teacher paper's own renderer. A leaf whose scheme adds up to other than
  its printed marks is named under the card's bar (`pastPaperPreview.ts:schemeFacts`, the
  editor's `schemeMismatch`); HKEAA's numbers are never corrected. One mark printed for all of a
  part's sub-parts is checked against the part (`src/model/markScheme.ts:sharedMarkCheck`), so a part
  whose scheme states "Maximum for (b) is 10 marks" may offer more; the line names the part by the
  letter the card prints, (a) for an excerpt of (b), or names the run "(a)(i)–(ii)" when the mark
  is shared by only some of the sub-parts. A card that is only some of its question says "part of a 3-part question" (`identity.ts:wholeQuestionParts`, from
  `lq.search`: every part of a question is filed under some topic).
- **Writing room on insert** (`src/pastpapers/writingRoom.ts`, the user's D7): dotted lines from
  the marks (`generate/recipe.ts:answerSpaceFor`) on each marked leaf (a group under one label
  gets its room after the group), and blank axes with no titles (labelling them is the
  student's work) where the leaf asks for a diagram of the student's own (`diagramMake/cues.ts`;
  never for "with the aid of Figure 2" or "without using a diagram"). An **Answer space** tick in
  the tray (LQ picked) and in the 題庫 tab (LQ on), remembered on this computer
  (`PastPaperSettings.writingRoom`, on by default). Added before the copy records its origin,
  so the copy still counts as the past paper's own question (k-0559).
- **The HKEAA key for a paper of long questions** (`actions.ts:emptyPaperFor` with `lq`): a New
  Paper 2, or a new worksheet of long questions only, stores `answerKeyLayout: { preset: 'hkeaa' }`
  (Marks column, legend, note for markers). No new field.
- **Phone and iPad** (design item 9): a card's paper reads at its own type size and reflows when
  the card is at most 420 px wide (`PastPaperSheet.tsx:sheetScale`, no jump past it; from 580 px
  up the page is scaled as before), the screen's padding shrinks, the view and MC | LQ switches
  sit side by side under `md`, a long question's bar names it short on a phone
  (DSE2014/P2/Q3) and stays at the top while its card scrolls by. The marks label no longer runs
  over a wrapped line (a float inherited the paragraph's negative indent; card CSS only, the
  clipboard HTML is unchanged). Browser proof: `scripts/pastpaper-lq-card-verify.mjs`.
- **Plain-text schemes' notation on the card** (u-6yzr, option 1): a leaf whose scheme the pack
  keeps as text, as the public PDF prints it ("@2; max: 4", "2@; max: 4", "1@, max: 2", "1 @, max
  : 3*"), shows in the card's Teacher view as a scheme shows the same rules: "2@" in the marks
  column, then "max: 4" on its own line under it (`src/pastpapers/schemeNotation.ts`, through
  `export/clipboard.ts:questionClipboardNodes`'s `rewriteNodes`, the card's only). Only a line
  that ends in the notation moves; notation inside prose ("(1) for naming + @1; max: 3 for
  reasons") or with more after it ("@4; anyone", "2@ x 3", "@1+1; max: 4") prints as written.
  The data, Word copy and the paper are unchanged.
- **Topic names** (u-6yzr): a long-question topic is named by its pack's `title` first
  (`pack.ts:parseTopicRows`), so the exporter renames or adds a topic with no editor change; the
  editor's own name (`model/mcqTopics.ts`) stands in for a side the pack leaves out. Grouping
  comes from the topic's `syllabus` codes. MC topics keep the editor's names (k-0569), so an MC
  and an LQ topic of one id can read differently if the export words it differently.

- **Our LQ topics beyond the bank** (k-0841, u-y58u): the teacher's own long questions are filed
  under the same ~50 topics as `manifest.lq`, not the 72 MCQ topics. `src/model/lqTopics.ts:LQ_TOPIC_ROWS`
  holds them with their `syllabus` codes, **generated** from the built-in pack's manifest by
  `scripts/sync-lq-topics.mjs` (`--check` says whether it drifted). `src/model/topicSchemes.ts:schemeFor`
  answers `'lq'` for a structured question, and every reader of `src/model/mcqView.ts` takes the list:
  My questions (MC | LQ), the 題庫 screen and tab, the editor's Topics row and Outline, the topic
  pickers, and AI tagging. A part's tags keep the EDB codes and add `@lq:<id>` only where those
  codes alone don't say the topic (as `@mcq:` does, k-0569); an older part with EDB codes only
  reads by its codes, and an older `@mcq:` tag counts as a hint where an LQ topic takes it in
  (`topicSchemes.ts:LQ_FROM_MCQ`). Nothing is rewritten until the teacher saves new topics.
  A bank excerpt gets `@lq:<id>` in memory when its codes are shared (`pack.ts:withLqTopicTag`),
  so a copy keeps its topic. AI tagging asks long questions in their own requests over the LQ
  list (`src/autoTag/prompt.ts:systemTag` with `'lq'`): one main topic and at most one more.
  Proof that released builds keep `@lq:` tags: `scripts/lq-topics-release.test.ts`.

### Worked examples: the made-up pack

`src/test/pastpaper-lq/` (built by `src/test/pastpaperLqFixture.ts`) is a complete pack in this
format, with invented questions and sittings that never existed (DSE2090, DSE2091, CE2090), so
it can never be mistaken for a real paper or its official scheme:

- `lq/opportunity-cost.json`: a whole question with a borderless stem table and two parts
  (DSE2090/P2/Q1), and the first excerpt of a question split across two topics (Q4(a));
- `lq/types-of-market-structures.json`: the rest of that question (Q4(b), (c)) with a lead-in
  before (b) and a scheme using `each`, `max`, `take`, `firstOnly`, `alternatives` and an
  unmarked "any other relevant point"; a sub-part taken alone (DSE2091/P2/Q5(b)(ii));
- `lq/efficiency.json`: no parts, a figure in the stem, headed groups and a picture under a
  point, where the points add up to 7 against the printed 6, left as they are;
- `lq/in-trade-calculation.json`: sub-parts, a table in a part and a table under a scheme
  point; an HKCEE (I)(II) folded into its sub-part (CE2090/P1/Q9);
- `lq/whole/DSE2091_P2_Q12.json`: a whole DRQ, Sources A to C (a table, a picture, two views);
- `lq/elective-1.json`: an elective topic (`EL1`) whose part has two OR routes.

To try the bank on it: point Settings → Past paper bank → Another address at a local copy of
the folder (served under `public/pastpaper-bank/`, never committed).

## Not built

The editor's 題庫 tab searches the open topic only (the screen searches every topic). A
passage inserted for one question and later its partner is two copies of the passage.

Long questions (§ Long questions), still to come: Arrange for LQ, paste import of "any N" / "first N only" / OR, and the exporter writing
`lq/` (being built outside this repo). On an iPhone, Add to still opens the paper editor, whose
phone layout is not fixed. A plain-text scheme's notation is laid out on the card only: an
inserted copy prints it as written.
