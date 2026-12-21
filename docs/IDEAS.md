# Ideas

The feature backlog: what we could build next, ranked, with where each idea came from.
Evidence is in [`research/2026-09-competitive/`](./research/2026-09-competitive/README.md)
(five slices, researched 2026-09-24). What is being built *now* lives in
[`STATUS.md`](./STATUS.md) — move an idea there when work starts, and delete it here
when it ships (`CHANGELOG.md` is the record of what shipped).

Sizes: **S** ≈ a session, **M** ≈ a few, **L** ≈ an initiative. Every idea must respect
the constraints in `AGENTS.md`: static web + desktop, no server, `.docx` is the
load-bearing output, saved documents always reopen.

## Where we stand

No HK tool does bilingual on-page authoring of DSE-format papers with native `.docx`;
international builders treat Word as a lossy export. Released through 0.8.0: the export
dialog (answer keys, versions, other apps), paper checks and targets, marking schemes and
their layouts, diagram areas, templates and Graphs, file management, ✦ AI translation, the
中文 interface, the question bank 題庫, library-folder sync, and import from Word, PDF or
picture with on-device OCR. What remains open: reusing the bank while writing a paper (C9,
C10), what happens after the paper is sat (G), and AI authoring (E1/E3/E4 built but paused).

## Recommended order

1. **Now (user, 2026-10-12)** — refine the UX of existing features; no new features yet.
   **Parked until the user returns to them:** C9 Add from bank inside the editor, E7 Write one
   like this and recipes (`docs/design/ai-pattern-questions.md`), C10. Not urgent (user,
   2026-10-08): make classes + sat-on findable (the greyed 題庫 Class filter should open Setup).
2. **Next** — item analysis (G1), which also completes C4's facility; bank
   authoring (`docs/design/bank-authoring.md`, 3 questions for the user).
3. **Later** — import layout profiles (D), unpausing E1/E3/E4 after live evals, data charts
   (B3b), answer frames (B6), dashboard extras (F).

## A. Export and paper checks

None open: the loose ends listed here were fixed on `develop` 2026-10-03 (see CHANGELOG).

## B. Content model

- **B3b Data charts** (M): line/bar charts from a table for data-response; close the 11
  partial rows in `docs/Diagram_Requirements/COVERAGE.md`. Geometry in
  `src/model/diagram.ts`, drawing in `src/render/diagram.ts:diagramSvg`. *Aristo e-Graph.*
- **B6 Fill-in-blank answer frames** (S–M): blanks for students, answers for teachers.
  *Econ Excelsior "LQ答題框架", PickMyQuiz.*

## C. Question library

Design: `docs/design/question-library.md` (a bank is a Worksheet; the index is derived and
rebuildable; copies keep `lineage.rootId`). Deep analysis, sources and traps:
`docs/research/2026-09-question-bank.md`. C1, C2, C4's usage history, C5–C8 and C24 shipped in 0.6.0.
- **題型 in Fill and coverage** (S–M): spread picks across 題型, show missing 題型 of a
  tested sub-topic (user chose group + filter only for now). The 題型 redesign's first
  release (word fix, links, first-run map and one list per sub-topic, editor 題庫 tab
  filter) is built (`docs/design/question-types-ux.md` § 8); next are Sort 題型 mode and
  Fill "One of each 題型 first" (items 4 and 6), then the strip, coverage and drawer.

**The build flow** — every mature bank starts from the paper or shows the target:
- **C9 Add from bank inside the editor** (M): the review page opens as a drawer with the
  open paper as target and running totals; one filter module instead of two.
- **C10 Blueprint and fill to spec** (M, schema): "36 MCQ across A–J, 45 min" or "60 marks
  from C, G, I"; show the picks before inserting, ↻ per pick, name the gaps honestly.
  A top-level `blueprint?` in `KNOWN_KEYS` — never inside `target`, which `targetOf` strips.

- **C25 Write a question from the bank** (M): a panel (the real editor in an author mode,
  as a sheet over the bank screen) to write a new question, pre-tagged with the topic you
  were browsing, saved into a bank document; "New question from this" for variants. Full
  proposal: `docs/design/bank-authoring.md` (user asked 2026-09-30; for a future session).

**Finding and judging**:
- **C12 Derived item facts** (S–M): per leaf, command word → skill band (Know /
  Apply-Analyse / Evaluate, EN and 中文 lexicon); per question, stimulus kind (data,
  diagram, extract). Filter on them. Registry hook, no type branching; no schema change.
- **C13 Coverage grid** (S–M): the open paper's 雙向細目表 — topic × band × marks, flags for
  an empty compulsory topic, one topic over 40%, no Evaluate marks in Paper 2, MCQ keys
  clustered on B/C. In the summary popover and the export paper check.
- **C14 Command word × marks lint** (S): "Explain" for 1 mark, "State" for 6, "with the
  aid of a diagram" with no answer graph, Evaluate with no levels. Keyless.
- **C15 Source in HKEAA form** (S–M): index `provenance`; "2019 DSE P2 Q4(b)" as a filter;
  an optional "Licensed by copyright owner: HKEAA" line; a warning before a ✦ AI verb
  sends an HKEAA-sourced question (the licence forbids AI use).
- **C4 facility** (S, after G1): stats keyed by version (`contentKey`), not lineage;
  bands with n, never two decimals; flag only a likely mis-key or negative discrimination.

**Curating**:
- **C16 Canonical version** (S–M): "Make this the bank version"; the bank copy leads its
  group, else the newest — not whichever copy was touched last.
- **C17 Retire and star** (S, schema): per-question hide or "vetted", honoured by filters
  and Fill. Add to `contentKey`'s ignored list.
- **C18 Near-duplicate finder** (M–L): retyped questions → "these look the same, link as
  versions" (sets `lineage.rootId`).
- **C19 Reserve for the mock** (S): hidden from Fill and the 題庫 tab until a date.
- **✦ Suggest topics from the text** (S): a keyless glossary term → topic table, merged
  into tag-as-you-go; today it suggests only from neighbouring tags.

**Marking and sharing**:
- **C20 Examiner notes** (S): a teacher-only "common mistakes" note on a leaf's scheme,
  printed in the teacher version only; prompted after results ("Q12(b): 31%. What went
  wrong?").
- **C21 Level and EC presets** (S): insert HKEAA-style bands (L1 1–2 / L2 3–4 / L3 5–6,
  EC 2/1/0) into a scheme, bilingual.
- **C22 Parallel paper** (M, after C12/C13): swap each question for a sibling with the
  same sub-topic, type, marks and band, unused by the cohort. MCQ option shuffle only.
- **C23 Inventory CSV** (S): one row per question — topic, bands, marks, uses, facility —
  for the panel head's Excel audit.
- **Packs** (M): bank worksheets in the backup zip with `{publisher, license}`; import
  flags questions already held by `rootId`, strips foreign class tags, never overwrites.

**Engineering** (S each): don't hash image bytes on every autosave; per-document desktop
index files; virtualise the review rail; guard the bank screen's tag writes against a
second tab holding the same paper.

## D. Getting existing material in

- **Import** shipped in 0.8.0 (file-only; on-device OCR for scans). Open: layout profiles
  remembered per paper series; tables split across sheets in the preview.

## E. AI — bring your own key, one ✦ AI door, results insert directly

The base shipped in 0.5.0: provider layer (`src/ai/`), text walker, EDB glossary, app
Settings, the ✦ AI menu (`src/assist/`). In HK, Gemini needs a VPN; DeepSeek and Qwen work
without one (`src/ai/providers.ts`). Never embed a key; never send student scripts.
*MagicSchool, Brisk, Diffit, Eduaide, QuestionWell, MS Teach.*

- **Unpause E1 answers, E3 source → items, E4 quality check** (S each): built
  (`src/answers/`, `src/generate/`, `src/quality/`) but hidden by
  `src/assist/paused.ts:PAUSED_VERBS` until live evals show the output is good enough.
- **Term lint on save** (S): Check terms runs on demand; a keyless paper-wide lint could
  run on every save.
- **E7 Write one like this** (M, stage 1): ✦ a new question from a selected one's *pattern*
  (topic, type, marks, command words, stimulus), read locally; no past-paper text ever reaches
  the model; local near-copy check; MC traps. Later: recipes (the ComfyUI idea, form first).
  Design `docs/design/ai-pattern-questions.md`, 6 questions.
  **A whole set (k-0983, plan only):** Twin set 變式題, a Question studio tab that turns picked past-paper
  questions into new questions on the same concept; the whole picked question goes to the AI, licence risk acknowledged by the user (u-jwwy, u-49it).
  Plan `docs/design/past-paper-twins.md`.
- **E5 Differentiated copy** (M), **E6 data-response builder** with diagrams from a preset
  vocabulary, never raw model coordinates (L).
- **Enhanced diagram mode: decided, not built** (user u-a587, 2026-11-28: "dont"). No toggle for a
  stronger model or a second picture-checking pass. The studio's diagram maker stays one path: the
  AI only plans, code works out areas, positions and labels and checks the key (user's "code", same
  decision; the k-0577 notes (outside the repo) §3). Still open from that plan: a spacing search
  for plain curves (M, ~1 day: three close supply curves print cramped, HKDSE 2018 P1 Q22 as a plan).
- **E8 Answer-key diagrams, batch** (M): ✦ reads every "with the aid of a diagram" part and
  its marking scheme, picks a template and fills shifts, elasticity, shading and labels;
  inserted as ordinary editable diagrams, reviewed after. One diagram alone saves little over
  the picker; the batch is the point. Economics rules from `../dse-econ-graph-skills/SKILL.md`.

## F. File management

- **F3 Tags, stars and filter chips on the dashboard** (S–M); extend
  `src/components/start/dashboard.ts:visibleSummaries`. Folders lack nesting,
  multi-select move and touch drag.
- **F6 Local version snapshots** (M) — on export and before import; watch the quota.
- **F7 Collections** (M): several documents exported as one `.docx`; today only the
  answer key can combine documents.
- **F8 Department sharing via a shared cloud folder** on desktop (M): read-only until
  "Copy to edit", author initials, conflicted-copy detection. *OCR, Kognity.*
- **F9 One teacher, two computers** (M–L, chosen 2026-10-05): the desktop library lives in a
  folder the teacher picks inside their own cloud drive (K Phase A; plan
  `docs/design/library-folder.md`). The Google Drive API route (`docs/design/drive-sync.md`) is
  shelved for web-only teachers. F8 would build on the same folder.

## G. After the paper is sat

- **G1 Item analysis from pasted results** (M): facility, discrimination, distractor
  choice, topic breakdown, combined across versions (Gradescope cannot). Results live in
  a separate file keyed by question id — documents and the corpus are untouched.
- **G2 Follow-ups** (S each, after G1): corrections worksheet, retrieval sets.
- **G3 Teacher-defined level boundaries** (S), labelled a school estimate — HKEAA
  publishes no cut scores.
- **G4 In-browser phone OMR** (L) — low priority: the ZipGrade key export already feeds
  apps that scan.

## Other

- **Formatting settings like Justify** (approved 2026-10-23; built one at a time, each on its own branch):
  ranked against the real papers in `docs/design/format-settings.md`. 1) option layout for all MC in one
  click (Setup) shipped in 0.8.5; 2) between-question space on every paper shape is built (Setup → Page and
  a question's Space above, unreleased); 3) keep a question on one page / start it on a new page is built
  (a question's panel, unreleased). 4) the paper-wide "start every question on
  a new page" is built (Setup → Page, unreleased, k-0189). Line spacing is closed: the user said 12 pt
  stays, nothing to build (2026-10-23); answer-line style, indent and
  numbering style are judged not worth a switch.
- **Presentation mode** (M): one question at a time, reveal the scheme. *Kuta.*
- **Large-print / dyslexia output profile** (M): `baseFontSize` scales text but the 12pt
  line is fixed, so it must be a separate profile that scales the line too. *Twinkl,
  Wayground.*
- **Product page** (S): the aimakecoolstuff.com Econ-editor page has no screenshots, no
  "open the app" link, no desktop download and no Chinese version.

## Deliberately not doing

AI marking of student scripts (student data + server); web share links / QR (need
hosting); storage caps or expiry; a free-form canvas (layout is slot-based by decision);
shipping HKEAA past-paper content; embedding any API key in the bundle; year-specific
paper templates (e.g. "2028 Paper 2") — the generic mock template serves every year,
and a dated template would need re-doing annually; a separate "Insert from another
document" dialog (was C3) — the 題庫 tab's From filter does it; mandatory metadata
forms, Bloom/AO tagging or teacher-rated difficulty (derive instead, and measure); QTI
export (HK schools are paper-first).
