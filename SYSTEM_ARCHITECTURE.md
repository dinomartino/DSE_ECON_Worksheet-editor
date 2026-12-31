# System Architecture — Econ Studio (bilingual HKDSE Economics worksheets)

Data flow, render pipeline, numbering, diagrams, pagination, header/footer geometry.
Setup and first tour: [`README.md`](./README.md).

**For the short map — areas, key files, invariants — read
[`docs/CODEMAP.md`](./docs/CODEMAP.md) and open a section here only for the *why*.**

**Read this before structural changes.** It records the rules a change must keep.
Where this document and the code disagree, the code is right — fix the document in the
same PR.

---

## Tech stack

| Layer | Choice |
|-------|--------|
| Framework | Next.js 16 (App Router), fully static export |
| UI | React 19, Tailwind CSS 4 |
| State | Zustand 5, undo/redo, 100-entry history |
| Language | TypeScript strict |
| Export | Raw OOXML via JSZip (hand-built, no `docx` library) |
| Test | Vitest |
| Runtime | Browser-only: client-side `.docx`, no API routes |

## Project structure

```
src/
├── app/          Next.js shell; EditorHost gates start screen vs editor (ssr:false)
├── model/        types · numbering · marks · migrations · text · page · flow ·
│                 bands · bandSegments · pageFurniture · edits · factories ·
│                 newWorksheet · table · tableTemplates · diagram ·
│                 diagramTemplates · diagramDraw · cover · coverTypes
├── registry/     Question-type extension point: types · index · mcq · structured
├── render/       ir (RenderNode + EditTarget) · worksheet (the walker) · diagram (SVG)
├── export/       docx/ · diagramImage (PNG pre-pass) · imageImport · clipboard
├── store/        worksheetStore — Zustand with undo/redo · appDialogs (Translate/Settings)
├── storage/      WorksheetStore interface + localStorage implementation
├── translate/    AI translation: plan · run · Check terms (§ AI translation…)
├── glossary/     the EDB Economics glossary: types · lazy load · attribution
├── ai/           provider layer: types · presets · response schema · client
├── settings/     app-wide Settings: typed schemas · section registry · AI settings
├── i18n/         interface language: catalogues · useMessages · HK terms (§ Interface language)
├── components/   EditorApp · start/ · preview/ (the paper IS the editor) · editor/ · ui/
└── test/         shared fixtures
```

Tests sit beside what they test. `scripts/` holds the screenshot harness, the
sample-`.docx` emitter, and the cover/LQ verify harnesses.

> **Not in the repository:** the HKDSE past-paper scans and school assessment PDF used
> as reference are copyright and gitignored. "The reference paper" cites them.

---

## The central principle: one IR, three backends

A question type's `render()` emits neutral IR (`src/render/ir.ts`) once; preview,
`.docx` and clipboard all consume it, so they cannot disagree about numbering, ordering
or teacher-only filtering.

```
Question ──registry.render()──► RenderNode[] ──┬──► Preview.tsx      (React DOM)
                                               ├──► docx/index.ts    (raw OOXML)
                                               └──► clipboard.ts     (text/html)
```

Editor layout: AddRail | PageRail | Preview (scales-to-fit A4 sheets) | sidebar
([Content][Edit]).

---

## Document model (`src/model/types.ts`)

```
Worksheet
├── schemaVersion              CURRENT_SCHEMA_VERSION = 2; stored per `writtenSchemaVersion`
├── id · name?                 what it is *called*; `title` is what it *prints*
├── title · titleFormat? · instructions? · instructionsFormat?
├── fonts: FontPair            { latin, eastAsia }
├── baseFontSize?: number      body size in points; absent = 11, a QAB seeds 10
├── pageSetup?: PageSetup      paper · orientation · margins, all twips
├── bands?: Band[]             masthead / title block
├── cover?: CoverPage          a page of regions; never seen by the paginator
├── pageFurniture?             frame + margin notes, one running header of shapes
├── header? / footer?: HeaderFooter
├── questions: Question[]      every question, in printed order (McqQuestion | StructuredQuestion)
├── layout: LayoutElement[]    section · heading · text · spacer · divider · pageBreak ·
│                              answerLines · answerSpace · partHeader · labelList · questionCount
├── flow: FlowItem[]           display order of questions + layout, interleaved
├── createdAt · updatedAt
└── __unknown?                 fields from a newer build, preserved verbatim

ContentBlock = ParagraphBlock | TableBlock | ImageBlock | DiagramBlock
             | FigureRowBlock | SourceBlock
BiText { en: RichText, zh: RichText }        RichText = InlineRun[]
```

**Numbering and marks are never stored.** `computeNumbering()` and the marks helpers
derive them at render time, which is what makes reordering and undo/redo trivial.

### Marks

- `QuestionSubPart.marks` is optional; **absent prints nothing, `0` prints "(0 marks)"**
  — real papers mark a *group* of sub-parts with one label.
- `partMarks` falls back to the part's own marks when no sub-part is marked; any marked
  sub-part flips the rule back to summing.
- A shared label prints on the **last** sub-part of the group. The panel shows `shared`
  pills and a "Marks for (i)–(ii) together" field on the part.
- That mark is checked against the part's schemes **together**, never the last sub-part's alone
  (`model/markScheme.ts:sharedMarkCheck`; one check for the bank card, paper check, quality
  review and editor chip). More than the mark is fine only when the scheme states the part's
  maximum ("Maximum for (b) is 10 marks", or `contentMax`) and the mark equals it.
- A mark can be shared by only a **run** of sub-parts: none on (i), one after (ii) for both, then
  (iii) with its own (DSE 2013 Q14(a)). The run's schemes are added up the same way, at the
  sub-part that prints the mark; the part's own scheme and stated maximum are not read for it.

### Document flow (`src/model/flow.ts`)

> **`questions` owns question order. `flow` contributes only the position of layout
> elements relative to the questions.**

- A missing or stale flow costs an element its *position*, never its existence
  (unlisted ids append).
- **An insert is a move and must write both lists.** `applyOrder()` is the one rule for
  splitting an ordered flow back into the two lists; `insertIntoFlow` goes through it.
- **A move reorders the resolved flow, never `questions` alone.** A layout element is
  filed under the question before it, so a move that rewrites only the array drags that
  question's page break (or heading) along with it. `moveQuestion` did, and a page ended
  by a break could take nothing after its last question (GitHub #4,
  `store/reorderAcrossPageBreak.test.ts`).

### A section is a marker, not a container

One flow for the whole document; a `section` is a layout element carrying
`restartNumbering`, and the questions it names simply follow it. Derivations key on the
section element's **id**, not an index: `computeNumbering` resets the counter;
`renderWorksheet` opens stream `question:<elementId>` so the restart is native `w:num`.
A section heading and a free heading render identically (same style, `keepNext`); they
differ only in meaning to numbering.

### A stimulus is shared by the questions that follow it

Two MCQs over one pie chart ("Study the following diagram and answer Questions 8 and
9.") is the `stimulus` layout element: a lead-in of **authored `prefix`/`suffix`
around a derived question range** (the `questionCount` decomposition) plus a full
`ContentBlock[]`.

- **The range is derived, never stored**: the walker reads the next `span` questions'
  numbers (default 2) from the numbering plan, so inserting or reordering questions
  renumbers the sentence. The look-ahead stops at the next stimulus, whose questions
  are its own. No following questions prints "the questions below", not a dash.
- **Block edits reach layout-owned blocks.** `documentBlockLists`/`mapAllBlocks`
  (`model/edits.ts`) walk questions *and* block-bearing layout elements — read and
  write must reach the same lists or a block is findable but unwritable. Page
  editing, table grids, resize, diagram double-click and Delete all work unchanged.
- **On Paper 1 it opens a question group**: the wide question boundary above
  (`stimulusGapLines`, same override chain), the lead-in gap (2 lines) to the
  question below, and the `keepQuestionWhole` chain through its nodes.
- **An unanchored stimulus lands ahead of the closing lines** — `isQuestionContent`
  treats it as question content (the anchor advances onto it, so the questions added
  next would otherwise follow it past "END OF PAPER").
- **Selection is mirrored, not lifted**: the preview's local layout selection is
  reported to `store.selectedElementId` (`onLayoutSelectionChange`); the store's only
  write back is clearing (the panel's ✕). The sidebar panels a stimulus
  (`StimulusEditorPanel`: wording, span, the stem's own `BlockEditor`); other layout
  kinds keep having nothing to inspect.

### Bands and zones (`src/model/bands.ts`)

Placement is **slot-based, never free**: a `Band` is one printed row with three drop
zones (left/centre/right), one Word paragraph with a centre stop at 0.5 and a right stop
at 1 (one tab per zone after the left; fields in a zone one space apart). `totalMarks`
and the `partHeader` suffix print **computed** numbers — a stored total goes stale.

**The page lays a row out as Word does** (`BandRowFrame`): one inline paragraph, each
`w:tab` (`bandTabPlan`) a spacer `layoutBandRow` sizes as Word does: first stop past the
text, centring or right-aligning the words that fit on the line (never over earlier text);
the rest wraps from the margin; no stop left, or no word fitting, moves the tab down a line.
Header and footer rows are `Normal`: the body size (`baseFontSize`), never smaller.
A row with a field over 11pt gets that field's exact line (`exactLineFor`, `bandFontSize`)
in every band paragraph the `.docx` writes, as `bandFieldStyle` draws it; the 12pt box
clipped it in Word.

### Typed tabs and tab stops (`src/model/tabStops.ts`)

A tab a teacher types is `\t` inside a run, and `TextFormat.tabStops` (twips, `left` /
`center` / `right` / `decimal`, optional `dot` / `hyphen` / `underscore` leader) are the
paragraph's own stops. One rule set for every backend (docs/Tabs vs Word.md):

- **Measured from the text column**, not the indent: the page margin, or a cell's text
  edge (a source panel is a one-cell table in Word). An indented stem still tabs to
  margin + 0.5 in. The page marks these columns `[data-tab-origin]`.
- **First custom stop past the tab, then the 720-twip default grid** (`w:defaultTabStop`).
  Word starts the grid only after the last custom stop, so in a paragraph carrying marks
  (whose right stop at the margin `textNodeXml` writes) a typed tab goes to the margin;
  the page mirrors that (`[data-tab-marks]`) rather than disagreeing.
- **No stop left, or right/centred text whose first word no longer fits** (`carriesTab`):
  the tab moves to the next line and resolves again (`data-wrap`, a CSS line break, so no
  DOM text). Text that partly fits stays; the rest wraps. The text is the run up to the
  next tab, never the marks trail; after a tab the trail opens with `<wbr>`, so the marks
  move down alone, as behind their own tab in Word.
- **The page column is the margin**: a question's or element's hover box is `-mx-1 px-1`,
  so its padding reaches into the margin and the text is not inset.
- `.docx`: `<w:tab/>` in its own run with the run's properties (an underlined tab rules
  its gap) and one `<w:tabs>` per paragraph (`tabsElement`, a layout stop winning its
  position). Clipboard: `mso-tab-count` spans and `tab-stops`. Page: a `[data-tab]` span
  whose `padding-right` `layoutTabs` sets (right, so a carried tab's gap is on its new
  line); the same span while editing, not editable, so the caret steps over it.
- **Tab types a tab** only in a `[data-tab-host]` paragraph (`TextNodeView`). A table's
  Tab walks its cells (the format bar's *Insert tab* types one there); an MC option or a
  band field is already a tab-stop paragraph, so Tab still moves on. Esc then Tab leaves.

`tabStops` is nested and additive: an older build keeps it and prints every word on the
default grid, so it stays at schema 1 (§ Schema evolution).

### A field is authored wording around a derived value

Every `BandField` is **authored text · derived value · authored text**;
`bandFieldSegments()` (`model/bandSegments.ts`) is the one decomposition. The number
stays derived; only the wording is `prefix`/`suffix` rich text.

- `bandFieldText` composes segments, never respells them.
- The `.docx` walks segments too: only a genuine placeholder becomes a native
  `PAGE`/`NUMPAGES` field.
- A `bandField` edit target names a `side` (omitted = `prefix`).
- Segments ride as `parts` in **one** cell (a cell is a tab stop; splitting scatters
  the field).
- Both band paths set `whitespace-pre-wrap`, or HTML collapses boundary spaces the
  `.docx` (`xml:space="preserve"`) prints.
- An empty side renders a `+` affordance with `data-print-hide` (not
  `data-empty-placeholder`, which reserves a box). **All** `BandEditor` chrome is
  `data-print-hide`: a transparent glyph still lands in the PDF's text layer.
- v5→v6 inlines its default wordings (importing `DEFAULT_FIELD_WORDING` would create an
  import cycle); a test asserts the spellings agree.

### A cover is a page of regions (`src/model/cover.ts`)

A mock-exam cover is **two unequal columns** (identity/instructions left, candidate
panel right, a rule between) — a shape no stack of full-width bands can make, so
`CoverPage` models named regions of a page holding `CoverLine[]`. Still slot-based.

- **Paper 1 (MCQ) has no panel** → one full-width column, instructions numbered `1.`;
  Paper 2 carries the panel and the two-column split, numbering `(1)`. Both centre
  their head lines within their own column. `coverHasPanel()` is the single switch both
  backends read; `instructionMarker` is stored (house style).
- **`worksheet.cover` is its own field** — the paginator never sees it; a cover neither
  flows nor shares a sheet with question 1.
- **`CoverRenderNode` is deliberately not a `RenderNode`** — its regions *are*
  `RenderNode[]`, so backends reuse the paragraph/columns emitters; only the frame is new.
- **The `.docx` is a real two-column section**: `w:br w:type="column"` moves to the
  right column; a **`nextPage`** `sectPr` ends the cover. **The section break IS the
  page break — emitting both leaves a blank sheet.** `cover-verify.mjs` counts sheets.
- **The cover's `sectPr` must restate `w:pgSz`/`w:pgMar`** — an omitting section falls
  back to Word's application default paper, not its neighbour's.
- **Instruction numbers are derived from position**, literal text on a hung
  `ColumnsNode` (not a `w:num` stream).
- **Lines are addressed by id** (`coverLine`/`coverField` edit targets).
- **The instruction list is the one region a teacher may lengthen/shorten**, on the
  page: a ✕ per line, "+ Instruction" below. Controls are `data-print-hide`, absolutely
  positioned, each in a `pointer-events-none` strip spanning back to its line. Reached
  through `EditContext.coverLines`, optional like `tableGrid`.
- **Printed columns never exceed the text width** (`fitCoverColumns`, in the IR so both
  backends read one split): the stored 9317tw overruns A4 at 1 inch (9026) and the
  booklet (9314), and Word and LibreOffice resolve an overfull `w:cols` differently. The
  panel column gives first, down to its boxes; the left keeps the reference's 5328.
- **A framed note pins `w:tblW` to the column width** (auto measures against the
  section's full text width and overflows).
- **The corner block floats** — an anchored `wpg:wgp` group at (−0.65in, −0.25in), a
  textbox + diagonal in a `chExt` child space. `wrapNone` reserves no space, so the flow
  needs `CORNER_CLEARANCE_LINES` blank lines. Code lines are Arial bold **11pt stored
  per line** (must not follow a QAB's 10pt body); textbox `(0,312) 1520×1350`, diagonal
  full `2725×2710` corner-to-corner.
- **The diagonal runs bottom-left → top-right**: `a:xfrm flipV="1"` in `.docx` — the
  opposite of the obvious guess. The preview draws it as an SVG line, not a CSS gradient:
  WebKit's print (the desktop PDF) fills a hard-stop gradient's whole box black.
- The "PAPER 2" line is regular weight 10.5pt with `spaceBefore` (the reference's
  `w:before="115"`); the title pair is 14pt bold; timing/language lines follow the body
  size.
- **The foot block is the cover section's own footer part** (`footer3.xml`) — a footer
  pins it to the page bottom whatever the columns do. `footNote` (Paper 1's boxed note)
  prints inside that part as a one-row borderless table whose note cell alone is framed.
- **Vertical rhythm is measured off the reference** and encoded as `gapAfter` blank
  lines in the IR — neither backend adds structural spacing of its own.
- **The panel grid is shared constants** (`COVER_PANEL`, twips): tables indented 340,
  label cell 1558, write-in cells 290 in a 504 row, framed note ≥1584 tall.
- **The column rule is an anchored `prstGeom prst="line"` connector** (1.5pt), not
  `w:pgBorders`/`w:cols w:sep`/`w:pBdr` — the only mechanism with a chosen weight down
  the full column height. The preview draws a 1.5pt `border-left`; the weight is stated
  on both sides.
- **Every region must reach the `.docx`** — `coverXml` walks the region lists by hand;
  a test walks the model with a **unique sentinel per line** (defaults repeat, so stock
  text finds the other copy).
- **Structure is reproduced; wording is not** — no rubric prose, authority lines,
  barcode apparatus, or copyright notice. Guards: a phrase blocklist (the only guard
  covering Chinese — the 6-word sliding window splits on whitespace and is blind to it)
  plus that window over the reference `.docx`.
- **Both language sides carry defaults**; a test walks every region and fails on any
  line with one side filled and the other empty. The Chinese timing line carries its own
  `\n` (it overruns the column otherwise).
- **The academic year is derived** (`academicYear`, turning over in September) and feeds
  all three places it prints (corner code, examination line, QAB footer code) plus the
  settings/wizard placeholders.
- **Two font schemes**: Paper 2 is Arial throughout; Paper 1 mixes Arial (corner,
  identity, paper name) and Times (timing, instructions). So `CoverPage.fonts` is a
  default any line's own `format.fonts` overrides.
- Operative words in instructions are bolded **per run** ("Answer **ALL** questions").
- **The "For examiner's use" grid stores only a switch** (`CoverPage.examinerGrid`,
  opt-in in Setup → Cover). Numbers and full marks come from `computeNumbering` and
  `questionMarks`, the Total from `worksheetMarks` (an "answer any n" section counts its
  best n), on every render. Labels are fixed printed wording in both languages
  (`EXAMINER_GRID_WORDING`), not catalogue strings, and carry no edit target.
- **The grid is horizontal bands, packed in the IR** (`examinerGridBands`): a label
  column, one 320tw column per question, the Total last; as many as the column holds,
  then balanced across more bands (45 MCQs on A4: 23 + 22). `CoverGridRender` carries
  twip widths and row floors (`COVER_GRID`), so both backends only draw: a ruled
  `w:tbl` per band with `atLeast` rows and a blank paragraph between bands, a `<table>`
  in inches with a 12pt margin in the preview. **The last band takes no blank**: the
  cover's section-break paragraph follows it — one more line tipped a bilingual Paper 1
  cover onto a second sheet. Under the candidate boxes when the cover has a panel
  (indented like them, packed leaving the preview's 12pt gutter), after the
  instructions otherwise. Nothing measures height: a long enough paper (or a page with
  wide margins) can still outgrow the cover; `cover-verify.mjs --examiner-grid=long`
  checks the sheet count.
- **Absent, nothing changes**: a cover without the switch exports byte-identically. It is
  a nested optional field — no `KNOWN_KEYS` entry (the cover passes through whole), no
  bump: an older build keeps the key and prints no grid, which loses nothing typed.
- **A booklet's cover states what to answer and the margin rule** in its instruction
  list (a candidate must not have to page to the back for them); an MCQ cover carries
  neither.

### One row, many uses: `ColumnsNode`

The single IR primitive behind every side-by-side layout (band zones, inline MCQ
options, labelList). Exports as **one paragraph with tab stops, never a table** — a
table cannot sit inside a numbered list item. Cell positions are fractions of the row's
own width (after `indent`). Cost: inline MCQ options get literal `A.`–`D.` text;
stacked options keep native `w:num`.

- **A long row needs `hanging`**, or wrapped lines return to `indent` — under the
  marker, not the text. Both reference papers hang their cover instructions.
- **`hanging` and `indent` are one `w:ind`** — emitting them separately drops one.
- **With a hang, the second cell is placed from `indent`, not from `at`** — that is
  where Word returns each wrapped line. The preview gives the marker cell exactly the
  gutter as a fixed width.
- `labelList.hanging` supersedes `valueAt`.
- **An MC row that can't hold its options falls back at render time** (`printedOptionLayout`,
  from `PageMetrics`: text width, body size, Latin face): inline → 2 columns → a text grid
  (`OptionRowNode.textGrid`, one indented table, each option hung in its own cell). Too long,
  a second line (bilingual, `\n`) or a hard break in a shared row all count: Word wraps or
  tabs them past the next option. The stored `optionLayout` is never rewritten. Measured by
  Times/Arial advances plus 3%, 240tw clear of the next stop, so a borderline row falls back.
- **An MC option aligns with its question** (`McqQuestion.optionAlign`, `isAlignOnly`):
  only stacked option paragraphs carry it. A row or grid cell has no line to align, so the
  format bar withholds it there (`printsAsParagraph`) and the stored value waits for stacking.
  The bar offers Justify alone (`nextOptionAlign`): centre or right could move the list
  letter in Word. It stores `justify`, or `left` to opt out of "Justify text"; anything else
  stored still renders.
- **Justified text sets `w:doNotExpandShiftReturn`** (`buildSettingsXml`, only then): a
  bilingual paragraph's English line ends in `w:br`, which Word stretches and CSS does not.
- **"Justify text" is a document setting stamped on the IR** (`Worksheet.justifyText`,
  `withJustifiedBody`): body paragraphs with no `align` of their own get `justify`, so every
  backend agrees. The .docx moves it onto the body styles (`justifiedStyleIds`) and states
  only what differs (`againstStyle`): a row or grid option gets `left`. `Body` is shared
  with cells, rows and the cover, so its prose keeps a direct `w:jc`.

### Line spacing multiplies the line box, on the IR

`Worksheet.lineSpacing` (k-0468; Single = absent, 1.15 / 1.5 / 2) is stamped on the IR like
"Justify text": `withSpacedLines` puts `lineSpacing` on every `TextNode` and non-band
`ColumnsNode` of the flow items (inside source panels and option grids too), never on the
cover, masthead, title, instructions, tables, answer lines or spacers. Both backends read one
box, `render/lineBox.ts:spacedLineTwips` (the single box `exactLineFor` gives, times the
spacing, whole twips): the preview writes it as `line-height` in pt, the `.docx` as direct
`w:line` with `exact`, Copy for Word as `line-height` + `mso-line-height-rule:exactly`. Gaps
stay spacing in points (`w:before`), so they do not grow. A single-spaced document emits
nothing new. `lineSpacingOf` prints a value outside (1, 3] single and keeps it in the file.
Proof: `render/lineSpacing.test.ts`, `scripts/line-spacing-verify.mjs` (LibreOffice prints
the spaced `.docx` on the preview's sheet count).

**The answer key follows it** (k-0483). `render/answerKey.ts:answerKeyView` hands back its view
through `withSpacedKey`, so the Marking scheme view, its print and every key `.docx`
(`renderAnswerKey`, `answerKeyParts`: the parts of a combined key each follow their own paper's
setting) read the same stamped nodes, by the paper's rule: text and hung or bulleted rows are
spaced; the MC grid, the EC, level and Detailed tables, model diagrams and gaps keep their
height; the key's own title lines (`AnswerKeyView.fields`) keep theirs. It is applied there, not
in a style (`ANSWER_KEY_STYLES`), so a style that lays the key out its own way cannot forget it.
Two things only the key has. The HKEAA Marks column's label is an anchored box sized to its
paragraph's first line, so `marksColumnLabelXml` states the spaced line for the box and for its
paragraph (an exact line puts its extra height above the text: unstated, the label rides above
the first baseline). And a hung row (`columns`: the notes under the MC grid, Suggested answers'
bullets) holding a stacked fraction is `atLeast`, as a paragraph is (k-0479), or Word clips the
two storeys. Proof: `render/answerKeyLineSpacing.test.tsx`; `scripts/key-line-spacing-verify.mjs`
(Chrome's print and LibreOffice's print of the key `.docx`, the Marks label at 0.00pt).

### An enlarged line box follows its font size

Wherever the preview writes `fontSize` it must write `lineHeight` too (`formatStyle`,
`bandFieldStyle`) — the page runs on a fixed 12pt line, so a 28pt title in a 12pt box
overprints the line above. The exporter (`formatParagraphProps` → `exactLineFor()`) and
`bandsHeight()` already scale; the DOM must agree. One rule, two units: unitless
multiple on the page, twips in the `.docx`.

### An option can be a picture, and then it stacks or grids

`McqOption.blocks` exists for figure-option questions. Stacked, the blocks render after
the option's numbered paragraph (a `w:drawing` in a list item takes the marker's hanging
indent and needs `lineRule="auto"`).

- **A blocks-bearing option can only `stacked` or `columns2`** (`resolveOptionLayout`
  coerces `inline` to `stacked`): a tab-stop row cannot hold a picture per cell —
  figures would drop silently. The panel withholds Inline rather than greying it.
- **`columns2` with blocks is the reference's 2×2 grid** (each letter above its own
  graph, two per row) via `OptionRowNode`: a row of cells each holding ordinary nodes —
  the option's lettered line (a single-cell `ColumnsNode`, so the letter is a literal
  marker like every side-by-side layout), then its blocks. Word gets a borderless
  equal-cell layout table (the `figureRowXml` construction, `cantSplit`, top-aligned so
  the letters sit level); the preview a flex row plus the table's trailing 12pt blank;
  an odd last row squares off with an empty cell so a lone option keeps its
  half-column. Rows chain with `keepNext`; `keepQuestionWhole`, `collectImages` and the
  diagram pre-pass all walk the cells (an unwalked picture is a dangling `r:embed`).
  A nested table respells its width as the cell's fraction, like `figureRow`.
- **The option letter keeps with its own figure** (`keepNext`), including the last one.
- `questionBlockLists`, `mapAllBlocks` and `removeBlock` read `options` structurally,
  like `parts` — a block Delete cannot reach is a phantom line a teacher cannot see
  past. Emptied by a delete, `option.blocks` drops rather than storing `[]` (the
  panel's own rule), so the layout stops being pinned by a figure no longer there.
- **The panel's "+ Figure" seeds an actual figure** (blank axes at option width), never
  an empty paragraph to prop the region open — that paragraph printed as a phantom
  placeholder line under the letter.
- **Stacked blocks indent to `OPTION_LIST_INDENT.left`** (they continue the answer the
  letter introduces); grid cells are cell-relative from zero.
- Authored through the same `BlockEditor` the stem uses, with `figureWidth`; offered
  behind an affordance.

### A figure can carry a table beside it (`FigureRowBlock`)

The reference pie prints a bordered glossary vertically centred beside the chart
(`real_life_reference/Pie_chart.png`). No existing primitive can make that shape — a
`ColumnsNode` tab cell holds no table, a `TableCell.image` holds no nested table — so
`figureRow` is a `ContentBlock` of **exactly one figure (image/diagram) and one
table**, bounded so every backend's recursion stays one level deep.

- **The children are whole blocks with their own ids.** `patchBlocks` descends into
  the row; the read walks search `flattenBlocks` — a block `patchBlocks` can write
  must be findable, or it is a field a teacher can click and silently lose. Cell
  typing, table structure, resize and the drawing canvas all reach in unchanged.
- **Deleting a child unwraps the row to the survivor** (`removeBlock`); "+ Table
  beside" on a figure block and "Remove table" in the row editor are the same
  inverse pair. The figure keeps its id through both.
- **`FigureRowNode` nests ordinary nodes** (`ImageNode`/`DiagramNode` + `TableNode`
  from the shared per-block builders in `renderContentBlocks`), so backends reuse
  their emitters. The preview is a flex row (`items-center`) rendering children
  through the same `NodeView` — handles and grid controls come free; the `.docx` is a
  **borderless two-cell layout table** (all six borders spelled `none`, zero cell
  margins, `w:vAlign` centre) with the real table **nested** in one cell. A nested
  table's cell must still end in a paragraph — `tableNodeXml`'s trailing spacer is
  that paragraph, not an accident.
- **The nested table's width is respelled** as the fraction of full content width
  equal to its cell (`tableNodeXml` resolves every table against one base); indent
  and alignment are dropped as cell-relative. The figure column takes the figure's
  printed width plus a gutter, capped at 72% of the column.
- The row takes a table's separating blank line, joins `keepQuestionWhole`, and its
  children are walked by `collectImages` and the diagram pre-pass (a dangling
  `r:embed` is a repair error on the whole file).
- An empty-celled nested table renders the row as the bare figure — the same
  "nothing renders an unmeasurable box" rule a standalone empty table follows.

### A source is a labelled panel around a mix of blocks (`SourceBlock`)

The data-response question's unit — "Source A: Basic information about housing in Hong
Kong" (DSE 2025 Q11, 2019 Q12). Both papers build every source the same way: a **label
line, a body, sometimes a footnote**. What no existing block could make is the body,
because a real source is regularly a *mix* — 2025 Source A frames a paragraph, a table
and another paragraph together, and a `box` table cannot hold it (a cell is one `w:p`,
which is why `TableCell.image` exists instead of nested blocks).

- **A `ContentBlock`, not a layout element.** A source belongs to *one* question and
  moves, duplicates and deletes with it. `stimulus` is the opposite case: content two
  questions *share*, positioned by the flow, whose point is a derived question range.
- **The label is authored, never derived from position.** Every other derived number
  prints inside a slot the app controls, so re-deriving updates every occurrence. A
  source letter is referenced from *free prose* in the parts ("Refer to Sources B and
  C."), which nothing can renumber — deriving one end of a two-ended reference would
  silently relabel the panel while the question kept naming the old letter. The insert
  seeds the next free letter (`nextSourceLetter`) and stores no index.
- **One level deep.** A source may contain neither another source nor a `figureRow`
  (itself a layout table): a third level of `w:tbl` is past what `figureRowXml` proved.
  The sidebar withholds the add row's Source inside a body.
- **The `.docx` is a one-cell layout table**, the same construction `figureRowXml` uses
  — a cell is the one OOXML container that holds a nested table beside prose. Framed
  draws four sides; bare draws `none` on all six, **never omitted** (an unstated border
  inherits from the table style).
- **The row is `cantSplit`, so a panel is atomic.** A frame that broke across a page
  would print half a box. The accepted cost: a source taller than a page cannot be
  placed, which is reported rather than silently overflowed.
- **The frame lines up with its own label, never the page margin.** The reference puts
  the stem sentence, every "Source X:" line, every frame edge and the footnote on **one
  column**, with only the question number hanging out in the gutter. So `SourceNode`
  carries the caller's `indent`: the `.docx` spells it `w:tblInd` and narrows `w:tblW`
  by the same amount (width + indent = the content column, or the frame runs off the
  page), and the preview uses `margin-left`. The **body does not inherit it** — the
  frame has already moved right, and re-applying it would indent the content twice
  inside a box that had moved by the same amount. A nested table's respelled width
  divides by the frame's width, not the column's, or it overhangs its own right rule.
- **The frame follows the body, and is derived** (`defaultFramed`, `model/edits.ts`):
  **a body that is one table draws its own box already**, so framing it puts a box
  around a box with the panel's cell margins showing as a gutter — a shape neither
  reference prints (2025 Source B is label · ruled table · footnote, no outer rule).
  Everything else frames: loose blocks have no edge of their own. Never stored, so
  adding prose to a one-table body reframes it by itself; the panel offers
  Auto/Framed/None and states which it is. The rule lives in `model/` because both the
  renderer and the sidebar read it, and a component may not import `render/` for it.
- **The label and footnote fill their line** (`fillWidth`). They sit alone above and
  below the frame, so the selection rectangle — a sibling at the paragraph's `inset-0` —
  spanned the whole column while the field hugged its words: **589px of painted box over
  53px of click target**, a control that ignores most of its own clicks. Filling makes
  the painted box and the target the same element, so they cannot disagree. Safe for the
  reason a table cell is safe and a numbered stem is not: no list marker, so
  `inline-block` has no hanging indent to break. `fillWidth` is now independent of
  `compactPlaceholder` — a cell wants both, a source line only the fill.
- **The preview is a bordered `div`, deliberately not a `<table>`** — the cell-selection
  and marquee queries are scoped to `#print-root` and find every table in it, so a frame
  that was itself a table would join a sweep started in the real table inside it.
- **The body recurses through `renderContentBlocks`**, into a fresh stream: the
  head-of-stream skip in the table gap rule applies again inside the frame, and there is
  one gap rule rather than two spellings to drift.
- **Air on both sides, spelled as blank lines.** The label `keepNext`s to the frame and
  the frame to the footnote (else one strands and the other widows); the footnote clears
  the rule — flush against it, it reads as a row of the panel — and a gap follows the
  panel, because a source is followed by the question's parts every time.
- **Nothing renders an unmeasurable box**: a source with no body, label or footnote emits
  nothing at all, the same rule an empty table follows.
- Its two lines carry `sourceLabel`/`sourceFootnote` edit targets, are formattable, and
  clear-on-empty like every optional text field.

### A cell can be ruled out diagonally

`TableCell.diagonal` marks "this figure does not apply" — 2025 Source A slashes the
private-housing eligibility cell. The papers' other spelling, omitting the cell, is
already expressible as a ragged row; this is the bordered variant a uniform grid cannot
reach.

- **The slash runs bottom-left → top-right**: `w:tr2bl`, and `to bottom right` in the
  preview's gradient — both the opposite of the obvious guess, as the cover's corner
  diagonal already records. This hairline gradient does print correctly in WebKit (the
  cover's 3pt one did not, and is now an SVG line).
- **It composes with `headerRule`'s resolved edges rather than replacing them**, and
  comes **last** inside `w:tcBorders` (`CT_TcBorders` is itself a sequence), which still
  precedes `w:tcMar`/`w:vAlign`.
- Unstored when absent, so an untouched table stays byte-identical.

### Per-element formatting (`TextFormat`)

Named styles supply defaults; `TextFormat` records **only deltas**. An untouched
document exports byte-identically to the style-only baseline. Formatting attaches to
whole elements, never one language side (a bilingual heading is one Word paragraph).

### Per-run formatting (`InlineRun`)

A run overrides a stretch of characters (`fontSize`, `color`, `fonts`,
bold/italic/underline), mirroring `w:r`/`w:rPr`. Three layers compose: named style →
element `TextFormat` → run. Flags **or** with the element; size/colour/fonts
**replace**. `applyRunFormat` splits at both offsets, patches, and `normalizeRuns`
re-merges identical neighbours. `null` in a patch **clears**; `undefined` cannot.

### Sub/superscript are run-only, reachable by button

`vertAlign` is offered in the page toolbar and the diagram canvas's in-place editor
(storage marker `_{1}`). It stays **off `TextFormat`** (a paragraph wholly in subscript
is meaningless); it rides as an explicit extra field on the `onFormatRuns` patch.
MC options and statements (align-only targets) get it too, with B/I/U, once characters are
selected (k-0479). Every rich-text field also takes Word's keys itself
(`src/components/preview/runShortcuts.ts`): ⌘B ⌘I ⌘U ⌘= ⌘⇧= toggle the **runs** (off clears
the run's own mark, so pasted bold comes off), and at a caret they set what is typed next.
The browser's own ⌘B is never reached: `readRuns` can only add native emphasis, never remove it.

### Stacked fractions are marked runs (`src/model/fraction.ts`)

A fraction is ordinary runs carrying the optional `InlineRun.fraction` ('num' then 'den'),
the denominator's text starting with U+2044. No new block, no schema bump: an older build
keeps the key and prints "ΔQ⁄Q" inline. Reading is tolerant (`textSegments`): broken marks
print as plain text, never lose words. Typed text never inherits the mark. Each backend draws
it from `textSegments`: the page (`.econ-fraction`), the open field (one non-editable piece,
a tap opens `FractionDialog`), the `.docx` (OMML `m:f`, the paragraph's line `atLeast` instead
of `exact` so it is not clipped), the clipboard HTML, and translation (the mark rides in a
style class).

### A field cleared to nothing stores nothing

A contenteditable emptied with ⌘A-Backspace hands back a run holding `"\n"` —
invisible in the app but still in the document, printing a phantom blank line. Every
optional-text write path drops the field when `isBiTextEmpty` is true, **and its
placement with it** (`titlePlacement`/`captionPlacement`), restoring the measured size.

### The editing surface renders runs, not markers

`**bold**`, `^{sup}` are a **storage** form (`serializeRuns`, lossy — flags only).
Every editing surface (`RichTextEditable`, shared by page, sidebar `BiTextField` and
table cells) renders runs as themselves and reads attributes back (`data-run-attrs`);
its offsets are the model's plain-text offsets. Rules (each failed silently before):

- **A contenteditable is uncontrolled** — runs are painted imperatively (`runToNode`);
  JSX children make React reconcile nodes the browser mutates.
- **The field's own echo must not repaint it** — `paintedRef` + `sameRuns` recognise
  the store round-trip; only outside changes repaint, then restore the caret.
- **Typing is left to the browser** (IME, autocorrect, undo). `onBeforeInput`
  intercepts only a pending format; paste is forced to plain text.
- **The toolbar reports the selection, not the element**; blur ignores focus moving
  into `[role="toolbar"]`.
- **A collapsed caret is published, and only when it changes** — `sameSelection`
  compares by value (a fresh object per call would republish until React bails out);
  consumers wanting a genuine range check `start < end`.

`replaceRichTextRange(runs, start, end, insert, fallback)` is the edit primitive:
inserted characters inherit from the run left of the caret (then right, then fallback).
**`insertBlank` is the deliberate exception**: a fill-in blank forces `underline` —
otherwise it is twelve invisible spaces. It stays underlined spaces, not a new run kind.

---

## Render IR (`src/render/ir.ts`)

```
RenderNode = TextNode | ColumnsNode | TableNode | ImageNode | DiagramNode
           | FigureRowNode | SourceNode | PageBreakNode | SpacerNode | DividerNode
           | AnswerLinesNode | AnswerSpaceNode | AnswerGraphNode

TextNode: style (one of 14) · text: BiText · listRef? {stream, definition, level, marker}
          marks? · trail? · keepNext? · teacherOnly? · editOnly? · indent? · format?
          edit?: EditTarget · boundaryGap?
```

`EditTarget` is a discriminated union keyed by **id**: `worksheetTitle`,
`worksheetInstructions`, `blockText`, `blockCaption`, `tableCell`, `mcqOption`,
`mcqStatement`, `mcqExplanation`, `mcqRationale`, `mcqProvenance`, `partAnswer`,
`subPartAnswer`, `layoutText`, `sourceLabel`, `sourceFootnote`, `bandField`,
`labelListCell`, `coverLine`, `coverField`.

- **`edit` is inert in export** — docx/clipboard never read it.
- **Derived text carries no target** (marks totals, "Answer: C", numbers in band
  fields); the authored wording around a number does.
- **`trail` is a marks label with other wording** ("(1)", "max: 4", "2@"): same right
  tab / `MarksTrail` / float as `marks`, text from `trailLabel()` so the three backends
  agree; `marks` wins when both are set.
- **`editOnly` is the one node no backend prints** (k-0200): an empty mark point, drawn
  so the point Enter just made has a place for the caret. Only an editing render emits
  it — `OutputMode.editing` (set by the paper's `Preview` while it can be typed on) and
  `answerKeyView`'s `editing` (the Marking scheme view) — and the page draws it
  `data-print-hide`. Exports, the measuring copy and print preview render without the
  flag, so their IR, and the `.docx`, are what they always were.

`listRef.stream` connects IR to `.docx`: each distinct stream becomes one `w:num`.

---

## Numbering (`src/model/numbering.ts` + `src/export/docx/numbering.ts`)

**Derived, app-level:** `computeNumbering()` walks the resolved flow; numbers are
1-based, continuous until a `section` sets `restartNumbering`.

**Native, in OOXML:** three abstract multilevel definitions —

| Abstract | Used for | Levels |
|---|---|---|
| 0 | questions | `1.` decimal → `(a)` lowerLetter → `(i)` lowerRoman |
| 1 | MCQ options | `A.` upperLetter |
| 2 | statements | `(1)` decimal |

Each IR stream gets a concrete `w:num`. Options/statements get one per question with
`w:startOverride`; a section restart is a new `w:num` on the question stream.

---

## Export pipeline

### `.docx` (`src/export/docx/`)

| File | Responsibility |
|------|---------------|
| `index.ts` | Orchestration: IR → decode images → build parts → zip |
| `body.ts` | Body XML: paragraphs, `w:tbl`, `w:drawing` |
| `numbering.ts` | Abstract defs + per-stream `w:num` with overrides |
| `styles.ts` | The 14 `NodeStyle` styles + `AnswerLine` |
| `runs.ts` | `w:rFonts` (Latin + East-Asia), `w:r`, bilingual `w:br` |
| `package.ts` | OPC: content types, rels, header/footer parts, `sectPr`, JSZip |
| `furniture.ts` | The QAB's page frame and margin notes as anchored header shapes |
| `xml.ts` | Escaping, illegal-char sanitization, attribute builder |

### One fixed line, no paragraph spacing

Every paragraph: `w:line="240" w:lineRule="exact"`, `w:before`/`w:after` zero — the
reference paper's model. All vertical rhythm comes from the line box. Consequences
(each fails silently):

- **Separation costs a line.** `blankLine()` is that line; every gap *inside* a question
  goes through it. The gap is an IR node, not a style property, so all three backends
  space identically.
- **A gap counts what is already there.** `pushGap()`/`endsInBlankLine()` push a blank
  *unless* the stream already ends in one. `endsInBlankLine` is language-neutral.
- **A boundary gap is the one exception, and it dies at a page top.** Air *between* two
  top-level items belongs to the boundary, so when that boundary falls on a page break
  there is nothing left to separate and the gap is only a shifted top margin — on Paper
  1's three-line boundary it reads as a missing question. `withLeadingGap()`
  (`render/ir.ts`) therefore puts it on the item's own first paragraph as `spaceBefore`
  (`ITEM_GAP_LINES` in the walker), **not** as leading spacers.
  - **`w:before` is the only spelling that delivers it**: Word discards it at the top of
    a page and honours it everywhere else, so the rule is applied by the one party that
    knows where the `.docx`'s pages break. Spacer paragraphs cannot — an empty paragraph
    occupies its line wherever it lands, and Word breaking *between* loose spacers
    stranded a different number on every boundary.
  - **The preview owns the same rule on its side**: it knows which item leads each
    sheet, so the leading block takes `.leads-sheet` and the CSS zeroes the margin.
  - **`TextNode.boundaryGap`/`ColumnsNode.boundaryGap` mark it as a boundary**, so
    spacing a teacher authored is never dropped with it. The preview keys on that flag
    (`data-gap-carrier`), never on the presence of `spaceBefore`.
  - **The gap is still measured into the item's height** — the probe paginates with it,
    which is what an item's fit depends on when it does *not* lead a sheet. The probe
    also records each block's carrier margin (`leadGaps`); `packPages` and
    `resolveFillCounts` drop it for the whole item that leads a sheet, as the render does.
  - A gap-bearing paragraph is the one place an untouched document emits `w:spacing`
    with nothing overridden; `exactLineFor()` is restated with it, or direct formatting
    drops that paragraph off the 12pt rhythm.
- **The gap is suppressed only at the true top of the page**, not flow index 0 — the
  masthead/title/instructions print above the flow (`somethingAboveFlow`).
- **A table takes one blank line before it.** The gap lives in `renderContentBlocks`,
  which **appends into the caller's stream** (so the boundary rule can see what
  precedes). The gap spacer carries the caller's `keepNext`. The preview renders the
  trailing structural empty paragraph as a real `BLANK_LINE_PT` block — CSS margins are
  invisible to the paginator. `tableGeometry.test.ts` greps both directions.
- **`exact` does not grow** (it clips) — that keeps a bilingual page on one rhythm.
  Larger sizes need a larger box: `exactLineFor()` scales from the 11pt/12pt base.
- **A picture's paragraph is the one exception** (`w:lineRule="auto"` in `pictureXml`) —
  `exact` clips a 225pt figure to a 12pt slice painted behind the text above, while the
  image still selects at full size in Word. Separation around the figure stays a blank
  line. LibreOffice sets that paragraph at exactly the picture's height, so the preview's
  picture box is exactly that too: no margin, `lineHeight: 0` (`PICTURE_BOX`), or the
  paginator breaks sheets earlier than the file (`pictureGeometry.test.ts`).
- **A picture inside question text takes a blank line above and below** (k-0576), as
  `renderContentBlocks` spacers, so every backend spaces it alike. Only *between* parts of
  one text: the caller says whether its own words come first (`afterText`: the stem's
  numbered paragraph, a part's, an option's letter line) and the paper's `language`; a
  picture that opens or ends the text, a picture-only option, a second picture in a row
  and a side that already prints a blank line there (trailing or leading break, empty
  paragraph) get none. A table keeps its own rule (a line before, none after).
- **A picture is placed by `w:jc` on that paragraph**; `align` on
  `ImageBlock`/`DiagramBlock` resolves in the IR, defaulting to **`center`** (every
  reference figure is centred). The preview expresses it as `text-align` — no `mx-auto`.
- **Every style states its own metrics.** Word merges `w:spacing` as a whole element;
  `formatParagraphProps()` restates the line whenever spacing or size is overridden.

### A numbered paragraph indents as a block

Word list geometry is `w:ind` `left` + `hanging`: text column at `left`, marker pulled
back by `hanging`, every wrapped line at `left`. CSS `text-indent` moves the first line
only, so the preview uses `padding-left` and draws the marker **absolutely positioned**
at `left - hanging`.

- **Each level's marker starts where its parent's text starts**: `(a)` at 360, `(i)` at
  720. Level 2 widens the hang rather than moving the marker: `{left: 1170, hanging:
  450}` — room for "(viii)" while `left - hanging` stays 720.
- `QUESTION_LIST_INDENTS` in **`model/numbering.ts`** is the one definition; its three
  consumers (docx numbering, `Preview.tsx`, `registry/structured.ts`) may not import
  each other. One stale copy = page breaks in different places on screen vs paper.
- **A document renders on one `ListIndentScheme`** (`listIndentScheme(shape)`, derived,
  never stored). The default scheme is the constants above; **Paper 1 carries its own,
  measured off `real_life_reference/hkdse_paper1_layout_1.docx` **as Word lays it out,
  not as its XML spells it** (its "(1)"+tab overshoots the stored 660 stop to the
  default-tab grid): question `1.` {480, 480}, statement `(1)` {960, 480}, option `A.`
  {1423, 459}, stem continuations at 480. A marker must fit inside its hang or native
  numbering's tab overshoots `left`. The scheme rides on `RenderContext.indents` (the
  registry may not read the constants directly), on `EditContext.listIndents` for the
  preview (shape joins `ctxStamp`), and as a parameter to `buildNumberingXml`.
- **A stem's continuation blocks indent to `STEM_TEXT_INDENT`** (level 0's `left`), as
  a part's do to `PART_TEXT_INDENT`. A registry test walks every type.
- **MCQ lists follow the same rule with the stem as parent**: statements
  `{left: 720, hanging: 360}`, options one step deeper at 1080.
- **Style classes must add no margin of their own** — `listIndent.test.ts` greps
  `Preview.tsx`.
- **The preview pins the same numbers**: `.paper` sets 11pt / fixed 12pt line, zero
  paragraph margins.

### "(4 marks)" sits on the last line with text

The `.docx` uses a right-aligned tab stop at the content edge, `w:tab` after the text.
No CSS property expresses that, so the preview separates reserving and placing
(`MarksTrail` in `Preview.tsx`):

- An **invisible twin** of the label rides inline at the end of the text (reserves
  exactly the right width on the actual last line); the **visible copy is pinned
  `bottom: 0; right: 0`** in the relative paragraph.
- **A trailing hard break is a blank line the marks must not hang on.**
  `trailingBlankLines()` counts them for both backends; the preview lifts the label by
  that many `lh`, the exporter moves trailing breaks after the marks.
  `marksAnchorRuns()` picks the side to count in bilingual mode.
- **That blank line belongs to the paragraph, so the field must reach it too** (k-0468,
  issue #7). The idle field ends with the words; a click below them opens the field at its
  end (`openAtBlankTail`). Open, a contenteditable gives a final break no line and Chrome
  puts no caret after it, so `paintRuns` adds a caret line (a zero-width space in a
  `data-caret-line` span, never read or counted: `textOf`). The reverse holds for the
  browser's own placeholder break at the end of a field whose last line emptied: it shows
  no line, so `readRuns` drops it (`withoutPlaceholderBreak`); read as text, it saved a
  blank line nobody typed. Proof in Chrome: `scripts/blank-line-verify.mjs`.
- **A full anchor line pushes the whole label to the next line in both backends.** The
  docx label's interior space is a **no-break space** (`marksText`) so Word wraps it
  whole; the preview **measures** the last text character against the label's own width
  (deliberately without the twin's em gap) and renders an explicit extra line when
  needed. Both copies `whitespace-nowrap`.

A one-line part looks correct under every wrong scheme — the bug only shows on a part
that wraps or ends in a break.

`BAND_ROW_TWIPS` (`model/page.ts`) duplicates the 240tw (`model/` may not depend on
`export/`); a test asserts agreement.

### Tables have no styled header row (`src/model/table.ts`)

`headerRowCount` was removed — no HKDSE table has grey/bold header treatment, and a
distribution table's headings run across the top *and* down the left. Emphasis is
per-cell formatting. Regression tests assert an untouched table has no `<w:tblHeader/>`
and no `EFEFEF`.

Three optional settings came back as the teacher's choice (Tables vs Word, phase 3), none
of them styling anything by default:

- **`TableBlock.headerRows`** only *repeats* the top rows on each page (`w:tblHeader`;
  the preview redraws them on a continuation sheet). The rows print exactly as typed.
  Kept in step by `insertRow`/`removeRow` (a row added inside the heading joins it);
  zero is unstored (`withHeaderRows`). A different field from the removed one, so an old
  file's stray `headerRowCount` still means nothing.
- **`TableCell.vAlign`** `top`/`bottom` (`w:vAlign`); centred stays the unstored default.
- **`TableCell.shading`** — greys only (`CELL_SHADES`, `w:shd w:fill`), because a paper
  prints black and white. A vertical merge's continuation repeats its source's fill, or
  Word paints the lower half white. `w:shd` sits between `w:tcBorders` and `w:tcMar`.

All three are nested in the table, so older builds open such a file and print it plain
(centred, unshaded, heading not repeated) — no schema bump.

### A part can carry unnumbered text above it

`QuestionPart.blocksBefore` is the mid-question interlude (a revised scenario between
(a) and (b)). It takes no letter and no marks, prints at `STEM_TEXT_INDENT`.

- **It belongs to the part below** — deleting or moving (b) carries its lead-in.
- **A full `ContentBlock[]`** (interludes are regularly tables/figures);
  `questionBlockLists` and `mapAllBlocks` must both know it.
- Separated by a blank line each side via `pushGap`; `keepNext` holds it to the part it
  introduces. Offered behind an affordance in the panel.

### A boxed stimulus is a frame with nothing ruled inside it

`TableBorders` is `'all' | 'box' | 'headerRule'` — named modes, deliberately not
per-edge control. `headerRule` is the **T-account**: frame, one rule under the top row,
one down the middle.

- **Resolved per cell in the IR** (`resolveCellEdges` → `TableNodeCell.edges`); only
  `headerRule` populates it.
- **Resolved from grid position, not cell index** — spans occupy multiple grid columns
  and a `covered` cell occupies **none**.
- **The table itself then draws nothing** — all six `w:val="none"`, never omitted (the
  table style puts the grid back). `w:tcBorders` must precede `w:tcMar`/`w:vAlign`
  (`CT_TcPr` is a sequence; out of order = repair error on the whole file).
- **An odd column count has no midpoint** — the divider is omitted.
- **`box` writes `w:val="none"` on `insideH`/`insideV`, never omits** (Word inherits
  unstated borders from the table style). The frame's four sides are untouched, keeping
  ordinary tables byte-identical (pinned).
- **The frame sits on the table, the cells go borderless** in both HTML backends.
- **`TableCell.image`**: an image, not `ContentBlock[]` (a cell is one `w:p`; a picture
  is the one thing that joins those runs without recursion). Must be in
  `collectImages`' walk — emitted but uncollected is a dangling `r:embed` = repair
  error on the whole file.

### A table can start from a named shape (`src/model/tableTemplates.ts`)

`TABLE_TEMPLATES` ships the shapes the syllabus draws every year (balance sheet,
two-period comparison, boxed extract), offered above the size grid in the add row's `Table`
popover.

- **A template is only an initial value** — fresh ids, no stored `templateId`.
- **What is constant ships; the figures stay empty** (a seeded number is one a teacher
  can miss).
- **Both language sides are filled** (a test walks every template).
- The balance sheet is **four columns** (label + figure per side, no rule between);
  header cells span 2+2 with `covered` placeholders.

### A cell's field is the whole cell

`richNodes` takes `compactPlaceholder`; table cells pass it — the long prompt wrapped
to four lines and changed the measured row height (the paginator measures these boxes;
`data-empty-placeholder` hides by `visibility`, keeping the box). The field takes the
cell's width (`InlineEditable.fillWidth`) so the whole cell is the click target, with
the dashed underline as the affordance and a faint resting tint.

- **Width only, never height** — `inline-block w-full`, no padding or `min-h`.
  `emptyCellField.test.ts` greps for both directions.
- **`text-left` on the empty prompt only, regardless of the cell's own alignment** — a
  `·` hugging a figure column's right edge reads as content. A cell that *has* text
  keeps the alignment it prints with: ranging the selected state left too made a
  centred cell jump left on the first click and jump back on the second, when the
  editing branch (which never carried the class) took over, so the alignment appeared
  to come and go with the engagement.
- **Empty, selected and open all take the cell's width.** Painting the locked box
  around the *words* drew a ragged rectangle floating inside a much larger cell (92px
  of highlight in a 190px cell): it read as a selected phrase, not a selected cell, and
  left most of what was clicked unpainted. A cell is the unit the sidebar names and
  that align and merge act on. The open editor takes the same width, so entering the
  field shifts nothing.
- **The `inline-block` warning is the paragraph path's, not the cell's** — an own
  formatting context breaks a numbered stem's hanging indent, and a cell has none.
  `inline-block` is also what lets a wrapped cell paint as **one** rectangle where the
  paragraph path needs a positioned sibling.

### Padding resolves in one direction

Teachers size padding on cell, row, column or table; OOXML has only `w:tblCellMar` and
`w:tcMar`. `resolveCellPadding()` flattens the winner onto every `w:tc`.

- **Each edge resolves on its own.**
- **Zero is a value, not absence.**
- **The default is the old hardcoded pair** (60/108 twips) so untouched tables export
  byte-identically.
- Precedence cell → **column → row** → table (the narrower statement wins).

### Columns are fractions, and the preview must lay them out fixed

`columnWidths` stores fractions of content width (undefined = equal). **The preview
must be `table-layout: fixed` with a `colgroup`** — browser auto-layout sizes from
content, Word from `w:gridCol`, and the paginator measures these boxes.
`tableGeometry.test.ts` pins: last column takes the rounding remainder; a merged cell's
`w:tcW` is the sum of spanned columns. Text wraps and the row grows (no
`overflow-x-auto`); cells set `overflow-wrap: break-word`.

Widths drag on the page (`TableColumnResizer`): in-flight value local, committed on
pointer-up, delta ÷ preview scale, Escape abandons. `resizeColumn` moves **only the two
neighbouring columns**, floored at `MIN_COLUMN_FRACTION`. `insertColumn`/`removeColumn`
carry widths and per-column padding with them.

### The table's own box, and row heights

`width`/`indent` (fractions of content width) → `w:tblW` + `w:tblInd`. `columnWidths`
are fractions **of the table**. `resizeTableEdge`: right edge moves width alone; left
edge moves width *and* indent.

- **A new table starts at `DEFAULT_TABLE_INDENT_TWIPS` = `QUESTION_LIST_INDENTS[0].left`**
  (flush at 0 hangs in the question number's gutter).
- **Width resolves *from* the indent**: no stored width means `1 - indent`, not 1; the
  pair clamps `min(indent, 1 - width)`. Guarded twice.

### Alignment and indent are alternatives

`align` (`w:jc`) is not `indent`: a centred table stays centred when margins change.
Exclusive by construction:

- `setTableAlign` drops `indent` when centring and stores nothing for `left`.
- `resolveTableBox` reports `indent: 0` for anything but `left`.
- Dragging the **left edge returns `align` to `left`**.
- The preview expresses alignment as `auto` margins; an in-flight edge drag renders as
  `left`.

`TableRow.minHeight` is a floor (`w:trHeight hRule="atLeast"`). Everything meaning
"unchanged" is dropped from the model.

### Everything structural is reachable on the page

Three drags (column boundaries, outer edges, row heights) plus insert/delete for rows
and columns; the panel keeps exact values. Both routes end at the same pure verbs in
`model/table.ts`. Browser-proven rules:

- **Only the pointed-at row and column get controls.**
- **A grip may not be gated on hover** (`pointer-events: none` swallows the
  pointer-down); grips are always live, sized 7px.
- **Horizontal and vertical grips must not cross** — row grips are inset by a grip's
  width.
- **The control layer sits flush (`inset-0`)**; reaching past the table is a
  transparent hover pad's job, at `-z-10` so clicks reach cells.
- **No chip may sit inside the table box.** Deletes take a second lane beyond their
  inserts — rows at `left: -33` past `-16`, columns at `top: -25` past `-9`. The column
  delete once sat *inside* row 1 (`top: 9`), centred on its column: the second click of
  the double-click that opens a first-row cell landed on "Delete this column", and the
  stored table really lost a column. Chrome may never occupy a spot a content gesture
  has to reach. `preview/tableChipPlacement.test.tsx` pins the offsets.

### A rectangle of cells can be swept

`cellSelection` (two corner ids, beside `activeCell`) — ids, not positions, so a
structural edit cannot leave it naming moved cells. A sweep aims `activeCell` at the
anchor; a click collapses the range.

- **`cellRects` uses the browser's own grid placement** (also Word's): a `rowSpan`
  occupies its columns in spanned rows, a covered placeholder occupies nothing.
- **`cellsInRange` expands to a fixed point over merged cells** (Excel's rule). A stale
  id yields the empty range; the panel falls back to the active cell.
- **The page and the panel share the one helper**; align applies through `patchCells`
  in one commit; a button reads pressed only when the whole range agrees.
- **A range paints as one selection**: light fill per cell + one continuous outline as
  inset box-shadow segments; the anchor's single-cell ring is withheld while a range is
  active.
- **In-flight sweep is local state; store written on pointer-up.** Focus cell from
  `elementFromPoint`, clamped to the starting table.
- **The page marquee exempts `[data-table-cell]`**; the "inside an open editor" guard
  tests **`isContentEditable`, not `role="textbox"`** (idle spans carry the role too).
- **Merge over a range is Word's Merge Cells** (`mergeRange`): the top-left cell spans
  the rectangle, every other cell is `covered`, and **its text joins the merged cell, one
  under the other** (`stackCellTexts`, a `\n` per cell, empty cells add nothing). A
  covered cell is emptied as it gives its text up, so Split cannot print a line twice;
  Split (`unmerge`) uncovers the whole rectangle. Merge →/↓ on one cell are the same verb
  over two cells. The cell image steps aside over a range.
- **The range formats as one** (`formatCells`, `commonCellFormat`): its own format bar
  (`Preview.tsx:cellRange`) sets `TableCell.format` on every caught cell in one commit;
  ⌘B ⌘I ⌘U toggle on unless the whole range already has it. No alignment there (T⇤ T↔ T⇥).
- **Clipboard** (`model/tableClipboard.ts`, pure strings, no `DOMParser`): ⌘C over a range
  writes an HTML table (merges kept) and tabbed text; a pasted table — Word/web HTML
  `<table>`, else tabbed text with a tab in it — fills cells from the caret's cell (or the
  range's top-left) and grows rows/columns at the end (`fillCells`, one language side).
  Typing in a cell, the field takes it (`RichTextEditable.onPasteGrid`); otherwise a
  document `paste` listener. Plain lines without a tab stay text in one cell.
- **Right-click inside a range keeps the range** and offers Merge cells.
- **A press off any cell drops the selection**, in the same preview-wide `onMouseDown`,
  *after* the `button` exemption — the resize grips and insert chips are buttons acting
  on the active cell. The selection lives in the store, so no local reset reaches it:
  without this the ring and the table panel stayed locked on wherever the teacher
  clicked next. `clearPageSelection` clears it too.
- **Delete clears the range's contents, in one commit** (`clearCells` → `applyClearCells`),
  never one `deleteTarget` per cell — that would cost one undo per cell.
- **Distribute acts on the range only** (`rangeGridSpan` → `distributeColumns` /
  `distributeRows`, one commit each). Columns: the covered *grid* columns share their
  combined width; every other column keeps its stored number. Rows: each covered row's
  `minHeight` becomes the tallest one's **rendered** height (measured in `#print-root`).

### A cell formats like any other text

`tableCell` is in `isFormattable`; per-run formatting via `textOfTarget`. `CellAlign`
wins over `TextFormat.align` in every backend (absent = left, as Word prints it; `justify` is `w:jc both`,
and "Justify text" never reaches a cell); a
`ColumnsNode` cell's tab stop wins the same way. `model/table.ts` rules: **ragged rows are real**
(`insertColumn` pads short rows first); **a covered cell is neither merge target nor
source**; **one row and one column are the floor**. A covered cell below a merge's first
row exports as a `vMerge` continuation **spanning its merge's columns**
(`body.ts:verticalMergeSource`), or a 2×2 merge leaves Word's row a column short.

### Editing a table: structure in the panel, content on the page

Word's division: insert/delete, align, merge, padding in the panel; typing on the page.

- Table alignment sits outside the per-cell branch, labelled `Table`.
- Padding scope is chosen before the numbers (Cell/Row/Col/All); every field shows the
  effective value and whether inherited; each edge holds a local draft while focused,
  committing on blur/Enter.
- The page reports the clicked cell as `activeCell` on **`onClickCapture`** (cell text
  stops propagation); the active cell takes a ring, not a tint; a stale anchor falls
  back to whole-table actions; missing per-cell controls are explained, not greyed out.
- **Tab walks the table** (`InlineEditable.onTab`): commit and close before the next
  opens; order from the **IR, not the DOM**; covered cells skipped. **Tab in the last
  cell adds a row** (only in the piece holding the table's last row) and opens its first
  cell; Shift+Tab at the start falls through.
- **Arrows leave a cell at the text's edge** (`InlineEditable.caretAtEdge`): left/right
  in Tab order, up/down by grid column (`Preview.tsx:cellInDirection`, merges resolved).
  Cells are opened from outside by `OPEN_FIELD_EVENT` on the idle span, which carries
  the caret end — a synthetic double-click cannot.
- **Delete chips show only while the pointer is on the table** (`TableGridControls`
  `onTable`); the column ✕ straddles the top edge between its inserts. A ✕ in a lane
  above the table sat on the stem's last line.
- **No resize grip runs through a merged cell** (`TableColumnResizer.merges`): a
  boundary inside one is drawn in segments around it.
- **Inserting a table picks its size first** (`ui/TableSizePicker.tsx`, opens downward).
- **Exact sizes in cm** (`BlockEditor.tsx:TableSizeSection`): Column width keeps the
  other columns and resizes the table, cut to the room on the page
  (`setColumnWidthTwips`); Row height is a floor like a dragged one, empty = natural.
  Both act on the grid columns/rows of the active cell or the range.

### Answer lines are a style, not direct formatting

A ruled line is an empty paragraph with a bottom border. `AnswerLine` declares both
`w:between` and `w:bottom` (Word collapses consecutive same-border paragraphs — the
guard asserts the *border*, not `w:p` count) and an exact 24pt line. A named style so
Word doesn't flag direct formatting; deliberately **not** a `NodeStyle`.

### A caption prints above or below its block

`captionPlacement` on table/image/diagram blocks; `below` default and unstored.

- **Resolved once, in the IR.**
- **A caption above must `keepNext`** in the IR (the preview never breaks after it);
  below, the picture keeps with the caption. The `.docx` writes no keep flags (§ *The
  `.docx` breaks its pages where the preview does*).
- Optional and absent by default; the placement control appears only with a caption.
- The table's trailing spacer paragraph stays after the table either way.

### Clipboard (`src/export/clipboard.ts`)

Same IR; writes `text/html` + `text/plain` via `ClipboardItem`. One question at a time
(the Outline ⋯ menu); the whole paper goes to Word as `.docx`. The paste font is the
document's text size (`baseFontSize ?? 11`). Numbering becomes literal text, hung as the `.docx` numbering hangs it (`textNodeHtml`, user u-7gdr): the scheme's `left` as `margin-left`, its `hanging` as a negative `text-indent`, the marker in a box the hang's width for a browser and a `mso-tab-count` span for Word, so the bank's cards and the 題庫 preview (both read this HTML) wrap under the first word, never the number. Every table, figure row and option grid is followed by the 12pt blank paragraph the `.docx` writes (`AFTER_TABLE`). Carries **no page setup, headers, or cover** — pasting must not impose
this document's furniture; the cover cannot be expressed in clipboard HTML at all (the
`.docx` is the fidelity path). A test pins the exclusion.

**Every `ColumnsNode` pastes as the `.docx` writes it** (`columnsHtml`): one `<p>` with
Word's `tab-stops` (the `.docx`'s positions; a hang as `text-indent`) and `mso-tab-count`
spans, never a table. A band row's page number pastes as a Word field (`mso-field-code`)
showing 1. The start screen's thumbnail renders this HTML and lays rows out by inert hooks:
a band's `data-zone` spans, other cells' `--w`/`--x` custom properties.

### An inserted picture is reduced to what the paper can print (`src/export/imageImport.ts`)

**Chinese picture (`ImageBlock.srcZh`, optional, k-0441).** A second `data:` URL printed instead of `src` when the output language is Chinese; English and bilingual keep `src`; size and alt text are shared. Decided once, at the top of `renderWorksheet` (`render/worksheet.ts:withChinesePictures`, structure-sharing, a no-op without the field), so preview, `.docx` and clipboard cannot disagree. It sits inside a block, so it needs no `KNOWN_KEYS` entry (that set is top-level only); no schema bump, no migration. Only `ImageBlock` has it (not `CellImage`). The frozen `src/test/corpus/v1-mcq.json` includes it.


`ImageBlock.src`/`CellImage.src` are `data:` URLs, base64 in the document's own JSON —
what makes a downloaded `.worksheet.json` self-contained, and the whole cost: base64
adds a third again and localStorage is ~5MB **across every document**. So a file is
reduced once, at import, by `prepareImageForStorage()` — browser-only and async (it
decodes and re-encodes through a canvas), hence beside `diagramImage.ts`.

- **The cap is the page, not the insert size.** A figure prints at `widthPx / 96`
  inches, resize is width-only and the column is a hard wall, so the widest any picture
  can print is the widest content column the app offers — A4 at the narrowest preset,
  ~7.27in. `MAX_STORED_WIDTH_PX` = 2200 is that at 300 DPI; `MAX_STORED_HEIGHT_PX` =
  3500 catches a rotated scan. **Never upscales.** Storing the *display* size (420px)
  would print mush, because a teacher may drag a figure larger afterwards.
- **Every judgement is in `planImageImport()`, which is pure** — the canvas work is
  mechanical, and the policy is the part that can be wrong. Unit-testable with no DOM.
- **Within the cap and exportable ⇒ the original bytes, untouched.** The common case
  (screenshots, chart crops). Not re-encoding avoids a generation of loss and keeps the
  ICC profile.
- **Alpha forces PNG; a JPEG stays JPEG; everything else races** PNG against JPEG,
  keeping JPEG only when it wins by a wide margin. The margin is what makes the race
  safe without a content classifier: line art compresses so well as PNG that JPEG
  cannot approach it. **Keeping the source's family unconditionally is the tempting
  wrong answer** — it stored a downscaled 2600px photograph as a 6MB PNG, *larger than
  the file that arrived* and alone past the whole budget, so one insert made the
  document unsaveable. Measured in a browser, not reasoned about.
- **A format the exporter cannot decode is repaired, not merely shrunk**: `DATA_URL` in
  `export/docx/index.ts` matches PNG/JPEG/GIF only, so a WebP does not just take space —
  it fails to export. A test pins the two lists together.
- **An animated GIF never meets a canvas** (`drawImage` takes frame one, silently), and
  GIF exports as-is, so there is nothing to repair at any size.
- **`naturalWidthPx`/`naturalHeightPx` describe the *stored* bytes**, not the file that
  arrived, or the aspect lock and the exporter's EMU maths disagree.
- Browser traps, each silent: **EXIF orientation is applied at decode**
  (`imageOrientation: 'from-image'`) because re-encoding strips the tag and a
  mis-decoded photo is permanently sideways; a white ground goes **behind** the picture
  (`destination-over`) before anything becomes JPEG, or alpha composites to *black*;
  the canvas is drawn at target size, never full size (iOS ceilings fail by returning
  blank pixels, not by throwing); and the output is **decoded again before it is
  stored**, since a quiet failure yields a white rectangle or `"data:,"`.
- **It never throws.** Anything unexpected stores the original bytes: quota is a
  problem a teacher can see, a corrupted figure is not.
- **No schema change and no migration** — this changes the *values* written to `src`,
  not the field's meaning, so v1 documents are untouched. Existing documents carrying
  full-resolution originals are **deliberately not rewritten on load**: that would
  silently mutate a teacher's file and collide with autosave firing only on dirty.

---

## Diagrams

### Geometry in, one image out (`model/diagram.ts`, `render/diagram.ts`)

A `DiagramBlock` models the DSE vocabulary in **unit space** (0..1, origin
bottom-left).

```
Diagram ──diagramSvg()──┬──► preview: live inline SVG
                        └──► rasterize @3x ──► one PNG ──► .docx w:drawing · clipboard <img>
```

Word gets a raster (one image = one object). Rasterizing needs a canvas, so
`export/diagramImage.ts` is a browser-only async pre-pass returning
`Map<blockId, pngDataUrl>`, keeping `buildParts`/clipboard synchronous. No map →
`exportDocx` **refuses to export**, naming the diagram (silently emitting nothing made
a missing figure indistinguishable from one nobody added). `exportDocxBuffer` takes its
map as an argument for tests/scripts.

`collectImages` walks only `rendered.items`; the pre-pass also walks bands, title and
instructions. Not a bug (none of those can hold a picture) — pinned by a test.

Renderer rules:

- **Axis titles lay out outside the plot**: right padding from estimated width, capped
  at `MAX_X_TITLE_SHARE`; `axisTitleAnchor` clamps inside the canvas, never left of the
  arrow tip (lives there because `DiagramCanvas` builds the drag handle from it). A
  stacked y title's *last* line ends above the y arrow tip; `axisTitleStack` is both
  the top room reserved for the extra lines and the lift out of it.
- **Bilingual labels with identical sides print once** (symbols like "AD", "E₀").
- **Every side is cut at its own hard breaks** (`richLines`, fed by `pickSides` — the
  one funnel from `BiText` to drawn lines). Run-aware, so `vertAlign` survives a break.
  `titleRoom` counts lines and `estimateWidth` takes the widest.
- **A one-language paper draws the other side when a label's own side is empty**
  (`pickSides`). So an editor showing one side opens on the words drawn
  (`model/diagramText.ts:shownSide`), and emptying that side removes the label, both
  sides (`editShownSide`: the two canvas text editors and every `fallsBack`
  `BiTextField`). Emptying one side used to leave the other drawing in its place (k-0873).
- **A point's label defaults to `right`** (intersections).
- **Every piece of diagram text is 10pt** (13⅓px — SVG lays out in CSS px, exports at
  96dpi). The title keeps its underline.
- **No `url(#id)` for anything that must print.** One page holds several copies of each
  SVG (sheet, probe, editor), ids collide, and a `<marker>`/`<pattern>` paints with the
  visibility of *its own* ancestors — the first match sits outside `#print-root`, hidden
  in print. Arrowheads are triangles (`arrowheadPath`); the pie's patterns survive only
  via the `body svg pattern *` print rule in `globals.css`.
- **The answer layer is drawn, never measured separately** (`model/diagramAnswers.ts`).
  `answers: 'show'` paints it in `ANSWER_INK`; absent, it and its dependents are skipped.
  Layout always uses the whole diagram, so student and teacher frames are identical. The
  flag rides `DiagramNode.answers` (teacher walker, answer key); each export builds its own
  PNG map from its own mode, so a student file cannot reuse a red picture.
- **The ground is white unless the copy sits on the paper** (`DiagramSvgOptions.ground`,
  k-0820). The default draws a box-sized white rect first, byte for byte as before. `clear`
  drops it (and the white that only stands for paper: flow boxes, a pie's white and
  patterned slices), so the watermark shows through: the page and print always
  (`diagramNodeSvg`, `AnswerGraphView`), the `.docx` when it prints a watermark
  (`exportGround`, which also skips `rasterize`'s white canvas fill). White that hides
  something stays (forum bubbles, stakeholder boxes, label halos). Copy for Word, the
  graph library and thumbnails stay white: a transparent PNG loses its black lines on
  Word's dark-mode page, a risk only a watermark is worth. Uploaded pictures are never
  touched; their own white still covers the mark.

### A diagram's words live inside its own image

`title` is the diagram's **only** label — drawn into the geometry, rasterized into the
same PNG. `titlePlacement` (`above` default, unstored) picks the side. A `DiagramBlock`
has **no `caption`** and `DiagramNode` carries none — a caption paragraph is what let
the words drift from the figure.

**Edited in the sidebar and nowhere else.** The canvas draws the title but it is inert
there (`applyDrag`/`deleteHandle` return unchanged for a `diagramTitle` handle). No
`titleOffset` — the box is sized around the title.

**`diagramSize()` measures the box from what is drawn.** The plot keeps `PLOT_ASPECT`;
each side grows by exactly the room its text needs.

- **Width stays the teacher's number, floored by what the title needs**
  (`titleWidthFloor`). A teacher's crop bypasses the floor.
- **The printed size follows the labels** — renaming an axis reflows the page; the
  accepted cost of never clipping and never padding.
- **Every writer re-measures**: factory, panel width field, panel title field,
  `applyResizeBlock` (a drag re-measures, never scales the old ratio).
- `model/edits.ts` and `model/factories.ts` take a value import from `render/diagram`
  (safe: `render/diagram`'s only value import from `model/` is `model/diagramAreas`,
  which itself imports only types).
- `titleRoom()` is shared by the projection and `diagramTitleAnchor()`, reserved on the
  title's own side only; a title below is measured back from the canvas edge.

`DIAGRAM_TEMPLATES` ships ten starting shapes. A template is only an initial value.

### A teacher can crop the frame, and the frame is the printed size

`Diagram.crop` is four pads from the plot's edges to the canvas edges (px at nominal
size), replacing **every** derived pad when present. Absent means measured — untouched
documents render byte-identically (pinned by a freeze test).

- **Photo-crop semantics**: the plot keeps its printed size and 4:3; committing writes
  `crop` *and* `widthPx`/`heightPx` in one change.
- **A crop must not move the content**: title and axis titles anchor to
  `Projection.frame` (where measured edges would sit). Under auto sizing `frame` equals
  the real edges. A too-tight frame visibly clips — deliberately not prevented.
- **Cropped, the size ignores language** (a chosen frame must not resize on language
  switch).
- **The crop workspace is the same renderer**: Crop mode redraws with pads inflated by
  `CROP_MARGIN` (a step size, not a ceiling); workspace height comes from `diagramSize`
  on the inflated crop, **not** stored height plus margins.
- **Frame gestures follow canvas rules**: in-flight rect in state, one commit on
  pointer-up, release recomputes from the gesture, no-travel commits nothing. Grips
  clamp against the plot.
- **Crop is a mode**: entering clears selection and caret; every shortcut but Escape is
  inert; "Auto frame" drops the crop.

### A pie chart is a diagram variant, and its slices are data

`Diagram.pie` (optional) makes the diagram a pie chart: `diagramSvg`/`diagramSize`
branch, the axes fields are ignored, and the whole block pipeline — one PNG, resize by
re-measure, title mechanism — serves it unchanged. Modelled on
`real_life_reference/Pie_chart.png`.

- **The printed percent is derived** from `slice.value / total`, never stored — values
  may be raw figures or percentages and the labels come out right either way. One
  decimal at most, trailing `.0` trimmed.
- **Slices draw clockwise from 12 o'clock in array order**, filled with cycling
  monochrome patterns (white → hatch → grey → dots); labels sit on the slice centroid
  with a white halo (`paint-order: stroke`) so hatching cannot run through the letters.
- **The axes canvas never opens for a pie** (guarded where `drawingBlockId` resolves in
  `EditorApp`) — slices are edited in the sidebar panel (`DiagramDataFields.tsx:PieSliceFields`), name + share
  per row. Slice edits never re-measure: labels draw inside the circle.
- **The pie's title is bold and not underlined** (the reference pie's own setting);
  a lone slice draws as a `<circle>` (its wedge path would collapse), zero-value slices
  are skipped, and an empty pie stays visible as a bare circle.
- **A long pie title wraps at the chosen width instead of flooring it**
  (`pieTitleLayout` → `wrapRichLines`): the reference headline cost 490px on one line,
  which was the smallest pie a teacher could make. The title keeps its size and takes
  more lines; the only remaining floor is the widest unbreakable word (Latin breaks at
  spaces, CJK per glyph — the same `estimateWidth` metric, or size and drawing would
  wrap differently). Size and SVG wrap through the one function, at the **nominal**
  width, so the 3× raster cannot re-wrap. Axes diagrams keep `titleWidthFloor`.
- Inserted as the `pie` template; **picking a template now re-measures the block** (the
  shapes disagree about their box — a pie is square-ish, the axes plots 4:3).

### A flow chart is a diagram variant, and its layout is measured

`Diagram.flow` (optional, like `pie`) makes the diagram a production-chain flow chart
(`real_life_reference/flow1–4.png`): boxed stages joined by labelled arrows, riding the
whole block pipeline — one PNG, re-measure sizing, the title mechanism — unchanged.

- **Placement is slot-based, never free**: a `FlowNode` names a column and a row; boxes
  are measured from their own text, column gaps grow to fit the widest adjacent-column
  label, and stored col/row values need not be contiguous (layout compacts them).
- **A column's boxes share one width** (its widest boxed stage), and the column
  **centres on its boxed stages** — a bare-text annotation ("increase in inventory
  $50") hangs off the stack without fattening the boxes above it or pulling them off
  the chart's midline. Both rules are the reference's own.
- **Arrows name node ids**; an absent endpoint is an open end drawing an entering or
  leaving stub, whose length grows to carry its own labels. **Two label slots**
  (`label` above, `labelBelow`) because the reference stubs use both at once ("$200"
  over "raw materials"); on a mostly-vertical shaft they read as right/left. A
  diagonal shaft widens the clearance by its own rise across the label.
- **Arrows aim at box centres and stop at the wall** (`flowEdgePoint`): each end sits
  where the centre-to-centre line crosses that box's boundary, which is what staggers
  two arrows entering one stage along its edge instead of stacking both arrowheads on
  the midpoint.
- **The natural layout scales uniformly to the stored width**, photo-style, fitted and
  centred against both stored dimensions — a flow chart's natural width is set by boxed
  prose, and the reference figures are wider than the text column often enough that
  shrinking the whole picture is the only honest way to honour the teacher's width.
  Every flow edit re-measures (a longer stage name changes the aspect).
- **A flow chart opens its own editor, never the axes canvas** —
  `components/editor/FlowCanvas.tsx`, reached like the axes one (thumbnail, panel
  button, double-click on the page; `EditorApp` picks the surface). Direct
  manipulation over the real SVG: a drag commits a **column + insertion index**
  (`model/flowEdits.ts`, pure and tested), never a pixel position; past the outermost
  column means a new one. Arrows are drawn box-to-box (release on empty paper = open
  stub); text is retyped where it prints. Canvas house rules apply: commit on release,
  a dragged box deselects itself, hit-testing reads `flowChartLayout()` — the exact
  rectangles `flowSvg` drew. The sidebar keeps only the way in plus a summary.
- **An arrow gesture touching the empty-chart placeholder creates the first stage**
  and connects the stub to it — the reference's entering "$200 raw materials →"
  exists before its chain does. A gesture wholly inside the placeholder draws nothing.
- **"Clear chart" empties boxes and arrows in one commit**, behind a two-click armed
  confirm — undo lives in the page's keyboard scope, unreachable while the canvas
  modal owns it.
- The `flow` template ships invented wording — the reference charts are past-paper
  questions and must not ship. An empty chart stays visible as one empty stage box.
- **The circular flow and the stage charts (k-0588)** add four optional fields, each
  absent in every chart drawn before them: `FlowArrow.dashed` (the money flow),
  `FlowArrow.route` `above`/`below` (a right-angle loop over or under the chart; ignored on
  a stub), `FlowChart.layout` `grid` (`row` is shared by every column, compacted like
  columns, each box centred in its cell, two boxes in one cell stack) and `FlowChart.key`
  (dashed / solid words, drawn over the top-right corner). **Loops store only their side**
  (`render/diagram.ts:layoutFlowLoops`): on a side, the narrower span takes the inner lane,
  equal spans keep stored order (first inside); where loops meet one box edge, those heading
  left attach from the left, those heading right from the right, innermost nearest the
  other box, so loops never cross; a lane clears every box under its span plus the words
  riding the lane inside it. **Two straight arrows between the same two boxes run side by
  side** (`FLOW_PAIR_GAP`, on a side fixed by the pair, so opposite arrows land on
  opposite sides; their words sit outside the pair); a lone arrow is offset 0 and drawn
  byte for byte as before — this is the one change to how an old chart prints, and only
  where it had arrows drawn on top of each other. A chart using any of the four fields is
  written at schema 4 (§ Schema evolution). Edits: `flowEdits.ts:moveNodeToCell` (a grid
  drag; onto a box swaps) and `:setFlowLayout` (into the grid, each column's boxes take
  rows 0, 1… from the top). The editor's templates `circular-flow` and `production-stages`
  draw HKDSE 2026 P1 Q5 and 2014 P1 Q10's figures in invented wording.

### A forum figure is a diagram variant, and its bubbles are data

`Diagram.forum` (optional, like `pie` and `flow`) draws the "views expressed in a
forum" stimulus both reference DRQs print (`real_life_reference/2023_essay.png`
Source B, `2025_essay.png` Source C): speech bubbles with pointed tails around a
central illustration, riding the whole block pipeline — one PNG, re-measure sizing,
the title mechanism — unchanged.

- **Placement is slot-based, never free**: a bubble names one of four corners
  (`ForumSlot`), boxes are measured from their own wrapped text, and the tails are
  derived from where the picture actually is — so re-wording a view reflows the
  figure instead of stranding a tail.
- **The layout is computed at the stored width — deliberately not the flow chart's
  photo-scale.** Bubble prose has no natural width of its own (it wraps at whatever
  the box gives it), and scaling shrank the words with the figure: a 400px forum
  printed ~6pt bubbles beside 10pt diagram text everywhere else. At the stored width
  every glyph stays the diagram's one 10pt size, and a narrower figure honestly costs
  more wrapped lines, never smaller type.
- **A bubble's width is the teacher's, its height is measured**: `ForumBubble.width`
  is an optional fraction of the figure's width (absent = the reference share),
  dragged by the bubble's **inner** edge on `ForumCanvas` — the outer edge is the
  slot's anchor and never moves, and the drag clamps against the row-mate so two
  bubbles cannot cross. The text re-wraps live during the drag; the store is written
  once on release, re-measured (canvas house rules).
- **The stored width is the wrap target; the drawn box hugs the widest wrapped
  line.** Drawing the full target framed the wrap's leftover as a blank right margin
  — a shape no reference bubble prints. Because the box hugs, the forum wraps and
  measures with its own per-character metric (`forumTextWidth`, Times advances
  bucketed by class) rather than the shared flat-rate `estimateWidth`: there a
  coarse estimate costs whitespace, here it is a visibly wrong box. The hug keeps a
  small cushion for the metric's residual error.
- **Speaker and body are separate fields**, because the papers format them
  differently (the speaker line is underlined, the body is not) and a derived split
  would break on a speaker whose name holds a colon. Each bubble's outline is **one
  closed path** — box border and tail share a stroke, so the join cannot seam.
- **The central picture is part of the diagram**, a `data:` URL with its natural
  size (`ForumImage`, reduced by `prepareImageForStorage` like every stored
  picture). It rides *inline* in the SVG — not an external reference, so the
  rasterizing canvas stays untainted — and lands in Word inside the same single PNG,
  painted first so a tail tip overlapping its edge draws over it. A forum with no
  picture still draws its bubbles, tails pointing at the middle.
- **The forum opens its own canvas, never the axes one** (`ForumCanvas`, reached
  like `FlowCanvas`): the one geometric decision — bubble width — is dragged there,
  hit-testing `forumChartLayout()`, the exact rectangles `forumSvg` drew. Everything
  else is data in the sidebar panel (`ForumFields` — speaker, view, corner,
  add/remove, picture import). Every forum edit **re-measures**, unlike a pie's
  slices: bubble text sets the boxes' heights and the picture the middle row.
- The `forum` template ships two bubbles with invented wording and no picture — the
  reference figures are past-paper questions and the illustration is the teacher's
  own clipart. An empty forum stays visible as one empty bubble.

### A data chart is a diagram variant, drawn from a table of figures (k-0474)

`Diagram.chart` (`DataChart`): `kind` bar | line, `categories` (BiText), up to 4 `series`
(`label`, not `name`, which the text census skips; `values` with `null` for a missing figure),
optional `yTitle` / `xTitle` and a pinned `yMin` / `yMax` / `yStep`. It is panel only, like the
pie (`isPanelOnlyDiagram`, `DiagramDataFields.tsx:DataChartFields`). `render/diagram.ts:chartLayout`
picks round steps through zero, so a negative bar hangs below the baseline. Long category labels
wrap. A legend is drawn only with 2 or more series. Fills and line dashes are black and white,
for print. A missing figure leaves no bar, or a gap in the line. It rasterises to one PNG for the
`.docx`, like every diagram. A document holding a chart saves at schema 3.

### A stakeholder diagram is a diagram variant, laid out from its order (k-0469)

`Diagram.stakeholder` (optional, like `pie`) draws the DRQ's 持份者圖示: the issue in a
bold, rounded box in the middle, a box per stakeholder around it (name bold, view below,
either may be empty) and a link from the issue to each, riding the whole block pipeline
— one PNG, re-measure sizing, the title — unchanged.

- **Placement is derived, never stored**: a 3 × 3 grid with the issue in the centre cell,
  and `stakeholderCells(count)` gives each count (1–8, `MAX_STAKEHOLDERS`) a fixed,
  balanced set of the outer cells, filled in list order. A top or bottom row whose middle
  cell is empty gives its two boxes half the row each. Reordering is the only placement
  control, so nothing can overlap and nothing goes stale when a box is rewritten.
- Laid out at the stored width, as the forum (10pt, a narrower figure wraps more), with
  the forum's per-character metric; boxes hug their text up to their column. Its wrap
  keeps closing punctuation (。，、」) off a line's start (`wrapRichLines`'
  `noStartPunctuation`, on for this variant only, so no older figure rewraps).
- Links: `fromIssue` (absent, the default), `toIssue`, or `lines`; each is the segment
  between the two boxes' edges along the line joining their centres.
- **Panel only, no canvas** (`isPanelOnlyDiagram`, shared with the pie): `StakeholderFields`
  edits the issue, the boxes (add, ↑ ↓, remove) and the links; every edit re-measures.
- **It raises the written schema to 3** (§ Schema evolution): every build before it reads
  the figure as empty axes. Insert → Source… (`insertEntries.tsx`) starts a source with a
  table, this diagram (centred) or text (`factories.ts:createSourceWith`).

### Drawing (`model/diagramDraw.ts`, `components/editor/DiagramCanvas.tsx`)

**The canvas owns the geometry; the panel owns everything else** (Template, Width, Alt
text, Caption + the thumbnail that opens the canvas). `showOrigin` and free-label
align/italic live on the canvas; an axis title deleted to nothing gets a "Name the
x-axis" affordance.

Handles draw in a separate `pointer-events-none` SVG **over** the real one, so the
geometry underneath stays byte-identical to what exports.

- **The projection is shared, not re-derived**: `diagramPlot()` returns the projection
  `diagramSvg()` uses (with inverses `ux`/`uy`); label anchors are exported from the
  render module and fed to `hitTest`.
- **One drag is one save, and so one undo step** (`components/editor/canvasDrag.ts`, k-1007) —
  the canvas draws from its own copy mid-drag and calls `onChange` once, on release: its
  owner may be the worksheet store, a saved graph or a studio draft, each with its own
  history. Esc, `pointercancel`, a drag back to its start, or a block changed underneath it
  save nothing. `onChange`'s second argument names a run: arrow-key nudges of one selection
  join one step, two drags never do.
- **Gestures replay from geometry captured at pointer-down** — idempotent, never
  accumulating.
- **A near-flat line straightens itself** (`snapToAxis`, ±5°, judged in **screen
  space** — the plot is wider than tall, so unit space disagrees). **Shift turns the
  assist off.** Point-snapping wins over it. An orange guide reports it.
- **Any text is edited where it is drawn** — double-click opens a caret
  (`handleText`/`setHandleText` are the one address); a `curve` handle carries no text,
  so double-clicking a line adds a kink while double-clicking its name retypes it.
- **A label's hit target is its drawn box, not its anchor** (`LabelAnchor.box` carries
  `getBBox()`).
- **A drag lets go of what it moved**: press arms, ~4px begins, release deselects a
  single dragged element. Multi-element selections survive their drag.
- **Cursors are bucketed in screen space** (`cursorFor`); the wrong y negation swaps
  the two diagonals.
- Hit-testing prefers handles over bodies, topmost among bodies; text competes with
  vertices. Snapping catches intersections and points, stores nothing,
  and skips the dragged point or curve and all it places (`diagramAnchors.ts:withFollowers`); only a
  lone point, end or corner catches, never text or a whole shape (`snapDrag`); `pointAt()`
  selects an existing point rather than stacking a twin.
- `⌘C/V/X/D` use a **canvas-local clipboard**; `pasteInto` re-ids and offsets, and
  paste selects what it created.
- The stage renders at a zoom multiple (default 2×); zoom scales display only,
  asserted by comparing path data across zoom.
- **Geometry tracks what it measures** (`model/diagramAnchors.ts`): a point's `anchor`,
  a curve's `derive` and a span's ends are relations; `resolveDiagram` writes their
  current value into `at`/`points` on render and on every canvas commit, so an older
  build draws the last shape. Cycle-safe (a loop keeps the stored value). Dragging a
  relation's object detaches it (a numeric level moves its number; a `shift` copy
  changes its `by`); releasing a point or span end on a crossing attaches it; deleting
  what one names freezes it (`detachRelations`).
- **The shift arrow follows too**: "Shift a copy" stores `DiagramArrow.follows` (the copy's
  id); `resolveDiagram` redraws it between the source and copy (`shiftArrowEnds`), plus a
  `followOffset` a whole-arrow drag writes. Dragging an end, or losing the copy, detaches it.
  Templates draw theirs with `shiftArrow` (the offset centres it where the template put it);
  a template saved before keeps its fixed arrow (`src/render/diagramTemplatesStored.frozen.json`).
- **`{ on, y, last }`** reads the last place a curve reaches a height: the far end of an
  import quota's flat step, which the template's Q_A span measures. Written at schema 2.
- **A shifted copy is `shift`, not `parallel`**: D₁ or S₁ = S + t is the source's own
  points moved by `by`, so it keeps its length and follows the source (a tax stays t
  when S is dragged). `parallel` is a line through a place, across the plot unless `ys`
  bounds its heights (a short TOT guide).
- **An axis span rests outside its axis, past the tick labels** (the schemes' P₀→P₁ and
  Q₀→Q₁ arrows). The clearance is measured from the tick text (`axisSpanClearance`) and
  handed to `spanGeometry`, so canvas hits match the drawing; `offset` is measured outward
  from that rest. The measured pads (`diagramSize`, `diagramPlot`) include the span and
  its label; a crop still replaces them. A canvas commit that changes the measured size
  (a span dragged further out) re-measures the block; other commits keep the stored size.
- **Templates are written in relations** (`diagramTemplateKit.ts`): anchored equilibria,
  derived curves, spans and Shade presets, resolved once by `finish` so the stored
  `at`/`points` are right for builds that ignore relations. The Shade menu reads a
  shift/parallel pair (S₀, S₁) and an MR derive (D, MR) as settled roles
  (`relationRoles`), so a template's presets add without the picker.

### Every label moves, and stays attached

All seven text kinds drag. Only free `DiagramLabel`s store absolute positions;
everything else stores an **offset from its own anchor**, so re-dragging a curve
carries its name. A drag accumulates the pointer delta onto the offset; tick labels
slide along their own axis only; axis titles nudge inside their reserved room. A point
label: eight compass slots (`labelSide`) or a free-drag `labelOffset` that supersedes
them; picking a side clears the offset. Deleting anchored text deletes the text, never
its anchor. A sloped curve whose named end lies on the y-axis (a CPF
tangent once B nears the axis) mirrors its name's push into the plot (`curveLabelAnchor`);
a flat line keeps its name outside, where a tick's goes.

### A shaded area is references, not coordinates (`model/diagramAreas.ts`)

`Diagram.areas` (optional — older diagrams have none and render byte-identically, pinned
by `src/render/diagramAreas.test.ts` against SVG frozen before areas existed). A `band`
is the region between two edges (a curve, or a level taken from a point or a crossing)
across an x-range, so it re-derives when its curves are dragged; `vertices` is the free
fallback. The four welfare presets (CS, PS, DWL, tax revenue) are bands built by
`presetArea`; total revenue is a band too (x-axis to E's price, y-axis to E's quantity).

- **Revenue gain/loss is its own reference** (`revenue: { change, from, to }`, wins over
  `band`/`vertices`): the new P×Q rectangle less the old (gain) or the reverse (loss),
  derived every render by `rectangleDifference`. So it stays right when a drag flips the
  direction — one rectangle when P and Q move oppositely, an L (one 6-vertex polygon,
  one label) when they move together, nothing when covered. A band cannot say this: a
  stored band would be wrong the moment E₁ crosses E₀'s price.
- **Patterns** (`pattern`, `density`; absent = the original `/` hatch at 5px): a hatch
  draws `/`, `\`, both, `-`, `|` or dots in the palette's ink, dense = 3px
  (`areaFillMarkup`). Absent and explicit defaults render byte-identically (pinned).
  New presets are hatched in distinct patterns (`newPresetArea`); `presetArea` — what
  older documents were built from — is unchanged.
- **The catalogue** (`model/diagramPresets.ts`): each preset names the roles it needs;
  the menu fills them by guess, or opens a picker when a role has several candidates,
  and a preset that cannot be drawn says why. Presets are bands of references only.
  A price given by a point (not a drawn line) needs the `{ on, y }` anchor.
- **`band.cap`** (optional) trims edge 0 toward edge 1 — at each x, edge 0's height is
  the median of edge 0, the cap and edge 1 — so a burden-plus-triangle is one area.
- **Leader labels are placed in `areas` order**, each clear of the earlier ones.

- **Fills draw first, labels last**; hatch is explicit clipped lines, never a `<pattern>`
  (ids collide between the inline SVGs on one page). Literal hex, as all paper paint.
- **Label = centroid + `labelOffset`** (`areaLabelAnchor`, shared with the canvas).
- **Colour is a named key** (`color`, absent = grey), mapped to hex by `AREA_PALETTE`:
  the shade's tint and the hatch's ink. Tints step down in lightness so a monochrome
  photocopy still tells them apart. Grey is the old `#d9d9d9`/`#000` — byte-identical.
- **A label that does not fit goes out on a leader** (`areaLabelLayout`). Fits = the
  estimated text box (capitals at 0.65em) plus 3px each side, centred on the centroid,
  lies inside the region. `labelPlacement` (absent = `auto`) can force `inside` or
  `leader`. The decision reads only the region and the text, never the offset, so a
  drag cannot flip it. A leader label sits at centroid + `labelOffset`, or undragged at
  `placeOutside`'s spot (clear of the region, inside the plot; cost = curves/labels the
  box touches, then those the leader crosses before entering); the canvas seeds that
  spot into `labelOffset` before a drag (`areaLabelSeedOffset`) so it does not jump.
- **The leader**: a thin ink line and an `arrowheadPath` triangle. The tail is the
  label's ink box point nearest the target, 2px off (it follows a dragged box's edge);
  the tip is 10px (× scale) inside every edge, on the way to the centroid — or, in a
  region too small, 1px short of its deepest point (`deepestPoint`), never on a curve.
  Pinned: `src/render/diagramAreas.frozen.json`, written before either feature existed.
- **Deleting what an area leans on freezes it** into vertices at its last shape
  (`detachAreas`, run by `deleteHandle`); copying an area without its curves does the same.
- A `curved` curve is read as drawn: `model/diagramAnchors.ts:curvePath` samples its spline
  with y scaled by the plot's real height ÷ width (`plotAspectOf` of the shared projection,
  passed by the renderer and canvas; 3:4 when absent), and heights, crossings, pins and area
  edges all read that path, so a mark on a U-shaped MC sits on the line.

**Shifting a curve** (`model/diagramShift.ts:shiftCurve`) adds a translated copy
(trimmed to the plot, never clamped, so the slope survives), a shift arrow and, where
the copy meets the original's counterpart, a `DiagramPointMark` with drops and
P/Q ticks — the template convention. Numbered after the copy (D₁ → P₁, Q₁), else the
next free number. Both it and the original equilibrium are anchored to their crossings.

**Equilibria ship unnamed.** Templates and `shiftCurve` give a crossing point its dot,
drops and ticks but no `label`; the point inspector's "Label E₀" button names it
(`nextEquilibriumName`), and a first name is placed by `equilibriumLabelSide` — right of
the dot unless a curve runs through that spot. The side is stored, so a saved label
never moves on its own.

---

## The LQ mode (Question-Answer Book)

Everything here is opt-in data, so a document using none of it exports byte-identically
(asserted: no `LqAnswerLine` in styles.xml, no anchors in the header).

### The booklet is a 10pt document

`Worksheet.baseFontSize` (points, absent = 11, in `KNOWN_KEYS`); `lqMock` and `paper1`
both seed 10 — the two papers of one mock read at one size. The teacher picks 10, 11 or
12 in Document setup (`withBodyTextSize`, one commit); 11 is stored as absence, so a
document set back to 11 exports as if never touched. A
**document** property, not per-element formatting (seeding `TextFormat` per element
would revert on the first typed question). Three consumers: `buildStylesXml` scales
docDefaults/`Normal`/body-sized styles (display styles keep their sizes); the preview
sets the same size on `.paper` sheets *and the pagination probe*; `renderCover` prints
"INSTRUCTIONS" at it. **The fixed 12pt line does not shrink** — `exactLineFor` clamps
everything ≤11pt to 240, and the preview's `formatStyle` mirrors the clamp. A 12pt
body stays on 240 too: the body styles state the fixed line, not `exactLineFor(base)`.
Set solid, descenders meet the next line's CJK tops, but nothing clips (rendered in Word
and LibreOffice); a 262-twip line would change every page count and answer-space fill.
Only an element that stores `fontSize: 12` (the cover's "INSTRUCTIONS" label at a 12pt
base) takes the scaled line. Cover lines that must not follow the body size store their
own 11pt.

### The dotted answer line is a different primitive

`answerSpace` is **not** `answerLines` with a flag: the mechanism (dotted underline
over a right-aligned tab vs a paragraph bottom border), the pitch (22.1pt vs 24pt) and
the Word style all differ.

- **The pitch is measured**: `LQ_LINE_PITCH_TWIPS` = 442, spelled as **one exact line
  box** (an auto line is whatever the renderer's metrics say — the disagreement the
  fixed-line model exists to prevent).
- **The tab stop is the live content width.**
- **The tab run restates `w:u w:val="dotted"`** — Word underlines a tab only when the
  run wearing it is underlined.
- **The style is emitted only when the rendered IR uses an answer space** (an answer
  space also comes from a question part; keying on layout alone shipped a dangling
  style reference).
- The preview draws `border-bottom: 1px dotted` rows at the same twips;
  `scripts/lq-pitch.py` measures the rendered pitch.

### Answer space lives on the part, and also in the flow

`QuestionPart.answerSpace` / `QuestionSubPart.answerSpace` (optional line counts) print
dotted lines directly after the part/sub-part; the flow-level `answerSpace` element
remains the shape for whole-sheet runs. Absent prints nothing.

**The LQ fixture starts each question at a page top, by explicit break** — the
reference's own convention (`scripts/lq-fixtures.test.ts`). Without breaks the backends
still agree: the space breaks between lines on screen as in Word (§ An item breaks
where Word breaks it).

### A graph answer space is blank axes, one image, whole lines

`answerGraph` (`AnswerGraph`, on the question/part/sub-part beside `answerSpace`) prints
blank axes — labels, optional "0", optional grid, never curves (a pre-drawn curve is a
diagram) — after the owner's text and before its dotted lines.

- **Its own IR node, not a diagram** (`AnswerGraphNode`): a diagram's box is measured
  from its plot aspect; this box is set by lines and column share. It rides the diagram
  pipeline anyway: `render/answerGraph.ts:answerGraphSvg` → the same PNG pre-pass, keyed
  by a content key in the same map, one inline picture in Word, one `<img>` on paste.
- **Height is whole 12pt lines**: one paragraph, `w:line` = lines × 240, `atLeast`; the
  picture is `ANSWER_GRAPH_INSET_PX` shorter so the line never grows. Width is a share of
  the live text column (`answerGraphBox`, shared by all three backends).
- **One node, so it never splits**; the part text before it keeps with it.
- **Arrowheads are triangles, not `<marker>`s** — a marker resolves by document-wide id,
  and a copy outside `#print-root` is hidden in print (§Geometry in, one image out).
- It is writing room: `omitAnswerSpace` drops it.

### A section can carry its derived total

`section.showMarks` appends the derived "(44 marks)" suffix as `partHeader` does — the
QAB numbers 1..14 across three sections, so the marks cannot ride on a restart-bearing
element. The QAB's sections set `restartNumbering: false`.

Both headings build that line in `src/render/worksheet.ts:markedHeading` (u-d4n6). The
suffix run copies the formatting of the last visible authored run (not its `vertAlign` or
`fraction`), so a heading resized by selecting its words takes its marks along; a heading
sized as a whole needs nothing, since every backend applies `format` to every run. The
node carries `segments` beside `edit`: the page's editable field holds the authored text
alone and the total prints beside it. Without them the field held the printed line and the
first keystroke stored the total into the heading.

### Fill-to-page: the count is the paginator's output

`answerSpace.fill` inverts the sizing: `lines` becomes the **resolved** value the
paginator last wrote.

- **Resolution is a single pass over the packed layout** (`resolveFillCounts`): a fill
  absorbs its sheet's slack and *ends* the sheet — no fixed-point iteration. First fill
  takes the slack; a second gets the floor.
- **The packer places a fill by intent, not measured height** (`PackItem.fillsPage`) —
  its height is only the last-resolved count, and packing by it gave two stable states.
- **The resolved count is written into the model** by `resolveAnswerSpaceFills` — the
  one deliberate bypass of `commit()` (derived, must not spend undo entries).
  Double-gated by value comparison in the effect and the store, which stops the
  measure → write → measure loop. Written into the model so exporter/clipboard/
  thumbnails read the number the preview resolved.
- **Nothing may follow a fill**, or the backends disagree about the booklet's length:
  the preview ends the sheet at the fill and opens a new one for the next item, while
  Word — which knows only the resolved line count — fits that item onto the same sheet.
  A closing line belongs *above* the space, which is the reference's own shape.
- The page withholds the resize handle on a fill element; the outline shows a "fills
  page" pill.

### Per-page furniture is one running header of anchored shapes

`worksheet.pageFurniture` (`frame` + `marginNote`, in `KNOWN_KEYS`) reproduces the
reference's page frame and rotated margin sentences as anchored shapes in **one running
header** (the reference's 21 headers exist only to vary incidental apparatus).

- **Geometry is measured out of the reference's `header2.xml`** and shared through
  `model/pageFurniture.ts` (`furnitureBoxes`), positioned `relativeFrom="page"`,
  resolved from live page setup.
- **The furniture forces a header part** even when no band would print, rides on the
  page-1 part whatever the band state, and the cover stays frame-free (its section
  carries no header reference).
- The preview mirrors it as an absolutely positioned per-sheet layer — deliberately
  **not** `data-print-hide` (the one on-page layer that must print).
- **The margin note's direction is per script**: Latin is *rotated* (`vert270` /
  `rotate(-90deg)`); Chinese stacks upright glyphs (`vert="eaVert"` /
  `writing-mode: vertical-rl`, no rotation). `upright="1"` belongs to the rotated case
  only. An upright strip must be wider than a rotated one (`noteWidthVertical`, via
  `furnitureBoxes` so both backends resolve the same box), growing away from the text
  column. LibreOffice mis-renders `eaVert` — the preview is the surface to check
  Chinese notes on.
- The same sentence prints a third time, horizontal, below the frame's bottom edge, in
  the same running header.
- **The frame is the writing area in both backends**: the paginator gives back the band
  where the frame closes above the bottom margin (`frameBottomIntrusion`), and the
  `.docx` body section raises its bottom margin by the same amount (`bodyMargins`).
- **Wording is authorable with a neutral default** ("Do not write in this margin.") —
  the reference's own sentence is rubric. The phrase blocklist pins it.

### The booklet's running footer is part of its shape

`qabFooter()` seeds `lqMock` with the reference's footer: paper code + live page number
left (9pt), bare number centred (14pt). Both are the existing `pageNumber` band field —
authored prefix around the derived number, live `PAGE` fields.

- **A QAB always prints its footer and never offers a header.** `isQabDocument()`
  (furniture present) is the switch; `DocumentSettings` **withholds** the header
  section and the footer toggle, with a sentence saying why.
- **The cover is page 1, and the preview must count it** — Word's `PAGE` field counts
  the cover's sheet but the paginator never sees it, so the preview's band numbers add
  the offset back.

### The document type leads the wizard

`NewWorksheetOptions.documentType` — `classroom`, `paper1`, `lqWorksheet`, `lqMock` —
is asked **first**, as cards, deriving cover, sections, furniture and seeding. The
older `cover` option maps onto the type.

- **`paper1`**: Paper 1 cover, running footer, derived lead-in, "END OF PAPER", **no
  sections** (the reference runs unbroken). Prints on the booklet's fixed margins
  (`QAB_MARGINS` — the P1 reference layout uses the identical numbers; withheld in
  Setup → Page and the wizard) and its own indent scheme (§ `listIndentScheme`).
- **`lqWorksheet`**: dotted answer space, no exam apparatus.
- **`lqMock`**: Paper 2 cover, Sections A/B/C with derived totals and continuous
  numbering, the "Answer any ONE question." note, page furniture. Closing lines are
  seeded as ordinary text elements (bold centred "END OF SECTION A/B" / "END OF PAPER";
  Section C has none; Chinese 甲部完／乙部完／試卷完), and the sample question lands
  inside Section A before its END line.
- **Both LQ types seed one sample question** (`seedSample`, on by default, invented
  wording) — an empty LQ document hides its whole point. The harness fixture opts out.

### `scripts/lq-verify.mjs` is the booklet's harness

Asserts the **page count** in all three backends, rasterises a pure answer page against
the reference's page 10, measures the dotted pitch (`lq-pitch.py`), and asserts the
browser's resolved fill count equals the stored count (= the preview and the paper
agreeing about the last sheet). Copyright guards mirror the cover's.

- **A pitch failure is checked against the renderer first** (k-1001). LibreOffice 7.4.7 (Zo)
  ignores an exact line height on a line holding only a tab, so it prints our answer lines
  about 13pt apart whatever the file says; a bare control file with none of our styles does
  the same. Only when that control fails too does the harness measure a copy of the export
  with one letter on each answer line; the expected 49px never moves.
- **The fixture names seeded elements by their text, never by position.** It once
  destructured the first four flow entries as `[secA, secB, secC, note]`; when `lqMock`
  gained its closing lines every position shifted by one, three landmarks fell out of
  the flow and appended as a phantom trailing sheet, and the harness reported a stale
  page count for weeks. A lookup throws instead of quietly building the wrong booklet.
- **`EXPECTED_PAGES` is restated, not derived** — a booklet is a length claim, and a
  count computed from the model under test would agree with any regression.

---

## The MCQ paper (Paper 1)

Seeded by `paper1Layout()` / `examFooter()`, all editable afterwards.

### The lead-in counts the questions, and the count is derived

The `questionCount` layout element: **authored `prefix` · derived number · authored
`suffix`** (the `BandField` decomposition). The count comes from the numbering plan,
not `questions.length`. Both sides stay unstored until retyped; "BEST" is bold per run.

### One footer shape, two papers

`examFooter(code, paperNumber)` serves both; the papers' one real disagreement is the
centre number's size (14pt booklet, 9pt Paper 1 — measured off the references).

- **A `PAGE` field must carry the field's whole formatting, not just fonts** — the
  field is five runs and Word takes the displayed number's size from them.
  `bandWording.test.ts` asserts every field run carries the size.

### A paper with a cover states its rubric once

Both cover-bearing types clear the seeded "Answer ALL questions." body instruction (the
cover already says it); the settings hint points at the cover.

### The exam paper's boundaries are wider than a worksheet's

Measured off DSE 2021 P1, spelled as blank lines on the same fixed 12pt grid:

| Boundary | Blank lines |
|---|---|
| question → question (two MCQs) | **3** |
| the `questionCount` lead-in → question 1 | **2** |
| everything else | 1 |

- **The number lives on the question type** (`examGapLines` on
  `QuestionTypeDefinition`); `boundaryGapLines` (`render/questionGap.ts`) only decides
  when to honour it — the walker may not name a concrete type (`registry.test.ts`
  greps). The walker and the panels that offer the numbers read the same module, so the
  page and the control cannot disagree.
- **The number can be overridden, nearest statement first**: a question's own
  `gapBefore` beats the document's number for its kind beats the type's default. Floored
  at 1; absent keeps tracking the layer beneath.
- **Two paper numbers, one per kind** (k-0835, u-sgko): `Worksheet.examGapLines` (Setup →
  Page → Between MC questions) spaces every type but a long question;
  `Worksheet.longGapLines` (Between long questions) spaces a type whose definition says
  `longQuestion` (structured), absent = one line on every shape, so the next long
  question starts a line under the answer lines of the one before. `paperGapLines` picks
  the number; both are optional and in `KNOWN_KEYS`. Before k-0835 `examGapLines` spaced
  long questions too, so `migrate` copies it into an absent `longGapLines`
  (`foldLegacyLongGap`) and `serializeWorksheet` writes the pair back so that copy never
  misreads a save of this build (`storeLongGap`: written only when leaving it out would
  reload as something else). No schema bump: on disk neither field changes meaning for
  the build that wrote it, an untouched older file saves byte for byte, and an older build
  reads the pair as it always read `examGapLines` (its long questions take the MC number:
  spacing only). Guard: `src/model/longGapCompat.test.ts`. **Both controls are offered on every paper shape**
  (`BetweenQuestionsField`, `SpaceAboveField` in both question panels): a classroom
  worksheet, an LQ worksheet, a booklet and a Paper 1, for MC and structured questions
  alike (`docs/design/format-settings.md` § 9.2).
- **The gap drags where it is**: `RenderedQuestion.adjustableGap` marks the boundary a
  stored number sets (present exactly where `gapNumberApplies`, on any shape); the
  preview mounts `GapAdjuster` on it — a pill in the *right* margin (centre belongs to
  the insert `+`, left margin to the reorder grips), one commit on release writing
  `gapBefore`. The exact value lives in the question panel's "Space above", which says
  why when a number is set that the page cannot use (`gapAboveStatus`).
- **A Paper 1 question is kept whole** (`keepQuestionWhole`): every node but the last
  takes `keepNext` (text/columns rows also `keepLines`, which no backend reads now), so
  the preview moves the question whole, and the `.docx` follows with a page break before
  it (§ *The `.docx` breaks its pages where the preview does*; it used to chain
  `w:keepNext` through the question). The last node stays free (the chain must not run
  through the boundary gap), and `keepWhole` is part of the render cache key, as is
  `shape` (the list indents follow it, and an MC's `keepWhole` no longer does).
- **Every MC is kept whole on every paper**: the definition's `keepWhole` asks the walker
  for the same chain outside Paper 1 (a stem without its options cannot be answered).
  Structured questions keep it only on Paper 1: they run long, and their answer space
  breaks between lines. Stimulus groups keep it only on Paper 1.
- **What stays the exam paper's is the default, not the control.** The type's measured
  number (an MC's 3) is asked on a Paper 1 only (`typeGapLines`, decided by
  `documentShape()`); every other shape defaults to one line, so a saved paper that carries
  no number prints exactly as it did — widening the default would silently re-paginate
  documents teachers already have. `questionGap.test.ts` freezes the 0.8.4 rule beside the
  new one and compares every shape against every neighbour, and the frozen corpora render
  unchanged. Derived, never stored.
- **A number is read straight under a question of the same type, and nowhere else**
  (`gapNumberApplies`), on every shape: never the first item, never across a heading, note,
  source or page break, never under a question of another kind. The two-line stand-off
  under a lead-in or a source (`QUESTION_COUNT_GAP_LINES`) is the reference paper's own
  measured rhythm and stays Paper 1's. A source's lead-in after a question takes the
  document's number on every shape (`stimulusGapLines`), as on a Paper 1, since it opens a
  new question group.
- **A leftover number counts.** A paper that stopped being a Paper 1 (its cover removed), or
  a question copied in from one, still carries the `examGapLines` / `gapBefore` it was
  given. With the controls on every shape that number is now honoured, and the panel's
  Space above shows it; the papers saved by the app that never set one are untouched.
- **A wide gap still counts what is already there** (`endsInBlankLine` reports one
  spent line).
- **The first item of the page is never widened** — neither the true top of page 1
  (`somethingAboveFlow`) nor a question that a page break pushed onto a fresh sheet. The
  second is not decided here: the gap is carried in a form that dies at a page top in
  both backends (§ *A boundary gap … dies at a page top*), because neither the walker
  nor Word can be told where the other's pages fall.
- **The gap count is part of the render cache key** (`gap`), or a dragged question
  hands back its previously-spaced nodes.

### A closing line needs the air a heading gets

A `text` layout element takes the same leading `ITEM_GAP` a heading does (otherwise
"END OF PAPER" prints flush under the last option). Suppressed at the true top and
after anything that already spent a line.

### A document offers only what its own paper can contain

`model/documentShape.ts` derives which of the four documents this is (furniture = the
booklet, a panel-less cover = Paper 1). **Derived, never stored.**

| Shape | Withheld | Why |
|---|---|---|
| `paper1` | `answerLines`, `answerSpace`, `section`, `partHeader` | Answered on a separate sheet; runs unbroken |
| `lqMock` | `answerLines`, `questionCount` | Its answer space is the dotted primitive; ruled lines are a second rhythm |
| others | `questionCount` | The lead-in is the MCQ paper's |

- **Withheld, not greyed out**, with a sentence saying why. The booklet's Page tab
  states its paper size/margins as fixed and what would break.
- **The cut must not overreach**: heading, note, divider, page break and blank space
  stay on every shape. `documentShape.test.ts` pins both directions.

---

## Pagination and pages

### A page is derived, and owns the break that made it

No `Page` in the model — a page is whatever the paginator measured onto one sheet.
Measuring lives in the component; the deciding half is pure in
`components/preview/pagination.ts`.

- **A manual break belongs to the page it opened**: it consumes no space but *leads*
  that page's `flowIds` — otherwise moving a page collapses it, deleting one leaves a
  stray blank, and an empty page is unaddressable.
- **A trailing empty page survives only if a break opened it** (incidental slack is
  dropped — Word emits no sheet for it); a deliberate page renders `BlankPage`.
- **Consecutive breaks each open their own page.**

`movePage` is one `moveRunInFlow` — a page is just a run of ids.

### An item breaks where its keep chain allows

The IR knows keep chains, not questions: a sheet may end after any node without
`keepNext`, and a chain moves whole only when it does not fit the room left — the rule
Word applied when the `.docx` still carried the chain. A question whose first chain fits
under the previous one starts on that sheet (it used to move whole to the next sheet while
Word started it on page 1) — except where its writing room says otherwise (next section).
The `.docx` follows the preview's sheets with page breaks of its own, so it takes both.

- **The break candidates come from `keepNext`**, not from the measured boxes:
  `breakAfterNodes` (`Preview.tsx`) offers any node whose `keepNext` is falsy.
  A source panel's nodes keep to each other, so a break is never offered inside a frame.
- **Overflowing, an item fills the sheet up to the last boundary that fits**, its head
  paying its boundary gap. With no boundary that fits it moves **whole**, and a chain
  taller than a page is then cut at the last node that fits (`looseBreakPoints`), as Word
  cuts it. A Paper 1 question is one chain (`keepQuestionWhole`), and so is an MC on any
  paper (`keepWhole` on its type definition), so it moves whole and is cut only when taller
  than a sheet; before, it hung off the paper (Paper 1) or left its options behind (GitHub #1).
- **What keeps with the next item moves with it** (`keepsWithNext`, `pullGluedTail`): a
  heading, or a question's last part, which `keepNext` holds against the next stem. Not
  when that would empty the sheet or the chain would not fit the next one.
- **Heights are per node**: the probe records each block's cumulative node bottoms
  (`nodeHeights`), measured below the boundary gap; `breakPoints` joins the two. It reads the
  item box's children as one per node, so screen chrome inside the box that is no node (the
  AI-made row, the ✦ chip's anchor) carries `data-item-chrome` and is skipped. Before k-0977 it
  was counted: every question on the editing page measured one node short at each boundary
  (the AI door draws that row on every question), so a split head ran up to a line or more
  into the bottom margin, and the editing page broke where the print and `.docx` measuring
  copies (no chrome) did not.
  Measured in the probe only — a block already split has just a piece on each sheet.
- **A fragment is a rendering, never a model thing.** `ItemBody` takes a `range` and slices
  its own node array; `composePages` gives a split item to the page it *starts* on and to
  that one only, so the rail, drag/drop and `moveRunInFlow` keep seeing one item.
- **An oversized atom is cut anyway** (a source frame taller than a page): a frame in two
  halves is visible and fixable, content off the paper is not.
- **A fill answer space is never split** — its height is the paginator's own output.
- **A question's answer space breaks between lines**: Word writes one paragraph per
  dotted line, none kept with the next, so the sheets draw it one node per line
  (`pageNodes`). A flow element's space stays one node (resize handle, own split).
- **A table breaks between rows**, as Word does (every row `cantSplit`, no row kept with
  the next): `tablePieces` cuts it into one node per run of rows, a run never ending
  inside a vertical merge, the heading rows (`headerRows`) and `rowKeepNext` rows keeping
  with the row below, and every row kept together when the table itself sits in a keep
  chain (a classroom MC). Pieces landing on one sheet draw as **one** table
  (`bodyEntries`), so selection, resize and the grid chips span them; row verbs address the
  whole table through `rowOffset`. The probe is one element per joined table, so it marks
  `data-table-pieces` and the measure reads each piece's bottom off its last `tr`. A piece
  opening a sheet draws the heading rows again as a read-only copy, and the packer charges
  their measured height through `PackItem.leadAt` (keyed by the piece's node index).
  Preview only — the `.docx` and clipboard always get whole tables.
- `pagination.test.ts` pins each rule.

### A question keeps its words with its writing room (`components/preview/writingRoom.ts`)

An exam paper never prints a question at the foot of a sheet with its lines on the next, nor
one dotted line alone at the top of a sheet, and adding a line never moves a question back a
sheet (k-0977, user u-8k20: their Q8's stem and one line sat at a sheet's foot, eight lines on
the next; one line more on Q7 sent one line over alone). The keep chain alone allowed both:
the stem keeps with its first line only, and every line is its own node (`pageNodes`).

- **Units**: `writingRooms` reads a question's `pageNodes` as units, each ending with a run of
  writing room (dotted lines, ruled lines, blank axes) and starting after the one before. A
  part-less question is one unit; an LQ one per answered part or sub-part, its stem riding
  with the first, so (a)'s unit holds the stem and (b)'s starts at its blank line.
- **A unit one sheet holds is never broken** (`pagination.ts:keepRooms` takes its inner
  boundaries away before packing): it fits the room left or moves whole. An LQ still breaks
  between units, (a) | (b) or (i) | (ii), each part keeping its words with its lines.
- **A unit taller than a sheet** breaks inside its room only: its words keep
  `MIN_LINES_WITH_WORDS` (3) lines under them, the stem too when those fit a sheet, and no
  break leaves fewer than `MIN_LINES_CARRIED` (2) lines for the next sheet.
- **Never back a sheet**, with one exception: the line that makes a unit taller than a sheet
  lets it start back where its words and three lines fit, rather than leave most of a sheet
  empty above it. Pinned for every room and count up to a sheet in `writingRoom.test.ts`.
- The teacher copy keeps the same units (the answer and scheme between the words and the
  lines ride inside them). A question with no writing room breaks as before; "Keep on one
  page" (`keptTogether`) already offers no boundary. The `.docx`, the print PDF and the page
  rail take the sheets as measured, so they agree (`scripts/keep-with-lines-verify.mjs`).

### A question can ask the page: be kept on one, or start a new one (`render/pageFlow.ts`)

Two optional flags on the question, `keepOnOnePage` and `startOnNewPage` (`true` or absent; no schema
change; `contentKey` metadata), are the teacher's, set in the question panel (`PageFlowFields`). Neither
is a keep chain in the IR nor a break element in the flow: the walker marks the item and the paginator
acts on the mark, so the backends cannot disagree and the `.docx` needs no code (it breaks where the
measured sheets do, with the break at the end of the paragraph before).

- **Start on a new page** is `PackItem.startsSheet`: a sheet opens at the item unless it already leads
  one. Never an empty sheet, and not twice where the page was full anyway, so asking never makes a blank
  page. The item is content, placed on the sheet it opens; unlike a manual break it owns no `breakId`, so
  `pageStarts` lists it. The sheet opens at the *run* the question belongs to (`sheetStart`): a heading,
  a lead-in or a source above it, and a rubric under the heading, travel with it, and a closing line such
  as "END OF SECTION A" stays on the page it ends. It is a break, not a squeeze: nothing above is pulled
  along (`pullGluedTail` is not used). The first question never opens a sheet (the masthead is not a
  reason to push it to page 2; a title page is a Page break element), nor does one straight under a Page
  break element; the panel says so (`startsPageStatus`).
- **No air above what opens a sheet**: the walker stamps no boundary gap on it, so Copy for Word, which
  has no pages, agrees with the sheet that drops the gap, and the drag handle is not offered.
- **Keep on one page** is told to the paginator as `RenderedQuestion.keptTogether`: no legal boundary
  inside the question (`breakAfter: []`), while every node boundary is still measured, so one taller than
  a sheet is cut where the sheet ends, as before. Only for a question nothing keeps whole already
  (`isKeptWhole`: a Paper 1's questions, an MC). The IR chain (`keepQuestionWhole`) is not used: it stops
  at an answer space, which is one node per line (`pageNodes`) and breaks anywhere.
- **Copy for Word** writes the break ahead of the item that opens the sheet (the whole-paper copy is the
  start screen's card, which ends its first page there); a question copied alone carries none. A question
  copied into another document leaves `startOnNewPage` behind (`copyQuestion`); `keepOnOnePage`, about
  its own size, travels.
- **Known, not fixed:** the page rail shows no card for a sheet that holds only the tail of a split
  question (`composePages` gives a split item to the page it starts on); a manual Page break element does
  the same, and a question kept on one page removes most such sheets.

### The `.docx` breaks its pages where the preview does (`export/docx/pageBreaks.ts`)

**No `w:keepNext`, `w:keepLines` or `w:pageBreakBefore` anywhere in the file**, in a style
or on a paragraph (the user's call, 2026-10-19). With ¶ on, Word draws a black square
beside every paragraph carrying one; every paragraph of our papers did, and the file read
as foreign beside a hand-made paper. Instead the file breaks where the preview's sheets
break, with the page break Ctrl+Enter types. Widow/orphan control stays Word's default.

- **The starts are measured at export** (`components/preview/measurePageStarts.tsx`):
  the Export dialog mounts a hidden, inert `Preview` in the file's own mode (language,
  copy, version, Include) — or an `AnswerKeyPreview` per document of a key, a combined
  key's under its part title and shared Marks head — and reads `onPageStarts` once every
  block is measured and fresh, quiet for 400 ms, fonts and pictures in. A measurement that
  never settles stops the export with a message: no guessed fallback. `npm run samples`
  exports through the real dialog in Chrome (`scripts/emit-samples.mjs`) for the same
  reason. A builder given no starts (node tests) writes no breaks: Word paginates alone.
- **A start is an item key and a `pageNodes` index** (`pageStarts`). A sheet a manual
  page break opened has none (its `w:br` is already in the file); one starting inside a
  table writes none (Word breaks between the rows itself, every row `cantSplit` — a row
  property, no square).
- **The break ends the last paragraph of the sheet before** (`joinWithPageBreaks`), a
  run before its `</w:p>`; after a table, a 1pt collapsed paragraph. Never a paragraph of
  its own or the head of the next one: either costs a line, which on a full sheet spills
  over with the break and leaves a blank page. LibreOffice opens the next page with no
  blank line (checked on every sample); Word 2013+ keeps the ¶ on the break's line —
  unverified in Word.
- **The opening item loses its boundary gap** (`withoutBoundaryGap`), as the preview's
  sheet drops it; Word keeps `w:before` after a hard break.
- **The risk is a Word page longer than the preview's**: Word then breaks by itself and
  the hard break after leaves a near-empty page. Measured in LibreOffice on the samples
  (2026-10-19, EN, 中文 and bilingual): page counts and every page start equal, each
  page's last line within +1.5pt of the print preview's, so no slack is taken. Word,
  PMingLiU and a fill answer space exported in a mode the editor is not showing (its
  stored count) are unverified.
- **A measuring copy draws what prints**: a picture at its stored size (the base style's
  `height: auto` took the file's ratio), an empty table cell one line tall (Word's empty
  paragraph) — the editing page gets both from its edit chrome.
- **The clipboard has no pages**: no keep flags and none of the preview's breaks. A
  teacher's own page break element travels as Word's HTML manual break
  (`CLIPBOARD_MANUAL_BREAK`, `<br clear=all style='page-break-before:always'>`), which Word
  pastes as a break character, never as a paragraph's "Page break before"; an HTML comment
  before it (`CLIPBOARD_PAGE_BREAK`) is where the start screen's card cuts its first page.
- `export/docx/pageBreaks.test.ts` pins each rule.

### A drop target receives the run, not the grabbed id

Dragging a multi-selection member carries the whole selection; that rule lives in the
*drag*, so `onDragItemChange` publishes `string[]` resolved once at the source. All
drops route through `movePage`: one commit. `dropRunAnchor()` lands a run after the
target page's last non-moving member; it returns nothing when the run already is the
tail.

**The first sheet is the destination no anchor can name** (never carries a break) —
receiving is weaker than acting (`canReceive`); `moveToDocumentStart` orders the run
before the first non-moving item.

### The outline groups by page (`editor/Outline.tsx`)

`groupByPage()` cuts the resolved flow into the paginator's sheets and promotes each
break to the tab heading of the run it opened. **A group is a result, not a promise**
(they re-cut per measurement) and **a section can begin mid-sheet** — groups are the
top level, a section heading is a row inside one. Tabs open by default; unplaced items
fall into a trailing unnumbered group; dropping on a tab lands at the head of that
page. **A row takes a drop on the half the pointer is over** (`dropEdge`), as the page
does: the lower half of a page's last row is the only target for the end of that page.

### A watermark is the paper's copy, and a page's choice rides on its content (`model/watermark.ts`)

`Worksheet.watermark` (k-0242, in `KNOWN_KEYS`, no schema bump: an older build keeps it in
`__unknown` and prints the paper without it) is a faint picture centred on every page,
behind the text. A text watermark is drawn into a PNG when it is saved, so every backend
handles one kind of thing.

- **The paper holds its own copy of the picture**, not a pointer into the saved list
  (`settings/watermarks.ts`, app settings, never in a document or a backup). A file prints
  the same on another computer and after a sync; renaming or deleting a saved watermark
  never changes a paper. `libraryId` only lets the menu tick the entry it came from.
- **A page's choice is stored against content, not a page number**: `pages` maps a flow id
  to on/off, and a sheet takes the first choice among the items that *start* on it
  (`composePages`' `flowIds`, the opening break first), else the paper's `on`. Page 3 of the
  student copy is not page 3 of the teacher copy, and the next edit moves every boundary; an
  item's choice follows it to whatever sheet it lands on. A first page with no flow item of
  its own uses `WATERMARK_FIRST_PAGE`; a sheet holding only the tail of a cut item has no
  key and follows the sheet before it (its switch is disabled and says so). Clicking a
  page's switch clears every choice on that sheet and stores one under its first key, only
  when it differs from the paper. The cover has its own `cover`.
- **One geometry** (`watermarkBox`, twips: `size` × the text column, never wider than the
  page, always kept whole on the page) for the preview layer and the `.docx`. A drag stores
  `centerX` / `centerY` (the centre as a share of the page, so it survives a paper size or
  orientation change) and `size` (`withWatermarkPlacement`); one placement serves every
  page that has it.
- **Two placement rules, chosen by `fit`, so a saved paper never changes size on its own**
  (k-0557, user u-8m22). A picture placed since k-0557 (`withWatermarkPicture`, Setup's and
  the page's Auto, fit to margins: `withFittedPlacement`) stores `fit: 'margins'` and no size or
  centre: unsized, it fills the margin box with its shape kept (`size` = the column, or less
  when the box is too short for it); uncentred, it sits at the margin box's centre; and it is
  never taller than the margin box, so a resize from the fitted size does not jump. Worked
  out from the page each time, so it follows a paper size, orientation or margin change until
  the teacher resizes or moves it; then `size` and the centre are stored as before and `fit`
  stays. Without `fit` (every watermark placed before): unsized is 0.6 of the column,
  uncentred is the page's centre, never taller than 80% of the text height, exactly as it
  always printed. An older build ignores `fit`, so a fitted, never-resized watermark opens
  there at its old default size; the file still opens. No schema bump: an optional key inside
  `watermark`, which is free-form JSON read through `watermarkOf`.
- **Move or resize** (`WatermarkAdjuster`, user u-vo9f): a dashed frame with four corner
  handles over the picture on every watermarked sheet, `data-print-hide`, above the content
  (`z-30`) only while adjusting, so it never competes with typing. Pointer events (mouse,
  trackpad and touch are one path), `touch-action: none` on the frame and handles only so a
  finger elsewhere still scrolls; pointer deltas are converted with the sheet's measured
  width (the zoom scales the stack). Every move draws live through a draft held in
  `Preview`; the release commits once (one undo step). A corner resizes from the opposite
  corner, keeping the picture's shape; arrow keys move it, + / − resize it, Esc, Enter, Done
  or a press elsewhere on the sheet finish.
- **The preview** draws it per sheet as `WatermarkLayer`: not `data-print-hide` (it prints),
  `-z-10` under an `isolate` sheet, so it sits above the paper's white and under every line.
  The per-page switch is editing chrome above the sheet's corner (`data-print-hide`).
- **The `.docx`** (`docxWatermarkPlan`): when no live page choice differs from `on`, one
  anchored picture (`behindDoc`, `relativeFrom="page"`, `a:alphaModFix` for the strength, as
  Word's own Picture Transparency) rides in the running header beside the furniture, so
  every page has it however Word paginates; a header part holding a picture gets its own
  `header*.xml.rels` (`buildPartImageRelsXml`). When pages differ, the export measures where
  each sheet carrying it begins (`measurePaperPagination` → `watermarkHeads`) and anchors the
  picture in that unit's first paragraph (`withLeadingRun`, `layoutInCell="0"` for a sheet
  opening in a table cell). A sheet that begins part-way through a table (Word breaks it
  itself) has no unit of its own, so it goes without in that case, as does a blank page
  only a page break made. The cover's section has no header, so its picture always rides
  in its first paragraph. Copy for Word carries no watermark.
- **The marking scheme follows the paper** (user u-hggh; `keySheetWatermarks`): same picture,
  strength, position and size, and no switches of its own. A key sheet takes the state its
  first question has on the paper, i.e. that of the paper sheet the question starts on
  (`questionWatermarks`); a sheet with no question's lines (title, version map) takes the
  sheet before's, the first the paper's first page's. The paper's sheets come from a hidden
  measuring copy (`PaperSheetsProbe` in the Marking scheme view, `measurePaperPagination`'s
  `sheets` at export), mounted only when the paper's pages differ; unmeasured, a question
  takes the choice under its own id, else the switch. The key's `.docx` follows the paper's
  plan: one picture in its header when every page has it, else at the measured key sheet
  heads (`measureAnswerKeyPagination`, a head inside a table has no unit and is skipped). A
  combined key anchors each part's own paper's picture at that part's sheets (one header
  serves every section, so none rides there).
- An untouched paper, or one whose watermark is off with no page on, exports the same parts
  as before the feature (`export/docx/watermark.test.ts`).

---

### Saved settings are how a paper looks, never what it is about (`model/worksheetSettings.ts`)

A teacher's named sets (k-0998), offered after an export, picked in New worksheet, managed in
Setup → Saved settings. **App settings on this computer** (`settings/savedSettings.ts`), like
the saved watermarks: not in a document, a backup or the encrypted cloud, which syncs papers.

- **Every document field is decided**: `SETTING_KEYS` (saved) or `NOT_SAVED` (with its reason);
  a test fails on a new `KNOWN_KEYS` entry in neither. A classroom paper's section headings come
  too, as a new paper needs them.
- **Words keep their place and are asked again.** A header's topic has no field of its own, so
  `isChangingText` guesses (the paper's title, a syllabus topic, "Quiz 3", a date) which texts
  change. The guess only decides what New worksheet shows first and what comparing two papers
  ignores; every text stays editable.
- **A paper takes a copy, with new ids.** Only Update changes a set. Applying to an open paper is
  one commit; its questions, title, headings and shuffle stay, and a paper of another kind keeps
  its cover, page and header (`keepsOwnShape`). A set without a cover never removes one.
- **A set is stored as a question-less document** (`storeSettings`) and read through `migrate`,
  so it follows the schema like a saved paper. One this build cannot read is hidden and written
  back untouched. It owns its watermark picture (`pictures`, one copy each).

## Page setup, headers and footers (`src/model/page.ts`)

Paper, orientation, margins stored in **twips**: the exporter writes them straight into
`w:pgSz`/`w:pgMar`; the preview converts to mm. `MARGIN_PRESETS` labels are asserted
against stored values. **Custom…** shows per-edge cm fields clamped 0–5, committing on
blur/Enter with a local draft while focused.

Headers and footers are **lists of `Band` rows** (same model as the masthead) — one
model, one editing surface (`BandEditor`), one exporter path.

### A header lives in the margin, not in the text column

Word grows a header **downward from `w:header`**; body text moves only past `w:top`.
Room = `top - header`. `headerFooterOffsets()` derives the offset from the bands —
**only when they do not already fit** under Word's 1.27cm default, then only as far as
needed, clamped at `MIN_EDGE_TWIPS`.

- **Offsets are sized from the running rows**, not the taller page-1 list; the cover
  takes its overflow as extra padding on page 1 only (`pageStyleFor`).
- **Word gets an estimate; the preview measures.** `bandsHeight()` estimates (240tw
  per row, scaled up only for a field over 11pt; wrapping unseen); the preview measures
  real boxes via `ResizeObserver` (`measuredFirst` for page 1).
- **Overflow moves the text column, not merely its budget** — header overflow moves the
  top down, footer overflow the bottom up, separately. Every sheet's overflow is the
  measured rows against `edgeOffsets` (where Word starts them), so a wrapped row the
  estimate missed pushes the body exactly as far as in Word. A rule is 1pt off the text
  (`w:space="1"`).
- Rows taller than the whole margin are reported (`BandOverflowNotice`), not fixed.

Each row exports as one paragraph with tab stops from live content width. A rule draws
only on the edge-most row. A row that prints nothing in the language (`bandPrints`) is
not exported: the page draws it at zero height, so Word must not print a blank line for
it. The row the teacher marker is written into is kept.

**Bilingual stacks a field's whole lines, and only lines that differ.**
`bandFieldPrintSides` decides for page, masthead IR and .docx alike: identical sides
print once (a paper code, a bare page number), and a side with no wording of its own is
dropped. A bilingual edit to such wording writes both sides (`mirrorBilingualEdit`).

### Page 1 can differ

| State | Stored as | Page 1 prints |
|-------|-----------|---------------|
| Same on every page | neither field | `bands` |
| Blank on page 1 | `showOnFirstPage: false` | nothing |
| Its own rows | `firstPage: { bands }` | `firstPage.bands` |

Word models this as `w:titlePg` + a `w:type="first"` part. `firstPageHeaderFooter()`
resolves the three states in one place, shared by exporter and preview. `w:titlePg`
switches page 1 *wholesale*, so once either edge differs **both** need a first-page
part; a part is emitted when either the running rows or page 1's would print.

**On a covered paper, page 1 is the first body sheet.** The cover is its own section and
`w:titlePg` sits on the body's, so the preview passes `firstOfSection` (sheet index 0),
not "page number 1", to `HeaderFooterBand`. A blank page 1 draws no rule (Word's part
is empty).

**A write aimed at page 1 creates the separation**: `scope: 'firstPage'` creates
`firstPage` on first write (and sets `showOnFirstPage: true`). The panel ("Header &
footer" tab) is organised by page: two page miniatures act as tabs. Page 1 offers, per
edge, a three-way control (Same as pages 2+ / Its own / Nothing) read by
`firstPageModeOf` and written by `setFirstPageMode`, and holds the title, which only page
1 prints. Pages 2 onward edits the running rows. The per-edge on/off sits above both.

### Editing bands on the page

Header text is edited on the page; the panel keeps show/hide, rule, page-1 state and
presets.

- **A page number is one field with a pattern** (`plain`, `pDot`, `longForm`), shared
  via `pageNumberPlaceholder`: the preview substitutes a chip (`withPageNumber`); the
  exporter splits on the same placeholders so only numbers become `PAGE`/`NUMPAGES`,
  in the masthead as in the header (a masthead cell's `text` holds the raw `#`). The
  masthead is built before pagination, so each sheet (and the probe, as the first body
  sheet) provides its page through `SheetPageContext`; the read-only row prints
  `bandCellPageText`.
  `bandFieldText` returns the placeholder. Fill-in rules export as real ruled runs.
- `patchHeaderFooterBand` searches both band lists; the lists never share ids
  (`setFirstPageMode` re-ids on copy).
- **A structural edit must name its list (`BandScope`)**: a row being created has no id
  yet, so add/set take `'running' | 'firstPage'`, resolved from the sheet the click
  landed on by `pageBandScope`: page 1 is `'firstPage'` unless its mode is 'same', so a
  row added to a blank page 1 becomes its own. Deletion needs no scope.
- `BandEditor` offers hover-revealed `+ Row`, per-row `✕`, and a label naming the
  surface. All `data-print-hide`, positioned outside the flow.
- **An empty band list still renders while editing** (`bandsShouldRender(bands,
  editable)`) — returning early on empty leaves nowhere to put the first row back.
- **A hover-revealed control must be reachable** (k-0828): a `✕` outside its row's or
  field's box sits in a strip spanning back to it that takes the pointer only while the
  parent is hovered (`pointer-events-none group-hover/…:pointer-events-auto`; a
  `pointer-events-none` element never holds a hover), revealed with `opacity`, never
  `display`. A field's ✕ also shows while it is focused or selected (`data-selected`), and
  Delete/Backspace removes a selected chip (`BandEditor`'s field `onKeyDown`; an open field
  stops its own keys). Tailwind's `hover` applies only under `(hover: hover)`, so on a touch
  screen selection is the only reveal: a selected field's ✕ is a 44 px target above its
  outer corner, sized in CSS through the sheet stack's `--sheet-counter`
  (`PageBreakMarker.tsx:counterScale`); a row's ✕ is shown always, 44 px wide, one row
  tall. A click on a computed field's value selects the field. Proof:
  `scripts/band-chrome-reach-verify.mjs`; guard `src/components/preview/bandChromeReach.test.tsx`.

### One sheet, three regions to edit

Body, header and footer are separate documents (Word's rule). Inactive regions:
`opacity: 0.42`, blur, `pointer-events: none`. **Double-click** enters a dimmed
header/footer; **single click** on the dimmed body returns.

- **The wake overlay needs a region with a height**: `.paper-region { height:
  fit-content }`; `.paper-region-body` opts out.
- **Not a grid** — a one-cell grid stacks the body's children.
- **Chrome must not be measured**: the paginator reads `[data-band-rows]`.

Print CSS neutralizes dimming and hides the overlay.

### Print preview is the print rules, run on screen

**Edit | Preview** (`store.printPreview`). The strip-down rules are written once,
shared by `@media print` and `body.print-preview` — new chrome needs `data-print-hide`
exactly once. CSS alone cannot deliver two things:

- **Gestures are disabled in JavaScript** (the marquee tracks on `window`); the
  bulk-shortcut handler swallows ⌘A.
- **`#print-root` keeps its own pointer events** while descendants lose theirs.

`printPreview` lives beside `mode`, deliberately **not inside** it — `OutputMode` is
what the exporter reads. Entering clears the question selection; the edit hint (`src/components/EditHint.tsx:EditHint`) hides.

### PDF is a print of the sheets, chosen in Export

One Export button; the dialog picks `.docx`, PDF or `.json`. **A PDF never prints the page
being edited** (k-0892, u-0eo5: a question the pointer rested on came out in the editor's
grey hover box on the Mac). Every PDF is a print job (`editor/printJob.tsx`, below): the
paper, or its key, drawn afresh as Preview draws it (read-only `Preview` / `AnswerKeyPreview`,
no edit context, so no selection, caret, engaged answer lines or ✦ Write drafts), inside an
`inert` box that takes Preview's CSS (`[data-print-job] #print-root`, beside
`.print-preview`), so nothing on it can be hovered or focused while the engine prints.
Fixing a leak by hiding one more class in print CSS is the wrong layer: the Mac's print
painted the hover tint through `#print-root [data-question-id] { background: none !important }`.
A read-only `Preview` must draw what the editor's does: it takes the document's list
indents from `ListIndentsContext`, not only from the edit context (it drew a Paper 1's
options 12pt off). `editor/printPdf.ts:printWorksheetPdf` sets the editor's view (language,
version and paper version stay, as before) and hands the job over; the "Include" flags go to
the job's sheets only, never to the editor's mode. PDF prints the question paper (one version
per print) or the answer key: the page switches to that view (`documentView`, § the answer
key) and stays there once the job is done. Both / Other apps are disabled in the dialog with
the reason, not hidden. Browser proof: `scripts/pdf-export-state-verify.mjs`.

The two platforms end differently. **Web:** `window.print()`, the teacher picks Save as
PDF (a browser cannot write a file silently); the page comes back on `afterprint` (or the
first input after the call). **Desktop:** the save sheet first (a cancel keeps the dialog,
as `.json` does; name = the `.docx` name with `.pdf`), then the job's sheets go to the
shell's `print_to_pdf` (§ Desktop shell, Printing) — no print sheet; the page comes back
when it resolves, scrolled where it was, and the status line offers the reveal. If the command fails, the print sheet opens instead and the error line says why.
Both use print media CSS, so there is still one description of the printed page.
WebKit's print keeps screen-width breakpoints, so hidden chrome can be wider than the
paper and WebKit shrinks the whole document to fit. Print CSS clips `overflow-x` on every
ancestor of `#print-root` and forces them `position: static`, so the page stays
`#print-root`'s containing block (a positioned wrapper on screen cut the sheets to the
editor column).
The `.docx` answer key may take other saved documents' keys into the same file ("Also
include", § the answer key, folded away since k-0299 step C); its PDF and the question
paper are this document's alone.

**The print job (k-0299 step C; every PDF since k-0892).** The page holds one document,
so for the length of one print the page shows the job instead: `editor/printJob.tsx` puts a
`PrintJob` (a paper in a mode, a paper's key, the set's `SetKeyPreview`, a coverage report)
in place of the editor's sheets, read-only, waits for *its* `#print-root` to settle, prints
it (desktop: `savePdf` to a free path in the chosen folder, one after another; web: one
`window.print()` per click, from the dialog's list) and gives the page back on resolve or
`afterprint`. Nothing is edited, saved or put in the undo history. There is still one `#print-root`: the job replaces the editor's sheets
rather than sitting beside them. The whole set's key on screen is one `#print-root` holding
a stack per paper (`AnswerKeyPreview` `part`: no id, transform or zoom of its own; pages
numbered on), and print CSS zeroes each part's gap. A browser can write no PDF bytes, so
the web's Whole set as a single file is Word only (`.zip`).

### Both band paths must agree

`BandEditor` (active) and `ReadOnlyBandRow` (idle + print/PDF) draw the same rows, and
the IR masthead (`ColumnsNode.band`, the page-count probe) too: one frame
(`BandRowFrame`), one style function (`bandFieldStyle`). Chrome reserves no space: rings,
not padding; an empty zone's `+`, an empty affix's `+` and a field's ✕ are positioned,
since a zone is only as wide as its text. An affix `+` and the ✕ show on hover or focus,
beside the field where `layoutBandRow` found room (`data-room-*`, `data-remove`; room runs
to the next field, else into the page margin, which is empty while a band is edited; the ✕
keeps out of the left margin's row-✕ lane). Never over text (k-0828, u-xgk9: the old
fallback, over the field's own edge, hid a right-margin "Page 6 of 8"'s count behind its
`+`): with no room a `+` is not shown on hover, and a ✕ sits above the field only while it
is selected (`globals.css`). A selected field shows its empty sides as inline `+`s
(`data-inline-plus`), which the row's tabs count (`lineEndOn`), so a right-aligned chip
moves left rather than wrapping a `+` past the margin; that is the touch route to a side.
Verify by measuring the same text node in both states.

---

## Question-type registry (`src/registry/`)

`QuestionTypeDefinition`: `id` · `displayName` (bilingual) · `create()` ·
`render(question, context) → RenderNode[]` · `EditorPanel` · `mapTexts` ·
`examGapLines?` · `healthFacts?` · `answerKey?` · `variant?` · `qualityView?` ·
`paperKinds?` · `tagSlots?` · `withSlotTags?`. Registered: `mcq`, `structured`. A new
type needs only a definition.

- **Topics per place come from the type** (`tagSlots?`, `withSlotTags?`; design
  `docs/design/part-tags.md`). A type lists the places that carry their own topics and
  題型 (structured: each part, then its sub-parts) keyed by the part's `rootId ?? id`,
  and writes a slot's list back; MCQ has none, so its question list holds its topics.
  Shared code reads them only through `model/tagSlots.ts`, which names no type. Slot keys
  must be exactly the `part` owners of `questionIdOwners`, since `copyQuestion` stamps
  part roots structurally (`registry.test.ts` checks both).

- **What a paper normally takes is advice, read from the type** (`paperKinds?`, against
  `model/documentShape.ts:paperKind`, which refines the shape by content: dotted answer
  space makes an LQ worksheet). `library/paperTypes.ts` reads it: the 題庫 tab's type
  filter and Fill start on the paper's type, and an insert of another type is noted in
  the review bar, never refused. A worksheet also takes the types it already holds; the
  exam shapes are decided by shape alone.

- **The hand-built numbered paragraph must copy the block's `format` itself** — the
  four hand-assembled sites (MCQ stem; structured stem, part, sub-part) each omitted it
  once. `registry.test.ts` asserts it reaches the IR for every type.
- **No shared module may branch on a concrete type.** `registry.test.ts` greps nineteen
  modules for `'mcq'`/`'structured'` literals.
- **The paper check asks, never inspects.** `model/paperHealth.ts:checkPaper` (the Export
  dialog's pre-print summary: letter balance and runs, missing keys, marks, time estimate,
  untranslated strings, scheme totals) is derived, never stored; per-type facts come from
  `healthFacts?`, scheme totals from `qualityView?` anchors (`anchorSchemeMismatch`, the
  same check the quality review runs). A type without either contributes marks and
  translations only. Counts and the time estimate
  come from `model/paperSummary.ts` (registry `summary?`: label, `minutesPerItem`), which
  also measures them against the optional stored `Worksheet.target` — the only stored input.
- **The answer key is its own document, built as IR** (`render/answerKey.ts`). Each type
  reports a `choice` (grid letter; unset prints "—") or a `scheme` (part/sub-part rows,
  marks placed as the paper places them); the walker numbers them with `computeNumbering`
  and groups by section. `exportAnswerKeyDocx` keeps the page setup and fonts, drops the
  cover, bands, header and furniture, and adds a centred page number.
- **The Marking scheme view shows that key on the page** (`preview/AnswerKeyPreview.tsx`),
  the toolbar's third view beside Student and Teacher. It is editor state
  (`documentView: 'paper' | 'answerKey'` beside `printPreview`), never stored and **not in
  `OutputMode`**: the view picks *which* IR the page draws, not how, so every `version`
  rule (leak guards, the render cache) is untouched. It draws `answerKeyView()` — the very
  nodes `renderAnswerKey` gives the `.docx` (a test pins it), plus each node's question for
  click-to-select (an MC table's cells name their own, `TableNodeCell.questionId`, inert in
  export) — cut into keep-together runs (`keepNext`) and packed by the paper's
  paginator under the key's page rules, inside `#print-root`, so PDF follows the view. No paper chrome (rails, drag, bands, add buttons). Export opens on
  Answer key from it.
- **The key's layout is stored with the paper, as deltas** (`Worksheet.answerKeyLayout`,
  `model/answerKeyLayout.ts`). One optional field: `preset` (absent = Classic) plus only
  the settings changed from that preset (`mcLayout`, `lqLayout`, the `show*` switches,
  the three totals, `blankLines`) and the key's own `title` / `subtitle`. Choosing a preset drops the
  deltas and keeps the text; a value equal to the preset's is not stored, so an untouched
  paper has no field. Its key prints as every preset's defaults say, which since u-a25c
  includes blank lines (below): a key saved earlier gains them, the document itself is
  unchanged (the promise is that it opens, not that its key prints byte for byte). Read tolerantly: an unknown preset or
  layout (a newer build's) prints as Classic and is kept; a wrong JS type is dropped on
  load. **Presentation of the key only**: no paper output reads it (`answerKeyLayout.test.ts`
  in `render/` pins both papers and the clipboard unchanged).
- **Blank lines between answers, on by default** (u-a25c, `AnswerKeyLayout.blankLines`,
  every preset `true`, Layout → Show to turn off). Real `spacer` nodes, so the view's
  paginator measures them and the `.docx` breaks where the view does: between numbered MC
  explanations (`renderNotes`; the list layout only between entries of more than one line),
  one under a long question's number (`keepNext`, so the number never ends a sheet), one
  above each part or sub-part after a part that printed an answer (a part that only heads
  sub-parts runs into "(i)"), and above a scheme's later group headings and "Levels of
  performance" (`renderMarkScheme`'s `blankLines` option, `'all'` when answer text or
  figures precede the scheme). The paper's teacher version never sets that option. The
  Detailed table's rows are a table: no blank lines there. Off, the key is the one it
  printed before, node for node (`src/test/legacyAnswer/legacyAnswer.test.ts`).
- **One key data, styles lay it out** (`render/answerKey.ts`). `collectAnswerKey` gathers
  groups, choices, schemes, versions and totals once; `ANSWER_KEY_STYLES[preset]` is a pure
  function from that data to `AnswerKeyView`, with its derived title wording (Classic
  "Answer key / 答案及評分參考", HKEAA "Marking scheme / 評卷參考", Suggested answers
  "Suggested answers / 參考答案", Detailed table "Mark scheme / 評分準則"). Every style uses
  `renderStandardKey`, which dispatches per section to `MC_KEY_RENDERERS[mcLayout]` (grid,
  HKEAA two-pair table ruled in fives, list, reasons table) and `LQ_KEY_RENDERERS[lqLayout]`
  (compact, Marks column, Detailed table, answers-only) in `render/answerKeySections.ts`. A new style or layout is an entry in
  these registries plus its id and settings in `model/answerKeyLayout.ts`; nothing names a
  question type. Stems come from the `answerKey` hook (`stem`, row `prompt`), typed in
  place through `blockText`. With versions on, MC prints per version as the layout's
  `table` (the list prints as the grid).
- **Suggested answers is a student handout, so its preset fixes what would leak**
  (`ANSWER_KEY_FIXED`: LQ layout `answers`, no legend, disclaimer or source notes; a stored
  change to a fixed setting is ignored on read and never written). It prints answers, model
  diagrams with the answer layer in the same red (the layer *is* the answer), and, switched
  on, the first OR route's points as plain bullets (`/` alternatives joined, no marks or
  rules); never levels, EC, the version map or a Marks head. Its own switches: MC wording
  (prints the MC answers as the list), part marks, points as answers. Its file is named
  "Suggested answers" / "參考答案" when every document in it uses the preset.
  `suggestedAnswers.test.tsx` proves it over every allowed switch combination in the IR,
  clipboard, every `.docx` part and the preview DOM. An older build reads the preset as
  Classic: a teacher opening such a file there sees the marker's key, which is teacher-side.
- **The Detailed table breaks between rows, in all three backends**: one ruled table per
  question (a point a row, Guidance spelling out any N / first N / n marks each / max / OR,
  per-cell edges so a part reads as one cell), levels and EC in a Level | Descriptor | Marks
  table after it, a model diagram ending the table and printing full width before it goes
  on. `TableNode.headerRows` → `w:tblHeader` / `thead`; `rowKeepNext` holds rows together in
  the preview only (every row `cantSplit`; the `.docx` writes the preview's breaks, never
  `w:keepNext`). The preview packs such a table row by row
  (`keyUnits`), a piece joining the one above without a second rule, and a piece opening a
  sheet redraws the heading rows, charged by the packer through `PackItem.leadKey`.
- **The Marks column is a right indent, not a table** (`TextNode.marksColumn`): the text
  stops short of it (`w:ind w:right`; preview `padding-right`). **Its label sits on the
  paragraph's first line**, as HKEAA prints "(1)" beside the start of its point: the `.docx`
  anchors a borderless text box at the paragraph's top spanning the column (no tab reaches
  the first line of wrapped text), the preview pins it `top: 0`, the clipboard floats it
  from the paragraph's start. Elsewhere marks stay on the last line. A line whose own marks no scheme point claims shows
  them as "(n)". A key with the column carries a running head "Marks / 分數"
  (`answerKeyRunningHead`, from the nodes): a one-row header part in the `.docx`, the same
  line in each preview sheet's margin. A combined key has one header: it shows if any part
  has the column.
- **The title and subtitle are the view's fields, not the IR's**: `AnswerKeyView.fields`
  names their node indexes and the preview adds `answerKeyTitle` / `answerKeySubtitle`
  targets to its own copy, so `renderAnswerKey`'s nodes stay exactly the export's. A typed
  title stores only the sides that differ from the derived one. The sidebar's Layout tab
  (Marking scheme view only, in place of the bank) holds the style cards and switches.
- **Answers and notes are typed on the key too**: its rows carry the paper's targets
  (`partAnswer`, `subPartAnswer`, `mcqExplanation`, `mcqRationale`, `mcqProvenance`), so
  there is one copy of every answer. Inert in export like every target.
- **A model answer holds blocks after its text** (u-0c5q; `src/model/answerBlocks.ts`): the
  old single model diagram (`answerDiagram`, a whole `DiagramBlock`) first, then
  `answerBlocks` — paragraphs, tables, pictures, diagrams in the teacher's order — all
  teacher-only (every node, the blank lines between blocks included), after the answer text,
  before the scheme; found by block id like a stem's, because `questionBlockLists` holds
  them. `answer` stays the opening text, so the AI writer and the answer-sheet import write
  text only and never touch the blocks. In the key a row carries them as `AnswerKeyRow.blocks`.
  In the Marks column layout (HKEAA) the scheme comes first, under "Indicate in Figure n:"
  (the first figure's n), then the blocks, each diagram captioned "Figure n" / "圖n"; n
  counts the key's answer figures in print order, derived per render
  (`KeySectionContext.nextFigure`). In the Detailed table a paragraph is one more Answer row
  and anything else ends the table, printed full width under it. So the answer key carries pictures: its IR runs the same PNG pre-pass
  (`renderNodeDiagramImages`) and refuses to export if one fails; without one the key is
  byte-identical.
- **A key can span documents, chosen at export** (`renderCombinedAnswerKey`). A mock is
  two documents (Paper 1, Paper 2) but one marking scheme: Export's "Also include" adds
  other saved documents' keys after this one's, in the order ticked. Each part is that
  document's own `renderAnswerKey` — its numbering, sections, versions, version map and
  its own `answerKeyLayout` — under `answerKeyPartTitle` (title or name, plus the paper its
  cover names; that document's typed key title wins). In the `.docx` each part is its own
  section (`answerKeyParts`): its document's page size, margins, fonts and body size, the
  second onward from a section break. Styles are per file, so a part at another body size
  points at twins of the body-sized styles (`styleVariantId`, "Question Stem (10pt)"); the
  header and footer align by paragraph, not tab, so one pair fits every width. Nothing about the combination is
  stored. Others load read-only through the store (`parseWorksheet` →
  `migrate`); one that will not open or render is skipped and named, never fatal, never
  resaved. One document is the single key unchanged, byte for byte.
- **A marking scheme is notation, not prose** (`model/markSchemeTypes.ts`). A part,
  sub-part or essay (a structured question with no parts, which is its own leaf) may carry
  `scheme?: MarkScheme` beside `answer`: OR routes → groups (`each`
  = `n@`, `take` = any N, `firstOnly`, `max`) → points (`marks`, `/` alternatives),
  plus `levels` and `ec`. Optional and additive — no migration; `answer` still prints.
  Totals are derived (`model/markScheme.ts`) and checked against the printed marks in
  the panel and the paper check, never stored. `render/markScheme.ts` emits it once, teacher-only on the
  paper and plain in the answer key. Its authored text is typed on the page in both, given
  the leaf's address (`at`; no `partId` = the essay itself): `schemePoint`, `schemeAlternative` (by index), `schemeLevel`,
  `schemeEc`. A line joining fields with derived wording (`text / alt`, "Level 1: " +
  descriptor) carries `TextNode.segments` instead of `edit`: per side, its pieces, each
  field editable alone; joined they are `text`. Structure (points, routes, levels, marks)
  stays in the panel's `MarkSchemeEditor`.
  - **Two ways to show the points (k-0470).** `MarkScheme.display` absent = a line per
    point with its mark (every build before). `'paragraph'` = HKEAA's other style: each
    route's points run into one paragraph (`render/markScheme.ts:schemeParagraphs`), its
    total (`routeMax`, none with levels) beside it; group rules still count but do not
    print. Per leaf, because HKEAA mixes both in one paper. Read tolerantly
    (`schemeDisplay`: anything else is points), so an older build prints points.
  - **EC in the answer key is HKEAA's table.** The paper's teacher version keeps EC as
    lines; the key's Classic and HKEAA layouts print it before the points as
    "Marks for effective communication (EC: max n marks)", a ruled Marks | Performance
    table and "The maximum mark for content is n marks." (`answerKeySections.ts:ecBlock`;
    `renderMarkScheme`'s `omitEc`). New EC blocks start from HKEAA's 2 / 1 / 0 statements
    (`model/markScheme.ts:HKEAA_EC_STANDARD`); the rows are copies, the teacher's to edit.
  - **A DRQ's shapes (k-0475).** `MarkGroup.heading` prints underlined above its group
    ("Possible reasons:"; target `schemeHeading`, by group id), in every key layout and the
    teacher version. `MarkScheme.contentMax`, when a usable number, *is* the content total
    (`contentMax`), so an essay's indicative points carry no marks under "The maximum mark
    for content is 12 marks." (printed once: by `ecBlock` when the key draws the EC table,
    else by `renderMarkScheme`). Both nested, read tolerantly, no KNOWN_KEYS. A part's
    scheme starts from a pattern sized to its printed marks
    (`model/markSchemePatterns.ts:createSchemeFromPattern`): a first draft, nothing stored.
- **Paper versions are derived from a seed** (`model/versions.ts`). `Worksheet.versions`
  stores only `{count, seed}`; `OutputMode.variant` names the letter. The walker asks each
  type's `variant?` hook for the reordered question (inside the render cache, keyed on
  `seed:version`), so all three backends print the same order. Version A is the authored
  order. MCQ shuffles options only: combination questions, pinned options
  (`McqOption.pinned`) and positional text ("All of the above", 以上皆是) never move, and
  `answerIndex` follows its option. With versions on, the answer key prints a grid per
  version and a version map (printed letter → version A letter). The letter rides the
  running header (`versionHeaderText`); the "Version B" label above question 1 prints only
  when page 1's header lacks it (`src/model/headerMarks.ts:versionInPageOneHeader`), and the
  clipboard, which has no header, prints it always (`RenderedWorksheet.headerVersionLabel`).
- **MCQ teacher notes are teacher-only and keyed by option.** `McqOption.rationale` lives on
  the option, so a shuffled version letters it where its option prints; `McqQuestion.provenance`
  is the source note ("Source: DSE 2023 Q1"). The teacher version prints them under the key,
  explanation first; the answer key lists them beneath the grid in Version A letters (and says
  so when versions are on). Absent or empty prints nothing, so an untouched document exports
  byte-identically; the student paper never carries them (`mcqRationale.test.ts`).

---

## The start screen (`src/components/start/`)

The app opens on a list of documents, not on a document. `StartScreen` is the list plus
the way in; `NewWorksheetForm` asks the once-per-document decisions, led by a required
name (`Worksheet.name`, never printed; every other field has a default).

- **The gate lives in `EditorHost`, outside the editor**, as session state (`chosen`) —
  it resets on reload, and an overlay inside the editor would run the paginator over a
  blank worksheet on every visit to the list.
- **The start screen is always home.** Leaving the editor clears `chosen`, unmounting it;
  there is no "Back" — the document just left reopens only from its own card.
- **Leaving the editor must flush the autosave** (the 1.2s debounce dies with
  `EditorApp`'s unmount). Both departure paths save **by value** — `store.save()` reads
  `getState().worksheet`, which `replaceWorksheet` has already swapped. Leaving awaits
  the write (`flushBeforeLeaving`) and marks clean only a value that was itself written.
  **"Clear saved documents" is the one leave that must not flush** (`clearSavedDocuments`):
  it marks the store clean before the clear, and the desktop `clear()` waits out saves
  already writing, so nothing writes the open document back.
- **A new document is saved before it is edited** — `replaceWorksheet` marks the store
  clean and autosave only fires on dirty, so an untouched new worksheet was never
  written.
- **`createWorksheetFrom` layers over `createWorksheet()`** — one definition of a new
  document; a test pins the two to the same shape.
- **Turning sections off rewrites `flow` and `layout` together** (the flow names
  elements by id).
- **The wizard is a form, not steps**; every field has a working default. Its document
  type is a gallery of the empty desk's page sketches (`start/PaperSketch.tsx`), and
  `start/startKinds.ts:START_KINDS` is the one list of the four kinds for both. A welcome
  card preselects its type; the New worksheet button preselects the last type created
  (`startKinds.ts:readLastKind`, a per-viewer key outside the `econ-worksheet:` prefix).
- **The row opens the document; the menu holds the filing actions.** Duplicating saves
  without opening.
- **A summary can outlive the document it names** — opening one says so and drops the
  row.
- **A file dropped anywhere on the screen**: one `.json` opens, one `.zip` restores, several
  are imported through `restoreBackup` (never overwrites; one status line), anything else
  flashes a refusal. Web `File`s and desktop paths share `start/fileDrop.ts:planDrop`
  (§Desktop shell for how paths arrive).
- **Delete moves to Trash** (`TrashList`, reached by "Trash (N)" beside the count).
  The document just left is clean and its editor unmounted, so nothing writes a
  trashed one back.

### Graphs 圖表庫 (`model/graph.ts`, `storage/graphs.ts`, `components/graphs/`)

A saved graph is a `DiagramBlock` outside any worksheet (`SavedGraph`: block, language,
fonts, `schemaVersion`). Design: `docs/design/graph-library.md`.

- **One migration chain.** `migrateGraph` wraps the block in a minimal worksheet at its
  own `schemaVersion`, runs `migrate()`, unwraps. A newer graph opens read-only and
  `save()` refuses to overwrite it (`NewerGraphError`). Unknown top-level fields ride in
  `__unknown`. `src/test/corpus/graph-v1.json` is frozen like the v1 corpus.
- **Never a worksheet.** One record per graph: `econ-graph:<id>` (outside
  `econ-worksheet:`), `worksheets/graphs/<id>.graph.json` on desktop (a subdirectory no
  rebuild reads). Listed per record; a bad one costs itself. `clear()` takes them.
- **Backup entries are `graphs/*.graph`, never `.json`**: every shipped `readBackup`
  restores any other `.json` entry as a (blank) worksheet. Restore never overwrites; a
  clashing id gets a fresh one.
- **Every diagram kind is a graph, edited by the worksheet's own surfaces** (no second
  path): axes on `DiagramCanvas`, flow on `FlowCanvas`, forum on `ForumCanvas` (+
  `ForumFields`), pie as its figure beside `PieSliceFields` (`DiagramDataFields.tsx`,
  shared with `DiagramEditor`). Each canvas takes the graph's own `language`/`fonts`
  (props win over the store; `FieldScopeContext` carries the language to the fields under
  it); `embedded` makes it a page surface: no Done, Escape never leaves.
- **A dialog over the editor owns ⌘Z**: the editor's undo stands down while `using` or any
  `aria-modal` dialog is open (`graphHistoryAction`), and swallows the chord so the
  browser's own undo cannot reach a field behind it. The canvases take `keysSuspended`.
- Thumbnails come from `diagramSvg`, filling an absolute box by `viewBox` (WebKit lets
  `max-height: 100%` overflow an aspect-ratio card, cropping a pie); images from
  `export/diagramImage.ts:rasterizeDiagram`. A standalone PNG keeps the pie's `url(#…)`
  patterns: the rasterized SVG is its own document.
  Copy writes one `ClipboardItem` (3× PNG, plus `<img width height>` at print size so Word
  pastes it printed size), started inside the click for Safari.
- **In and out of worksheets is a copy, never a link.** `graphBlockCopy` deep-clones
  under a fresh block id (diagram-internal ids kept), re-measured for the worksheet's
  language at the graph's width (a slot's width wins: an MCQ option). Re-basing a diagram
  on a graph (`rebaseOnGraph`) keeps the block's id, width and alt text, and is the same
  re-measure as picking that template, across kinds. Save to Graphs (`graphFromBlock`)
  takes every kind.
- **Use in a worksheet… opens the document the start screen's way** (`openSaved`), then
  `placeGraphInOpenDocument` appends through the store (one commit, ⌘Z removes it),
  writes the document at once by value (autosave waits 1.2 s), and asks the page to select
  the block (`blockSelectRequest`, taken once by the preview). A newer build's worksheet
  is refused in the dialog, before anything opens; a newer graph is never inserted.
- The embedded canvas's toolbar goes glyph-only below `2xl` (names stay for screen
  readers and tooltips) so it keeps one row at 1280; the worksheet overlay is unchanged.

### The launch splash (`src/launch/`)

The mark draws itself (axes, demand, supply, the point) and travels to the start screen's
toolbar mark. It is chrome, never IR: nothing reaches the `.docx`, clipboard or print.

- **Static, so it paints before hydration.** `SPLASH_HTML` sits in a React-owned host in
  `layout.tsx` (`dangerouslySetInnerHTML`, `suppressHydrationWarning`); `splash.css` draws
  it. `SPLASH_BOOT_SCRIPT`, inline in <head> after the theme script, decides, sets
  `<html data-splash>`, and runs the hand-off. Removing the overlay empties the host,
  never the host itself, so hydration matches whenever it lands.
- **The play rule is `splashMode`**: once per session (`sessionStorage`; a throw means
  play; a desktop cold start is a new session), `reduce` under reduced motion (fade, no
  travel). **Automation skips it**: `navigator.webdriver` or `?nosplash`; `?splash=1`
  forces it for filming. A reload never restores the editor, so it only covers the list.
- **It never makes anyone wait.** A click or key skips to the hand-off (the skip key is
  spent; shortcuts with a modifier still reach the app); it steals no focus. The flight
  waits for `[data-app-booting]` to go, then FLIPs onto `[data-launch-target]` if that is
  really on screen, else fades; the overlay is removed either way.

### The file dashboard (`start/FileDashboard.tsx`)

- **A grid of first pages, or a list.** Search, kind (by `hasCover`) and order narrow the
  index in `start/dashboard.ts:visibleSummaries`; none of it is stored with a document.
- **Search reads names and question text.** A name matches as typed (substring); question
  text matches through the 題庫's own rows and `searchRows` (`start/dashboard.ts:questionHits`,
  the start screen's `useBank` rows), never a second index, so the dashboard and the bank
  cannot disagree. A card found by its questions, whose name does not explain it, names
  the first matching question and a snippet: from the stem's excerpt as printed, else the
  matching line of `searchText` only when it has no Latin letters (lower-casing lost
  English case), else the stem's opening words unmarked. Before the bank index is read,
  and for a `bankHidden` document (no rows), only names match.
- **Each paper card shows its total marks** (`start/dashboard.ts:cardMarks`) from the
  index row's `totalMarks`, which `summarize` derives with `worksheetMarks` at every save
  (the cover's figure: best n of an "answer any n" section). A bank, a 0 and a row
  without the field (written by an earlier build; filled at that document's next save,
  never on read, so listing still rewrites nothing) show none. **No page count**: pages
  exist only after the preview measures the DOM, differ by edition (Student/Teacher,
  English/中文), and saves that never render (sync, bank writes, import) would leave a
  stale figure, so there is no honest number to store.
  The grid/list choice is a per-viewer `localStorage` key outside the `econ-worksheet:`
  prefix, which `clear()` treats as documents.
- **Each thing sits with what it acts on.** The sidebar starts work (one New worksheet
  button, then "Open a file…", which opens a .json or restores a .zip) and lists the
  libraries (Question bank) under Library; the document tools — Trash, and
  backup/restore/"Show … folder" behind ⋯ — sit in the dashboard header.
- **An empty desk welcomes** (`start/WelcomeDesk.tsx`): once the index reads empty, the
  four kinds appear as sketched pages opening the same form, plus Open a file / Restore a
  backup. The sidebar keeps its New worksheet button and Library but drops "Open a file…"
  (`StartScreen.tsx:StartNewSection`), which the welcome carries. Before the index is read
  nothing changes, so a returning teacher sees no flash. Nothing is added to the list for
  the teacher; with one document it is the list.
- **Folders narrow, never hide.** A folder column (All documents, then folders by name,
  with counts) scopes the list first (`dashboard.ts:scopedSummaries`); search, kind and
  order then work inside it. All documents shows every row, filed or not, and says which
  folder each is in. One level, no nesting. A card's menu has "Move to folder…" (a picker
  dialog — `Menu` has no submenus); a card or row also drags onto a folder or onto All
  documents (out of any folder). Deleting a folder with documents asks, then returns them to root; an empty one
  goes at once. Duplicating keeps the folder; a document started while a folder is open
  is filed there. The open folder is a per-viewer `localStorage` key like the view.
- **The document→folder drag uses pointer events; the editor's drags are HTML5.** The shell's
  native drag-drop handler is off (`dragDropEnabled`, § `dragDropEnabled` is off), so the
  webview delivers `dragover`/`drop` to the page as a browser does. This drag
  (`start/dashboardDrag.ts`, `start/useDocumentDrag.tsx`) was written as pointer events while
  the handler was on and swallowed every HTML5 drag, and keeps them: it starts after 5px of
  travel so a click still opens, captures the pointer only then (from the press, the release
  would retarget the click), finds the target by `elementFromPoint` → `[data-folder-drop]`, and
  calls `drop` once on release; Escape, blur or a release elsewhere cancel. Presses on ⋯ and
  inputs never start one.
- **A thumbnail is derived, never stored** (`start/thumbnail.ts`). It reads the IR through
  the clipboard backend plus a small cover emitter, in a shadow root, scaled from true
  page size; loaded lazily (IntersectionObserver), two at a time, cached in memory by
  `id:updatedAt`. Storing images would share the quota with teachers' documents.
- **Approximate by design:** no header/footer or page furniture (the clipboard omits
  them), first page ends at the first forced break or the first question that crosses
  the bottom margin, one language (English unless the English side is nearly empty).

## Editor layout (`src/components/`)

The preview is the centrepiece; the right sidebar shows **one thing at a time** behind
two tabs (Content = outline, Edit = selection); the tab follows the selection. Two left
rails: AddRail (insert) and PageRail (navigation, multi-sheet only).

AI translation, Check terms and the app-wide **Settings** dialog (not the per-document
**Setup**): § AI translation, glossary and app Settings.

### The sidebar is an inspector, not a second editor

**Printed text is typed on the page, and only there.** The panels carry what does not
print or has no page handle: marks, the MCQ answer key, option layout, structure verbs,
teacher-only answers. Where a panel once mirrored a paragraph or an option as its own
field, it now shows a compact excerpt row (`panelRows.tsx`) — an *address* for
reordering, deleting and scroll-into-view, never for retyping. The rule Word teachers
arrive knowing, and the one the table panel already followed.

- **The structured panel is a mark scheme grid**: one row per part/sub-part — letter,
  excerpt, marks, answer lines — with the row's verbs behind a `⋮` menu. A part whose
  sub-parts are individually marked shows its derived total as a pill, never an input.
- **A cleared source label/footnote emits nothing on the page** (§ renderSource), so
  the source panel keeps seed buttons ("+ Label", "+ Footnote") — absence needs a
  restore path that empty page-text cannot provide.
- **The hidden language is reached by switching the language mode** (toolbar
  EN／中文／EN+中) and typing on the page — the panels offer no second surface for it.
- **`textOfTarget` covers every target `applyEditTarget` can write** (the question-owned
  strings included), so per-run formatting works on options, statements and answers.
- **The panel never dead-ends**: every layout kind gets a panel (`LayoutElementPanel`
  in `Inspector.tsx` — section numbering/marks, spacer height, label-list rows, a
  sentence for divider/page break) and any selected element pulls the Edit tab over.
- **The link runs both ways**: the page marks its text with `data-page-target`
  (§ TextNodeView) and a panel row click scrolls there (`scrollPageTo`), the reverse
  of the page's scroll-into-panel.
- **One editing place per number**: the Outline's rows report sizes as pills; answer
  lines and spacers are edited by dragging on the page or in the element's panel.

### The structured panel shows what each card is (k-0474)

The user found the question text, sources, parts and answers all one colour, told apart
only by borders. Each is now a **panel kind** (`components/editor/panelKinds.tsx`):
`stem` grey, `source` plain, without a tint (k-1148; green until then), `part` blue (`accent`), `subPart` lighter blue,
`scheme` amber (`warn-ink`, "Teacher only"). They are made from theme tokens only, so
every theme gets them. A card sets two variables (`--kind`, `--kind-ink`), and
`globals.css` § Panel kinds draws the tinted body and header, the matching border all
round, the chip and the ring. **No stripe down the left edge** (k-0477, user u-oqzx: "i
dont really like the thin line on the left"): kinds are told apart by tint and border, and
sub-parts are grouped by indent, not a rule. Text on every tint is held at AA (4.5:1) in
every theme by `scripts/drq-panel-verify.mjs --theme=<id>`.

- **The ring goes on the innermost card that holds the page's selection.** That is the
  card whose control `markPanelTarget` marks; a parent card never also lights up. A card
  that is itself the target swaps the generic tint for its own ring. That card (the one
  you are in) also gets its border in full colour and a deeper header.
- **"Where am I" is derived from the model** (`panelLocation`, keyed on
  `selectedTargetKey`), the same way `targetOwner` opens rows. The DOM is never read.
- **Source cards fold.** A source opens when the selection lands inside it, or when it is
  added. Only a *change* of selection opens one, the rule part rows follow.
- **Other panels reuse the kinds instead of adding colours.** The marking-scheme editor
  sits inside `TeacherArea` (`scheme`).
- **The DRQ helpers store nothing new** (`model/drq.ts`). The starter, the source kinds,
  "Refer to Source …" and the essay note only set starting values or edit text, so a DRQ
  built with them opens in every released build. A data chart is the exception: it is a
  diagram variant and needs schema 3 (§ A data chart is a diagram variant).

### The contextual toolbar row (`preview/ContextBar.tsx`)

Word's "Table Layout appears when you're in a table": a second docked row under the
format bar (in its place when no text is selected) carrying the selection's structural
verbs — cell align, merge/split, table align and rules for the active cell; alignment
and the way into the drawing canvas for a selected figure.

- **One verb, one place**: rows/columns stay on the page's grid chips, padding, the
  cell picture and captions in the sidebar, and the panel's own copies of the bar's
  verbs were removed with it.
- **Cell text alignment lives only here** (T⇤ T↔ T⇥ T≡, `CellAlign`: left, center, right, justify; justify is stored as
  `TableCell.justify`, never `align`, so 0.8.5 and older print it flush left, `cellAlignOf`): the format bar
  hides its align group for a cell (`alignable`); a stored `TextFormat.align` is kept but
  aligns nothing. Table moves carry a drawn table glyph, so no arrow means two things.
- **Docks at the format bar's measured height** (`useFormatBarStep`): a narrow column
  wraps the format bar, and `DockShield` claims the 2 px seam either way. The format bar's
  ✕ is pinned top-right in a reserved lane, never a wrapping item.
- **Verbs act through `replaceBlock` by id** — the canvases' route — so the bar needs
  no owner and works on nested tables (a figure row's, a source body's) unchanged.
- Range rules carry over: align acts on the whole sweep and reads pressed only when it
  agrees; over a range Merge cells replaces Merge →/↓. A pie gets no Draw button (no canvas opens).

### The page's right-click menu (`preview/PageContextMenu.tsx`)

The Word reflex gesture. The render site that owns the click resolves the payload — a
paragraph knows its edit target, a cell its address, a picture its block id — never a
DOM walk. Groups are **built at open time in the event**, not during render (closures
stored in state that capture refs read as render-time ref access to the compiler), and
a menu with nothing to offer never opens.

- **It is the page's block-insert surface**: any payload naming a block offers "Insert
  below" — paragraph, a quick 3×3 table at the stem's indent, image (via a hidden
  file input reached by id), blank-axes diagram, source panel. The sidebar strip keeps
  the size grid and named templates. `insertBlockAfter` (`model/edits.ts`) does the
  splice: it descends into source bodies, treats a figure row's children as the row's
  own position, and **preserves the identity of untouched questions** (the render
  cache is keyed on the question object). `insideSourceBody` withholds the Source item
  one level down; `sourceCountAround` seeds the next letter.
- A cell's menu carries the grid verbs (`tableGrid` handlers) and merge (store
  `replaceBlock`); a figure's carries Edit drawing and Delete; a text target's Delete
  comes from `describeDelete`. Right-click on a cell/picture selects it first — the
  menu always describes what is now selected.
- **A question's box is the catch-all**: a right-click inside it that no finer target
  claimed (padding, beside a figure, derived text such as a number or marks) selects
  the question and opens its menu (`kind: 'question'`: the AI item). A row-layout cell
  with an edit target (an MCQ option, letter included) is a text target, like a
  paragraph. The browser's menu shows only where the page has nothing to offer (the
  box's menu is empty read-only). Layout elements have no box payload.
- Claims the modal layer while open, so the page's window-level keys stand down.

### What a document is called is not what it prints

`Worksheet.name` (optional, plain string, in `KNOWN_KEYS`) is what the document is
**called**: the toolbar, the outline header, the file list, the `.docx` filename.
`title` is the bilingual heading **printed** on page 1. They coincide on a plain
worksheet, which is why one field served both — and why renaming used to stamp a filing
decision ("DSE Mock 2026 (final)") across the top of the paper.

- **A rename writes `name` and never touches `title`.** Both routes — the toolbar and
  the start screen's dialog — go through `worksheetStore.rename`. The new-worksheet form
  sets `name` the same way (`createWorksheetFrom({ name })`), and Duplicate appends
  " (copy)" to it so the copy lists apart.
- **`documentName()` (`model/text.ts`) is the one fallback chain**: `name` → `title.en`
  → `title.zh` → undefined. It lives in `model/` because `export/` and `storage/` both
  need it and neither may depend on the other. Every consumer reads it (or
  `worksheetTitle()`, which adds the list's "Untitled"); a test greps all four. Two
  respelled copies existed, and each one kept showing the *printed title* after a
  rename.
- **Nothing that makes a document titles it.** The bank's "New worksheet from these"
  names it after the shared topic (else "Questions from bank") and leaves `title` empty,
  as the form does: the printed heading is the teacher's to type.
- **Absent `name` means the old behaviour exactly** — a document saved before the field
  existed names itself by its title, as it always did. No migration, no version bump.
- **`docProps` in the `.docx` is not this** — it carries the printed, language-aware
  `title` and must not follow the file name.

The toolbar's mark carries the app; the word beside it is the document's name
(`editor/DocumentName.tsx`), renamed in place on click or tap, in a wrapping field that
shows the whole name.

- **A name too long for its box is shortened in the middle, never only at the end**
  (k-0762). A school's papers share their start, so an end-cut left them all reading
  alike. `ui/elideName.ts` decides the text (first word + "…" + the longest end that fits,
  or the words where it differs from the teacher's other names); `ui/FittedName.tsx`
  measures with a hidden copy of the box. Used by the bar, the outline header and the
  start screen's cards and rows. The bar's brand word and the Setup/Watermark labels fold
  away below 1680px so the name has the room. On the start screen the whole name is a
  hover tip (when shortened) or a long-press tip on each card and row (`start/NameTip.tsx`),
  and heads the card's ⋯ menu (`Menu` `heading`), the touch way in with no long-press.

- **Blank and unchanged both store nothing** — the first is a slip that would leave the
  document reading "Untitled", the second would spend an undo entry renaming nothing.
  The decision is `renamedName()`, pure and tested; the component is the shell.
- **The box opens on the stored `name` only** — `worksheetTitle()` may be showing a
  fallback, and neither the printed title nor "Untitled" is text typed *here*.
- The name truncates at `22ch` with the full name as its tooltip, or a long one pushes
  Export off the bar.

### Settings live in a dialog

Once-per-document decisions → `DocumentSettings` ("Document setup"), a tabbed dialog from
the toolbar's and the outline's **Setup** (page-setup icon; the gear means app Settings).
It claims the keyboard via `useModalLayer()`. App-wide preferences are the separate app
Settings (§ AI translation, glossary and app Settings).
Header *text* is typed on the page; whether the header *exists* lives here.

- **Tabs group by where a thing prints** — the `furniture` tab reads down the page.
- **A choice between two layouts is shown, not named** (`BandPreview` draws actual
  zones; deliberately not `BandEditor`).
- **Deriving the same number twice is reported** (`duplicateComputedFields()`), not
  prevented.

`GroupHeader` (not `Eyebrow`) names regions a user works in.

### Where a new item lands: the insertion anchor

`insertAnchorId` in the store is **a position, not a selection**: the flow id a new
item lands behind (undefined = append). An explicit `afterId` wins.

- **The anchor advances onto what was just added.**
- **A dead anchor is cleared in `commit`** (`livingAnchor()`) — the single write path
  covers undo/redo and removals.
- **The flyout states its destination** (`flowItemLabel()`: derived question number or
  the element's own text).
- **A sectioned document's first question goes into its first section** (`firstSectionGap`),
  ahead of that section's closing line on the exam papers. Appending put it under the
  last heading. Unanchored questions and the stimulus only; the labels name the section
  ("in Section B") via `unanchoredQuestionSection()` and `sectionShortLabel()`. Drops are placed by the pointer and keep their full range.
- **An unanchored question goes to the section made for its type** (`fittingSectionGap`,
  `src/model/sectionFit.ts`): redirected only when its default section fits another type.
  A section's questions decide its type; an empty one is read by its heading against the
  registry's names. Mixed or unnamed fits nothing. A chosen anchor always wins; an
  unanchored bank or generated batch routes each question (a stimulus keeps its set).
- **Hovering previews the position; it does not take it.**

### Nothing lands after "END OF PAPER"

With no anchor a question would append after the closing line both exam papers end in.
`appendIndexFor` (`store/worksheetStore.ts`) walks back over the tail before splicing.

- **Derived from shape and format, never a stored flag** (a closing line is an ordinary
  text element a teacher may drag or reword).
- **Only a centred text element is walked past** — centring is what makes a closing
  line a closing line in both reference papers; ranged-left tail elements (the
  lead-in, "Answer any ONE question.") introduce what follows and must not be passed. A
  section marker stops the walk, keeping a new question under the last section.
- **Scoped to `paper1` and `lqMock`**; **questions only** (a layout element appended
  with no anchor genuinely means the end).

The gap affordance is chrome in the item's trailing edge, absolutely positioned
(**reserves no space**), drawing the drop indicator's own dot–line–dot (an insert and a
drop put an item in the identical position). `data-print-hide`.

### Direct manipulation on the page

```
click once on text         → caret where it landed · a drag selects words · format toolbar
click a number / margin    → select the question · Delete, ⌘C, ⌘X act on it
Enter                      → new paragraph (question text) · next option (MC) · finish (one-line field)
Backspace at start / Delete at end → join with the paragraph before / after
Esc or clicking away       → finish
hover in a gap             → insert caret + "+" → adds there
hover                      → margin drag grip → reorder
```

**One click types, as in Word** (k-0200, the user 2026-10-25, `docs/research/word-like-ux-2026-10-24.md`
G1/G2). Table cells did first (2026-10-17, `docs/Tables vs Word.md`); every field does now
(`InlineEditable`), except a header or footer field (`twoStep`: its chip drags between
zones, and the band is entered by double-click, as Word's header is).
- **No keystroke is dropped.** A letter typed on a field that is selected but not open
  opens it and is typed there; the letters typed while the next field opens (after
  Enter, Tab, a join) are held on the window (`heldKeystrokes.ts`, capture phase, 1.5 s
  at most) and typed at its caret on open (`RichTextEditable`). The split and the join
  render with `flushSync` so the field usually opens before the next key.
- **Enter** (`InlineEditable.onEnter`, `Preview` `fieldEnter`): a paragraph block splits at
  the caret (`model/paragraphs.ts` `splitParagraph`: the new block takes the format; the
  side not typed in stays with the first), an option or statement hands over to the next,
  every other field finishes. On the **last option** Enter starts the next one (E, F) up to
  the paper's limit (A–D on a Paper 1, A–F elsewhere), and on an empty option it added takes
  it back and finishes (`model/mcqOptionEnter.ts`, k-0263: never one of the first four, the
  key, or an option with words on either side, a picture or a note); the last statement
  finishes. Shift+Enter is a line break (`\n`) everywhere; a cell's Enter is that line break.
- **A key an input method owns is the browser's** (k-0263, `components/ui/ime.ts:isImeKeydown`):
  `isComposing`, keyCode 229, `Process`, an open composition, or within 40 ms of
  `compositionend`. Chrome sends the Enter that confirms a candidate composing, before
  `compositionend`; WebKit (Safari, the macOS app) after it, with `isComposing` false and
  229. Such a key splits, moves, joins and finishes nothing (on the page and in the sidebar's
  Enter-to-commit inputs), a dialog's Escape ignores it, and the held keystrokes never take
  one (holding it cancels the composition and keeps the Latin letters).
- **Backspace at a paragraph's start / Delete at its end** joins it to an adjacent
  paragraph block in the same list (`joinParagraph`; the other language joined with a
  line break). Each split or join is one commit, one undo step. Nothing changes a saved
  paper until the key is pressed: these are the blocks Add Text already makes.
- A cell's Delete is Backspace inside it; a swept range keeps the page-level Delete.

- **The format toolbar docks along the top of the page column**, `fixed` in viewport
  coordinates (inside the preview's `scale()` it would shrink), `left`/`width` from the
  sheet; the scroller reserves the band (`pt-14`).
- **Dragging grabs a margin grip, not the text.** Dragging a multi-selection member
  carries the whole selection.
- **Pictures resize where they are** (`ResizableBlock`): width is the only output
  (height follows aspect via `applyResizeBlock` — corner handles, not edges); delta ÷
  preview scale; committed once; clamped to the text column.
- **A picture's click target stays mounted while selected** (unmounting let the next
  click fall through and clear `selectedBlockId`); while selected it insets 6px clear
  of the corner handles.
- **Double-clicking a diagram opens the drawing canvas**; `EditorApp` hosts it. Edits
  commit via `replaceBlock` by id.
- **Clicking blank paper clears every page selection.** "Blank" is decided by what the
  click landed on (`isBlankAreaClick`), shared with the marquee. **The exemption list
  must name attributes something renders** — `blankClick.test.ts` greps the components
  for each exempted attribute.
- **Arrow keys nudge a diagram selection** through the same `dragHandles` a drag uses;
  the step is not zoom-scaled.
- **No layout shift while editing**: the in-place editor is a plain **`inline`** field
  (an `inline-block` cannot inherit the paragraph's hanging indent) and must not reset
  `text-indent`.
- **One language at a time** — bilingual halves are separate editable spans.
- **An empty bilingual side takes no line** (`InlineEditable.floating`): Word prints the
  other side alone, so its short prompt is `absolute` at its static position after the
  text, `data-print-hide`, skipped by the marks measure. Editing opens its line. Sides
  are keyed so the editor survives the move into the flow. `floatingPrompt.test.tsx`.
- **Keyboard delete stays safe**: Delete acts on a deliberate selection (a question, a
  picture, a header field), ignored while focus is in a field; `⌘Z` scoped the same way.
- **Only one layer owns the keyboard** (`ui/modalLayer.ts`): every keydown listener is
  on `window`, so all fire. Overlays call `useModalLayer()`; page handlers ask
  `isModalLayerOpen()`. A module-level counter, synchronous inside the event.
- **Delete picks the right unit per target** (`describeDelete`, `model/edits.ts`): a
  stem paragraph removes the block; a statement leaves the list; a table cell is
  emptied; an MCQ option cannot be deleted.
- **Selecting a component also selects the item that contains it.** A sub-component —
  an MCQ option, a picture, a table cell — is a *finer* selection, not a different
  one, so `selectOwnerOf` (`Preview.tsx`) points the sidebar at its owning question or
  layout element as the selection is made. Before it, only *typing* pulled the owner
  over (`EditorApp.handleEdit`), so the panel arrived one interaction after the
  selection it describes, or showed the previous question beside the component just
  clicked. The owner is resolved from the **model** (`targetQuestionId` /
  `targetLayoutElementId`), never by walking the DOM for a `data-question-id` — a
  stimulus's blocks nest exactly like a question's. This cannot cost a question its
  Delete: the whole-item handler still stands down for every finer selection, below.
- **The sidebar scrolls its matching control into view.** The page publishes the
  selection as an `editTargetKey` (`store.selectedTargetKey`, mirrored one way like
  `selectedElementId`); each panel control carries the same string as
  `data-edit-target`; `Inspector` finds it and scrolls. **`block: 'nearest'`** — a
  control already on screen must not be yanked, since the common case is a teacher
  working within one question whose fields are all visible. Keys are built from
  **ids, not positions**, or a reordered option would scroll to its neighbour.
  The match is also **marked** (`editor/panelTarget.ts`): `data-edit-current`, styled once
  in `globals.css` as an accent tint, a 1px accent outline all round (at -1px, over the
  box's own border) and a one-shot ring (off under reduced motion); no bar down one edge
  (the user asked for it gone, k-0477); background, outline and shadow only, so nothing
  moves. A
  component with no control of its own marks its owner's (a cell → its table). A
  `MutationObserver` re-marks a row that remounts; `PartTopics` scrolls its row only if
  the marked control stays in view.
- **The finest selection owns Delete.** Four handlers, one per selection — text target,
  picture, table cell, whole item — and the whole-item one is destructive. Clicking any
  component inside a question also selects that question on the way up, so the
  whole-item handler must stand down for **all three** finer selections
  (`if (selectedElement | selectedBlockId | activeCell) return;`), each also a
  dependency. Every window listener fires, so standing down is the only way to yield
  the key; without it Delete took the component *and* the question with it.
  `preview/deletePrecedence.test.ts` holds the chain.
- **The question's own body deselects what is inside it.** The coarser selection
  replaces the finer one, mirroring the layout branch. Before it, a component could only
  be dropped by selecting a *different* one or leaving the question entirely: clicking
  the question's own padding — the gap between two parts, beside a stem — left it
  ringed, the sidebar on it and Delete armed for it. Safe to clear unconditionally
  because **this handler is never reached by a click on a child**: every finer path
  (`InlineEditable`, `ResizableBlock`, a cell's text) calls `stopPropagation` precisely
  so the wrapper owns question selection, and the parent selection a component click
  produces comes from `selectOwnerOf`, not from here. **A table cell is the one
  exception** — it activates in *capture*, on the way down, so a click on its padding
  sets the cell and then arrives here; clearing would undo the selection that same
  click just made. (An *empty* cell has no padding to land on: its field takes the
  whole cell.) `deletePrecedence.test.ts` pins both the clearing and the child
  `stopPropagation` calls the exemption depends on.
- **Everything routes through `commit()`** — undo/redo and autosave with no special
  handling.

**The page rail shows real pages** (`editor/PageThumb.tsx`): each card is a scaled
**clone of the rendered sheet** from `#print-root` (no third render pass), inert
(`cloneNode`, `aria-hidden`). Editing chrome is stripped; selection found by
`aria-current`. Refresh ~200ms after the DOM settles via `MutationObserver`
(`editor/railWatch.ts:RAIL_WATCH`), which must include **attributes**: a restyle in place
(Between 2 → 3 lines rewrites a gap carrier's `margin-top`) adds no node and no text, and
without it the cards stayed one change behind (k-0845). Only the sheets the records name
re-clone (`watchPreview` → `bumpRevisions`), since copying every page of a long paper after
each pause froze it; a record on no sheet (the stack, a node already gone) counts as every
sheet (k-1018). 152px wide (at 104px a band's
zones read as one clump). The clone is scaled to the card's **inner** width (inside its
1px border), and every border side that would scale below one device pixel is repainted
in the clone at exactly one device pixel, as a background layer at the same edge in the
same colour and dotted/dashed/solid style (`editor/thumbHairlines.ts:reinforceHairlines`):
at ~0.16× a 1px dotted answer row is a third of a device pixel, and WebKit drops most of
them (k-0976: eleven answer lines showed as two or three). A background takes no room,
so nothing in the clone moves; thickening the border instead would shrink a bordered
box's content and could rewrap a table cell. Styles are read from the live sheet, walked
in step with the fresh clone, before its chrome is stripped. Proof:
`scripts/thumb-lines-verify.mjs` (every card against its page, Chromium + WebKit).

### Layout rules

- **Weight matches consequence**: one `Button`/`IconButton`; `primary` reserved for
  Export, `danger` destructive, `subtle` recedes until hovered.
- **Row actions are progressive**: width goes to the stem excerpt; the rest behind `⋯`.
  Glyph-only buttons take a required `label`.
- **Selection is bidirectional**: either pane selects, the other scrolls into view.
- **Depth is carried by rule and label, not more boxes.**
- **Hover changes colour, nothing else**: a clickable row or button answers the pointer
  with a background or text tint; no accent bar, nudge or new decoration. The accent bar
  marks the selected item only.
- **The page is placed by its scaled width** (`Preview`'s `#print-root` margin): centred
  while the scaled sheet fits the column, else from the column's left edge. Placing the
  unscaled box (`mx-auto`) put a fitted page under the sidebar at 1024, and a zoomed one
  past the left edge where no scroll reaches.
- **The page column is never squeezed to nothing** (`src/components/editor/columns.ts`,
  u-tctp): the add rail, page rail and side panel are fixed widths (76 + 152 + 400), and the
  page took the rest, so a 678 px Split View fitted the sheet to 2 px and a phone drew it
  full size under the panel. `editorColumns` keeps the page column at least
  `PAGE_COLUMN_MIN` (300) while a panel can give way: the page rail first, then the side
  panel. A panel that gives way is a 28 px strip and opens *over* the page (closed until
  asked; a request that opens a sidebar tab, 題庫 or ✦ Write, opens it), so opening it never
  re-fits the sheet. Fixed chrome keeps clear of the panel through `--side-panel-w`, never a
  hard-coded 400. Guard: `columns.test.ts` (every width 320–2000, and the page-break chip's
  44 px targets against the smallest fitted page).
- **A list is one Tab stop; arrows move within it** (the 題庫 tab's rows, the bank's
  review rail): the current row holds `tabIndex` 0, the rest -1, and the focus ring is
  the accent inset ring in both themes.
- **A scroll pane that can hide content shows an edge hint, not a forced scrollbar**
  (macOS overlay scrollbars are invisible until scrolled): `useScrollEdges` +
  `ScrollEdgeHints` (`src/components/ui/`), as on the start screen's aside.

### Notices float; they never take space (`src/store/notices.ts`, `ui/NoticeLayer.tsx`)

- **A result, failure or offer that can go away is a notice, raised with `notify()`**
  (or `useNotices()` in a component), never rendered inline. Inline, every one moved the
  page when it came and again when it closed. The same `id` replaces; same text re-flashes.
- **Where it shows**: the app's one stack, bottom-right (`NoticeLayer`, mounted once in
  `EditorHost`, so the start screen, 題庫, Graphs and the editor share it), newest on top,
  four visible then "+N more". A bar docked along the window's foot reports its height
  (`useNoticeInset`, 題庫's selection tray) so the stack sits above it. Clear closes that
  tray at once; its Undo is a "List cleared" notice (`bankCart.ts:listClearedNotice`).
- **Dialogs**: a notice raised inside a `Dialog` (context, or `useDialogNotices()` +
  `noticeScope` for the component that renders the dialog) floats over the foot of that
  dialog's body and closes with it. The app stack sits under the scrim (z 48 < 50), so no
  notice hides behind a backdrop and none is ever a click outside a dialog.
- **Lifetime**: plain info/success fades after 6 s, paused while hovered, focused or the
  window is in the background; one whose button is a convenience (`autoHide`, Show in
  Finder) fades after 10 s; warnings, errors and any other button stay until closed.
  Escape never closes one, and a notice never takes focus. Details wrap, never truncate.
- **History-bound actions** (`live`, an Undo) go when history moves past them and when
  the editor unmounts (`holdHistoryNotices` in the Toolbar): an Undo on Home would edit a
  document no longer on screen, which never saves.
- **Stays inline**: field validation beside its input, persistent state (the newer-build
  read-only bar, "Not saved yet", a read-only pattern list), and the floating run/review
  bars (AI, 題庫 review), which are tools rather than notices.
- Guard: `src/store/notices.test.ts` fails on a live region drawn as an inline banner.

---

## Interface language (`src/i18n/`)

Settings → Language 語言 (`econgen.settings.language`, `{ ui: 'en' | 'zh-HK' }`) switches
the chrome between English and Hong Kong Traditional Chinese. Design and wording:
`docs/design/ui-language.md`.

- **Chrome only.** The paper, the IR, `.docx`, clipboard and PDF, document defaults and
  the editing language never read it; a document prints identically in either language.
- **Paper language is a separate field** (`paper: 'en' | 'zh' | 'bilingual'`, default
  `'en'`, no version bump; `src/settings/paperLanguage.ts`). It is read once where no
  document decides: the editor's starting mode, the new-worksheet form, the 題庫 view (and
  papers made from it), new graphs; paste import takes `paperSide()`. Never the chrome;
  an open document's language is its own, and documents store none.
- **Curriculum names are paper-side.** Topic and sub-topic names follow the view language
  (`useViewLanguage()`: the 題庫 screen's view, the sidebar's document mode, else the paper
  language) through `topicNamesFor(language, room)`, both names only where there is room.
  No exception (k-0500): the 題型 map and sort board read the 題庫's view; the question
  studio names key points in its own Language (`studioView.ts:syllabusName`); the Past paper
  screen in its EN/中文 toggle; the coverage report in `reportLanguage`.
  Question excerpts likewise (`rowExcerpt`, and the Edit panel's rows through `biExcerpt`:
  the view's side, else the other). A 中文 entry that glues such a name to Chinese is a
  `spaced` template (`src/i18n/spacing.ts`).
- **English is today's text exactly**, so English mode changes nothing and existing tests
  hold. Chinese drops the English half of bilingual chrome.
- **Catalogues are co-located** (`messages.ts` beside the components; `defineMessages`
  nowhere else), so areas translate in parallel without a shared file. Both languages are
  required by type; a function entry takes the same arguments on both sides.
- **Read through the setting**: `useMessages` re-renders on change; non-React code takes
  a `uiLanguage()` snapshot. `<html lang>` follows it (boot script, then `LanguageEffect`)
  so the browser picks Hong Kong CJK fonts.
- **Guard tests** (`src/i18n/catalogues.test.ts`) import every catalogue and check every
  entry against `src/i18n/terms.ts`: terms kept in English, no Simplified or Taiwan forms,
  full-width punctuation.
- **No new English-only chrome** (`src/i18n/literals.test.ts`): a ratchet over every
  component's UI literals (the TypeScript AST, not regexes) against
  `src/i18n/literals.baseline.json`. A file may only lose literals; `node
  scripts/i18n-literals.mjs --write` records the drop. Paper directories are not scanned;
  a printed literal inside a component takes `// i18n-ignore: <reason>`. The jev guard
  (`ui-text-both-languages`) reminds at write time.

---

## AI translation, glossary and app Settings

Every AI action is a **verb behind one door**, the ✦ AI menu: Fill missing 中文 / English,
Re-translate, Check terms against the EDB Economics glossary (2020, keyless), Write
answers & mark scheme (E1), Questions from a source (E3), Check question quality (E4) and
Improve wording (k-0549). A verb runs with the teacher's own key, writes its result straight
into the document as one commit, and is reviewed afterwards on the page. Check terms and
Improve wording write nothing by themselves: each finding carries its own Accept, and the
bar's Replace N / Accept all applies the rest as one commit. App Settings holds the provider and
key. This section covers the door and the run, then the glossary, the text walk, the
provider layer, Settings and the translation engine; E1, E3 and E4 follow as their own
sections.

Rules every verb keeps:

- **Nothing new is persisted in documents.** No schema bump, no `KNOWN_KEYS` change.
  Settings live under `econgen.settings.<section>`, keys in the secrets store — never in a
  worksheet, a backup or settings. (One exception, teacher-authored data: the translation
  terms ride in a backup as `terms/translation-terms.csv`.)
- **One walker, every consumer.** Collection, the untranslated count, scoping, Check terms
  and apply all read and write BiTexts through one identity-preserving walk
  (`src/model/textSlots.ts`); a visit that changes nothing returns the same `Worksheet`.
- **Collected from the model, never the IR or DOM**, so derived numbers, marks and default
  wording never reach a request, and an absent prefix or suffix stays absent.
- **One commit per run**, every write stale-guarded; hard failures are never written;
  `readOnly` is inert. (The question bank has no undo stack: one save per document per
  question, and its own Undo all; § The question bank, a second surface.)
- **Network only on an explicit click** (a verb, a field Fill, Save & continue, Save &
  test, Test, List my models).
- **One app dialog at a time** (`src/store/appDialogs.ts`): Settings never stacks on another
  dialog. AI results are reviewed on the page, not in a dialog.

### The AI door (`src/assist/`, `src/components/ai/`)

- **Verbs register themselves** (`src/assist/registry.ts:registerVerb`; one import per file
  in `src/assist/verbs/index.ts`) against the contract in `src/assist/types.ts`: a group,
  a label, `available(ctx)` (null hides it, else a count or a disabled reason), `needsKey`,
  an optional `input`, and `run` returning `inserted`, `findings`, `nothing` or `error`.
- **Paused verbs** (`src/assist/paused.ts:PAUSED_VERBS`): E1, E3 and E4 are built and
  registered but hidden from teachers until the AI is good enough — `menuGroups` skips them
  before `available()`, and `startVerb` refuses them, so no entry point, preselect or Retry
  reaches them and E3's lazy engine is never fetched. Remove an id to bring one back.
- **One door.** Every entry point calls `openAi` (`src/assist/menuStore.ts`): the toolbar's
  "✦ AI" (`src/components/ai/AiButton.tsx`, the untranslated count as its badge), ⌘J /
  Ctrl+J, the page menu's "✦ AI…", the multi-select bar's "✦ AI", and Export's paper check
  ("Open ✦ AI" closes Export and preselects the fill or Check terms verb). None exists in a
  read-only document; the ⋯ menu keeps only Settings…. The one other AI control is
  `BiTextField`'s "✦ Fill …".
- **Scope** (`src/assist/scope.ts`): the selection as an `AiScope` — a printed text, a
  table or figure, questions, else the whole paper. A right-click builds it at event time
  (`src/components/translate/translateMenu.ts:pageAiScope`: the text, a cell's table, the
  block, else the emitting question, which the question's own box names outright; `questionId` on every `PageMenuPayload` picks a
  Duplicate's copy), so nothing new is read at render time and `ctxStamp` is unchanged. The
  menu's chip offers that scope, its owning question and the paper (`scopeChoices`).
- **The menu** (`AiMenu`) lists the offered verbs by group with their counts, filters as
  you type, and says on the highlighted row what it sends where. A key-needing verb with no
  provider opens the SetupCard; a verb with `input` (E3's source) its input step; any
  other runs at once.
- **First-run setup is the SetupCard** (`src/components/ai/SetupCard.tsx`), over the
  Settings section's reducer and runner (`src/components/settings/sections/aiSection/setupCardFlow.ts`,
  live deps in `aiSetupLive.ts`). Gemini is Recommended and first; in Hong Kong it works
  through a VPN, so its note (`hk.note`, `keyHint`) says to turn one on before the key page
  and keep it on. The radios only show a provider; the key is saved and `ai.provider`
  committed only after a passing test (`requireOk`), then `onReady` runs the clicked verb.
  A region refusal is one line: turn on a VPN, then Try again · Use DeepSeek · Use Qwen.
  Settings stays the place to manage providers, models and Remember.
- **`BiTextField` fills one field inline** when a call site passes `translate` (what it
  holds; without it there is no button, since a guessed kind would drop the wording
  rules). `src/components/translate/fieldFill.ts` decides the button and runs one fill,
  written through the field's own `onChange` (one commit) only over an unchanged source and
  a still-empty side. A result a page fill would mark `look` is shown with *Insert anyway*,
  never written silently. Without a provider it deep-links to Settings — never over a
  modal layer (Setup, a canvas), where the button is disabled instead.
- **Settings** opens from the editor's ⋯ menu (hint only on desktop), the gear
  (`SettingsButton`) at the far right of the start screen's and the bank's top row, and
  ⌘, / Ctrl+,, each hidden while no section is registered. The editor bar has no gear:
  at 1024 px it would cost the document name a third of its width.

### Running and reviewing AI results (`src/assist/runStore.ts`, `src/components/ai/`)

There is no pre-insert review. A verb click runs, writes, then shows what it wrote.

- **One run at a time** (`useAiRun`): running → review, or error. It builds the verb's
  context from the menu's scope, refuses while read-only, and after an insert switches the
  view to the side or the Teacher version it wrote.
- **Direct insert, one commit.** Fill missing 中文 / English and Re-translate
  (`src/assist/verbs/translate.ts`) plan with the defaults a click implies — one direction,
  teacher text when the Teacher version shows or `ai.includeTeacherText` is on (alt text
  never: `roleAllowed` in `src/translate/plan.ts`, so Fill counts what the badge does), diagram
  labels on, symbol copies per the edition rule — run, then make ONE `applyTranslations`
  with every usable result. Hard failures come back as `failed` items; warnings and content
  risks are written and come back as `look`. Stale-guard skips are reported, never retried
  silently. Stop keeps finished chunks and writes them.
- **One unit: printed texts** (`src/assist/verbs/translateShared.ts:fillCount`): a deduped
  job is as many texts as it prints, a copied symbol one. The menu count, the running
  progress and the summary all count it; the sends line counts only what is sent
  (`textsIn`).
- **Undo all belongs to its commit** (`commitUndo`): live only while that commit is the
  latest, so a later edit or ⌘Z retires it rather than undoing something unrelated. A
  `look` item's one action (Remove, or the glossary's own fix for a reversed term) and each
  Check terms fix is its own commit; Replace N applies only the safe fixes (wrong forms,
  never a textbook variant or a lower rank) in one.
- **The bar** (`AiBar`) floats over the page column and never reflows it: progress and
  Stop, then the summary, tone chips, ‹ ›, Undo all / Replace N and Done, or an error with
  exactly the actions it names (Retry reruns the same verb over the same scope; a region
  error leads with Try again — a VPN fixes Gemini — then DeepSeek and Qwen). It claims no
  modal layer; Escape inside it ends review.
  `ItemCard` sits by the item's text.
- **Highlights are imperative** (`src/components/ai/pageMarks.ts`): a `data-ai-mark`
  attribute on `#print-root [data-page-target]`, re-applied by a MutationObserver, styled
  under `@media screen` only. The IR and `ItemBody` read nothing new; nothing prints and
  the `.docx` never sees them. They clear on Done, Undo all, a new run or another document.
- **Browser run:** `scripts/ai-verify.mjs` serves `out/`, points Custom at
  `scripts/ai-mock-server.mjs` (canned replies, no key) and drives Chromium and WebKit
  through 30 checks per engine in six groups (entry, translate, terms, setup, error, field;
  `--only=` picks some). The answers, source and quality groups are kept but skipped while
  their verbs are paused; entry asserts the menu never lists them and a last check that
  E3's engine chunk is never fetched. It asserts nothing is sent before a verb click, Save
  & continue or Fill, and that no real provider host is reached. Production code has no
  test hooks.

### The question bank, a second surface (`src/assist/bankRun.ts`)

The bank screen (`src/components/bank/page/`) offers Fill missing 中文 / English and Check
terms over saved documents, not the open one: for the question on screen, the questions in
the list, or every question the review page shows. Re-translate is not offered there (it
overwrites a teacher's own words in every copy); E1, E3 and E4 stay paused. The door is
`BankAiMenu` beside Filter; the run store is `src/components/bank/page/bankAi.ts`; the bar
is `BankAiBar`, in the editor bar's voice and look (its pieces are shared,
`src/components/ai/barParts.tsx`).

- **Same engine, pure rules.** Plan, run, validate, the glossary and `applyTranslationBatch`
  are the editor's; the store-free rules live in `src/assist/fillRules.ts` and
  `src/assist/termRules.ts`, which the editor's verbs re-export. `runErrorAction` takes the
  run it drives, so errors offer the same actions on both surfaces.
- **One question at a time.** Each question is read from its document, planned with the
  defaults a click implies (the side asked for; teacher text when the preview shows Teacher
  or AI Settings include it; symbol copies as that language's edition prints), sent, then
  written before the next. Progress counts questions; Stop keeps every question done
  ("Stopped. 12 of 40 done."). A question missing nothing on that side is skipped silently.
  Over 20 questions asks first, with a rough time (`CONFIRM_OVER`, `SECONDS_PER_QUESTION`).
- **Every identical copy** (`src/library/sameCopies.ts`). A question lives in several
  documents. A result computed on the shown copy is written into every copy with the same
  `lineage.rootId` and the same `contentKey` before the change, slot for slot (a copy's
  slots walk in the same order to the same texts; only their ids differ), so they remain
  one version after it. A copy already different is left alone. Never written: a document
  in Trash (saving would bring it back), one hidden from the bank (the bank does not reach
  into it, as topic edits do not), one from a newer build. Each document is loaded,
  checked (`contentKey` and every text lined up) and saved in one step, through the same
  queue as the screen's topic writes; a copy changed underneath is skipped and reported,
  never overwritten.
- **Undo all** keeps each written copy's `before` for the visit and puts it back only where
  the copy still says exactly what the run wrote; tags, their stamp and lineage stay as
  they are now. Check terms' fixes (one finding, or Replace N) join the same Undo all.
- **Review after.** Reviewed questions carry a ✦ in the rail, a note above the paper and
  marks on it (`PaperPreview`'s `markTexts`, inside its shadow root, screen only); a
  Missing filter keeps the questions it filled in view until the review ends.
- **Leaving stops it.** The run belongs to one visit of the bank screen: Home, Open in
  worksheet, Add to and New worksheet stop it and wait for its last write (`settle`), so
  nothing is written once the editor may hold the document.
- **Browser run:** `scripts/bank-ai-verify.mjs` (Chromium and WebKit, the same mock).

### The glossary (`src/glossary/`)

The EDB Economics glossary (2020), bundled verbatim as `src/glossary/data/edb-economics-2020.json`
(sha256 pinned by `src/glossary/parse.test.ts`; © HKSAR Government, outside the MIT grant —
`src/glossary/NOTICE.md`, `GLOSSARY_ATTRIBUTION` in `src/glossary/attribution.ts`). The
data is evidence: corrections and policy live in `src/glossary/overrides.ts`, never in the JSON.

- **Loading.** `loadGlossary` (`src/glossary/load.ts`) dynamic-imports the data and the
  engine (`src/glossary/glossary.ts:createGlossary`), memoised; a failed load is retried by
  the next caller. Nothing else names the data (`src/glossary/load.test.ts`), and
  `scripts/check-web-bundle.mjs` proves it is a lazy chunk once UI imports it.
  `useGlossary` is null until it resolves.
- **Parse** (`src/glossary/parse.ts`). `；` ranks (first preferred), ` / ` equal variants,
  `(1)…，(2)…` senses; qualifiers become `note`; 住户 displays as 住戶. English forms add
  the abbreviation only where it spells the words ("real GDP").
- **Preferred = rank 1**, with one exception: `PREFERRED_OVERRIDES` (the import family →
  進口). It drives `preferred`, pins, the check's `ok` and every suggested fix; 入口 passes as
  not preferred. The GDP family pins sense (1), Hong Kong usage.
- **Term preferences** (Settings → Translation terms, `src/glossary/choices.ts`). Layers,
  lowest first: the JSON (never edited), `PREFERRED_OVERRIDES`, the teacher's choices, then
  the related terms that follow a choice. One `chosenOf(entry)` feeds `preferred`, pins, the
  check and both fixes, so a choice reaches everywhere an override did; other listed
  renderings pass as not preferred (`chosen` on the check names it the teacher's). Choosable:
  equal-meaning renderings inside one sense, and across the GDP family's two senses; never
  between different meanings (capital, credit). Related: an entry whose English contains the
  parent's and whose preferred rendering contains its default; a swap the data does not list
  is *derived* (accepted, pinned, matched) only for a core parent's single default, never
  into the GDP family, a deny form or another entry's rendering. `loadGlossary(prefs)` builds
  one glossary per preference set from a once-made parse; stale rows are dropped
  (`sanitizePreferences`). With none, output is pinned to the pre-feature digest
  (`src/glossary/choices.test.ts`).
- **The teacher's own wordings and terms** (v2 of the setting). An own rendering of an EDB
  entry (`entry.own`) is an option in its preferred sense: matched both ways, accepted (not
  preferred unless chosen), and choosable like a listed one. A teacher's term is an entry
  appended after the 1350 (`entry.custom`, `raw: ''`), so EDB ids never move; the English
  and Chinese matchers are rebuilt with it, so leftmost-longest lets "digital GDP" win over
  GDP inside it. One naming an EDB entry (`edbKeyFor`) or an earlier term is dropped.
  Findings on either say "yours", never EDB (`TermCheck.chosen` / `custom`).
- **Match** (`src/glossary/matchEn.ts`, `src/glossary/matchZh.ts`, folds in
  `src/glossary/fold.ts`). English: a token trie with spelling, plural, hyphen and
  possessive folds. Chinese: a character trie on folded text whose index map returns the
  teacher's own offsets. Both leftmost-longest; `matchEnAll` keeps nested terms.
- **Check** (`src/glossary/check.ts`). One result per outermost source term, first rule
  wins: ok-abbr, ok, not-preferred, deny form, coverage conflict, near, missing. A lower
  rank or a deny form gives one result per output occurrence, each with its own fix. The
  **coverage rule** — the longest glossary span over a rendering must belong to a source
  term — stops 低彈性需求 passing for "elastic demand". Only a single-word term may also be
  covered by a term the source rewords ("unitary elastic" → 需求彈性; `reshapedInSource`).
  A covering term whose key extends the source key also stands (`extendsKey`: demand →
  需求曲線, tax → 徵稅); one that only contains it (inelastic, non-price) or inflects it
  (quantity demanded) does not.
  A rendering inside or touching a deny form never counts. Generic-tier words are info only.
- **Fixes are safe to apply together.** They never overlap: a fix inside a longer one drops
  its result (總供給 → 總供應 mends supply's 供給). None spans folded-away text (a line
  break, a blank), and none rewrites a deny form inside a longer glossary term (公共財產).
- **Deny list** (`src/glossary/deny.ts`): rows are entry-scoped, cite evidence, and obey the
  invariants in `src/glossary/deny.test.ts`. `autoFix` replaces non-reversal forms, longest
  first, under the same guards, never inside sub/superscripts; the new text takes the
  format of the span's first character.
- **Pins** (`src/glossary/pin.ts`): the preferred rendering only, first occurrence first,
  capped at 200; ZH→EN never pins a generic word, a one-character term, or a piece of an
  elasticity predicate (缺乏(價格)彈性 is "(price) inelastic", not scarcity). The reverse
  check (`checkZhToEn`) skips the same hits, and warns only on a missing 3+ character term
  with a multi-word key; a word the English may rephrase (徵稅, 企業) is a note.
- **Seeds stay on the glossary**: `src/glossary/seededTerms.test.ts` checks every template,
  preset and sample — no warning, and rank 1 except the rank-2 gap short forms.

### Text slots, the walk and apply

`src/model/textSlots.ts` is the contract: `TextSlot`, `TextWalker`, `TranslationWrite`,
`ApplyReport`, and the identity helpers `patch`, `mapSame`, `sameRuns`, `missingSide`.

- **One walk.** `mapWorksheetTexts` (`src/model/textWalk.ts`) visits every BiText in print
  order: title and instructions, cover, bands (masthead, header, page-1 header, footer,
  page-1 footer), the flow (layout and questions interleaved), the margin note. Questions
  go through the **required** registry hook `mapTexts`; diagram text through
  `mapDiagramTexts` (`src/model/diagramText.ts`). Never visited: `name`, `__unknown`,
  pre-v1 shapes, questions of an unknown type.
- **Identity.** A visitor returning `slot.text` leaves the slot; an all-identity visit
  returns the same `Worksheet`, and a write rebuilds only the objects on its path — so the
  per-question IR cache stays warm and an all-stale batch commits nothing.
- **Absent stays absent.** An absent prefix, suffix, caption or note is not a slot. A band
  field's legacy `label` is visited as its prefix and written through `applyBandFieldSide`;
  a suffix write moves it to `prefix` too, since any write drops `label`.
- **Paths** (`q:<id>/part:<id>/blocks/b:<id>`) are request-local; a repeated segment gets
  `#2` (Duplicate keeps block ids). `slotsForTarget` matches a page `EditTarget` by deep
  equality and may return both copies.
- **Unprinted** (a disabled header/footer's bands, question-level answer figures under
  parts, merged-away table cells) is a slot but never a gap.
- **Counting.** `needsTranslation` asks whether this edition prints the missing side;
  teacher text counts only in the teacher version, alt text never, and symbol-only text
  (`isSymbolOnly`, `src/model/symbols.ts`: short tokens and capitals, minus English words
  such as `PAPER`, `ONE`, `No` — `CAPITAL_WORDS`) only where it would print as a gap. The toolbar
  pill is `useUntranslatedCount` (`src/components/editor/useUntranslatedCount.ts`), cached
  per question object and mode (`questionUntranslated`: a count, never paths). `checkPaper` counts inclusively (EN+中, teacher) by default
  and takes Check terms' result as a precomputed `TermSummary`; it imports nothing from
  the glossary or translation.
- **Apply.** `applyTranslationBatch` (`src/model/translationApply.ts`) writes one side per
  slot, skipping a write whose source or target changed since it was read
  (`sourceChanged`, `targetChanged`, `gone`). A diagram whose text changed is re-measured in
  `'bilingual'` before and after, and resized only when that measure moved (never when
  cropped). The store's `applyTranslations` is one `commit` — one undo — refused when
  read-only or when another document is open.
- **Guards.** `src/model/textWalk.census.test.ts` proves every stored `{en, zh}` in the
  corpus, presets, fixtures, diagram templates and `src/test/translateFixture.ts` is a slot;
  `src/model/diagramText.test.ts` holds diagram text to `handleText` parity.

### The provider layer (`src/ai/`)

Contracts in `src/ai/types.ts`; presets are data (`src/ai/providers.ts`); one flat response
schema and its guard (`src/ai/schema.ts`). `createClient` (`src/ai/client.ts`) is the only
way to a provider: it checks the config, runs the structured-output ladder and throws
`AiError` only. Rules:

- **Three adapters, quirks as data.** Gemini native `generateContent`, one OpenAI-compatible
  adapter, Anthropic Messages (`src/ai/adapters/`). A provider's odd parameters live in its
  preset (`extraBody`, `extraHeaders`, `maxTokensParam`, a model's `extra`), never in a branch.
  No `temperature` for anyone; Gemini never gets `thinkingBudget`.
- **One file sends.** `src/ai/http.ts:send` is the only `fetch` in `src/`
  (`src/test/networkCalls.test.ts`): `credentials:'omit'`, `redirect:'error'`, no referrer,
  the response body read to at most 2 MB, the key only in a header (`x-goog-api-key`,
  `x-api-key`, Bearer).
  Transport retries live here: a 429 once if it asks ≤ 20 s, a 5xx or overload twice, a
  network `TypeError` once. The caller's signal and the timer are combined by hand; the
  abort reason decides `cancelled` vs `timeout`.
- **How long a request may take (k-1039).** A plain one: 120 s in all, retries included. A
  streamed one: 90 s with no bytes arriving (keep-alives count), 10 minutes in all. An own
  Claude key's request over `src/ai/client.ts:LONG_READ_TOKENS` is streamed even when nobody
  watches, with the same retries while none of the reply has arrived. The hosted relay keeps `RELAY_TIMEOUT_MS`
  in all (below). A timeout is never retried here, and a studio run sends nothing more after
  one (`src/questionStudio/run.ts:stopAfterTimeout`): asking again is the teacher's Try again.
- **A reply that broke off part-way is never asked for again by itself (k-1132).** What arrived may be
  charged, so once an AI job's answer has begun, a dropped line is `server` with `cutOff`
  (`src/ai/http.ts:readBegun`; a stream: once some text came): no transport retry, no fall-back from
  the studio's stream to the whole reply, only Try again. A reply that ends at its own output limit
  (`finish: 'length'`) is another case: each feature's one compact or split retry stays.
- **The ladder** steps one rung down on a 400 naming a schema feature (`isSchemaRejection`,
  checked after region and key errors), caches the rung per `provider|model|baseUrl` for
  the session, and steps down once, uncached, on an unreadable reply.
- **Errors are table-driven, body first** (`src/ai/errors.ts:mapHttpError`): Gemini
  reports a bad key as 400. `detail` is `redact`ed (the key and key shapes), ≤ 300
  characters; `console` sees `{kind, status}` only. OpenAI hides a bad key from browsers,
  so its `TypeError` is `networkOrKey`. A 403 is `badKey` only when it names the key or
  its project's API (Settings discards a bad key); one naming a model is `model`.
- **Nothing unsafe is sent.** No key, an `http:` base URL off this computer, credentials or
  an unfilled `{WorkspaceId}` in the URL, or a malformed or key-shaped model id fail before
  any request.
- **`testConnection`** sends one real item with the pin `price level → 物價水平`: it proves
  key, region, CORS, model and dialect in one call and caches the working rung.

`src/ai/` imports nothing else in `src/` and no React, zustand or Tauri
(`src/ai/imports.test.ts`). Error bodies in `src/ai/fixtures/` say whether each was recorded
with a dummy key or follows a documented shape.

### App Settings and secrets

"Settings" is the app (this browser or computer, every worksheet); "Setup" is the document.

- **Schema per section** (`src/settings/types.ts`, `src/settings/validators.ts`), one JSON
  value `{"v":…, …fields}` under `econgen.settings.<section>`. `src/settings/store.ts` reads
  per field (a bad value falls back alone), and a write keeps unknown keys, record entries
  it can't read and a higher `v` — an older build never erases a newer one's settings.
  Blocked storage keeps writes in memory for the tab (`persistent()` probes one write, so
  private mode shows one line in the dialog up front). A `storage` event re-reads that
  section only.
- **Sections register themselves** (`src/settings/sections.ts`): metadata eager, pane lazy.
  `src/components/settings/AppSettingsHost.tsx` is mounted once in `src/app/EditorHost.tsx`,
  imports `src/components/settings/sections/index.ts` (the one eager importer), mounts each
  `Effect`, owns ⌘, / Ctrl+, (`src/components/settings/shortcut.ts`), and shows
  `src/components/settings/AppSettingsDialog.tsx` while `useAppDialogs` holds a settings
  request. With no section registered it renders nothing and the shortcut is inert.
- **Close guard.** A section with uncommitted input (a pasted key) sets a `CloseGuard`;
  Done, Escape, ✕ and the scrim then ask "Discard / Save & test" in the footer.
  Every route is the pure `closeStep` in the dialog file.
- **Translation terms**: `src/components/settings/sections/terms.ts`; stored as
  `econgen.settings.terms` v2 (`src/settings/termPreferences.ts`; v1 had choices only),
  localStorage on web and in the desktop webview alike, never in a document. Rows are
  records validated one by one (`src/settings/termData.ts`), so a bad row is dropped alone
  and kept on write. `useGlossary` re-reads it, so a pick applies live; other callers get it
  on their next `loadGlossary()`. Reset clears choices only: wordings and terms the teacher
  added go only by their own Delete. Export / Import CSV (`src/settings/termsCsv.ts`;
  preview and merge in `src/components/settings/sections/termsSection/termsImport.ts`) and
  the backup carry them; a restore only merges.
- **The AI section**: `src/components/settings/sections/ai.ts` registers it (imported by
  `src/components/settings/sections/index.ts`); the pane is
  `src/components/settings/sections/aiSection/AiSection.tsx` over the pure
  `src/components/settings/sections/aiSection/aiSetup.ts`, its effects in the injected
  `src/components/settings/sections/aiSection/aiSetupRunner.ts`. "Your keys" lists each saved
  key (last 4 only; a desktop Keychain key shows its store until read) with Test, which tests
  the saved key through `resolveAiConfig` without committing its provider, and Forget. Test
  results live in the reducer (`savedTests`), never in settings. A deep link opens a card;
  only a card click or a saved key commits `ai.provider`. Only a rejected key (`badKey`,
  `keyBlocked`) is not saved after a test. A flow takes its provider before its first
  await: a card switched meanwhile drops the result, so a key is never saved or sent under
  another provider. Save & test and List my models stop a key visibly from another
  provider (`src/ai/keyShape.ts:keyShapeProblem`; `sk-ant-`, `sk-or-` before the generic
  `sk-`) unless the teacher presses Test anyway. A key-shaped model id
  (`src/ai/keyShape.ts:looksLikeKey`) is refused by the settings validator, so it is never
  stored or shown.
- **Status without the keychain.** `src/settings/aiSettings.ts:readAiStatus` reads settings
  and `peekSecret` only; on desktop `keychainSaved` is a presence flag, never key material.
  `resolveAiConfig` reads the key once per session and clears a stale flag.
- **A key goes only where it was saved for.** A Custom key is bound to its address's origin
  (`AiSettings.customHost`, `src/settings/aiSettings.ts:keyHeldFor`): at any other it is not read,
  sent or counted as configured. A sign-in Mentor refuses leaves `provider` on `mentor`: a saved own
  key is offered, never switched to (`src/settings/aiChoice.ts:ownKeyToOffer`).
- **Keys**: `src/platform/secrets.ts` only. Web: `econgen.secret.ai:<provider>` in
  `sessionStorage`, or `localStorage` when *Remember* is ticked (off by default), memory if
  storage throws. Desktop: the OS keychain through `secret_get` / `secret_set` /
  `secret_delete` (`src-tauri/src/secrets.rs`, keyring with `apple-native` +
  `windows-native`; Linux would fall back to keyring's mock store and is not shipped). A
  refused prompt is `denied`, a missing keychain or command `unavailable`, anything else
  `failed`; each offers session-only use — never a silent plaintext fallback. On Windows the items are written for this computer only
  (`vault_wincred.rs`; `keyring`'s own would roam with the profile), and one saved by an earlier build
  is moved at the start or when read: the old item goes only once the new one reads back the same. A
  flagged key that is not there clears the flag and raises a notice (`aiSettings.ts:resolveAiConfig`). Unsigned builds prompt for Keychain access; signed releases don't.
- **The DSEcon Mentor sign-in** (`ai:mentor`, k-0519/k-0521) is a secret like a key, with three
  differences. Web: always remembered, but written with `idleMs` (`src/settings/mentorAccount.ts:MENTOR_WEB_IDLE_MS`,
  14 days), so it is dropped once unread that long (its last use sits beside it in
  `econgen.secret.ai:mentor.idle`, no key material); "Shared computer" keeps it in `sessionStorage`
  instead. **Known risk (audit F15):** browser storage is plain text to any script on the editor's
  origin, so an XSS on the web build could copy the token and spend that account's credits (only
  the credits: the token reaches nothing else, CONTRACT §1); desktop keeps it in the keychain, with
  no idle limit. Sign out forgets it on this computer first and only then asks Mentor to revoke it
  (`/auth/logout`); a revoke Mentor doesn't confirm is shown with a link to the account page's
  "Econ Studio sign-ins" (F9). Each `/ai/generate` carries an `Idempotency-Key`
  (`src/ai/client.ts:newRequestKey`), the same on every transport retry, new for each different
  body; a repeat Mentor already saw answers `409 duplicate_request` (never charged). The editor
  waits `src/ai/http.ts:RELAY_TIMEOUT_MS` (past Mentor's own ~270 s stop) and never retries a
  timeout or Mentor's charged `deadline`, so one request is charged once (F10, CONTRACT v1.3).
- **Which Mentor** (`src/ai/mentorOrigin.ts:MENTOR`): one origin sets the relay, the pricing and
  Account pages and the only host whose links the app opens. Production unless a develop build sets
  `NEXT_PUBLIC_MENTOR_ORIGIN` (a bare https origin, or http on localhost); Next writes it in at build
  time and nothing at runtime can change it: a stored `baseUrls.mentor` is ignored
  (`src/settings/aiSettings.ts:providerChoice`), so no setting can send the token elsewhere. A release
  never uses it: the Release workflow empties it and `next.config.ts` refuses a release with it set.
  A test build says so on the account card. Recipe: `docs/RECIPES.md` § Point a develop build at another Mentor.
- **Storage namespace**: `econgen.settings.*` and `econgen.secret.*` sit outside
  `econ-worksheet:`, so documents, the index, backups and "Clear saved documents" never
  touch them (`src/test/secretsNeverLeave.test.ts`). The older per-viewer keys
  (`econgen.startView`, `econgen.lastFolder`, …) stay where they are.

### The translation engine (`src/translate/`)

Pure modules with injected dependencies; types in `src/translate/types.ts`.

- **Plan** (`src/translate/plan.ts`): slots from the walker are filtered by scope, role,
  `unprinted` and diagram labels; the missing side sets the direction (never the editor
  mode). Symbol-only text is never sent — copied as-is into the missing side in a
  one-language edition (so the other edition has no blank cells, u-0xkl), never in bilingual
  (it stacks both sides and would print the copy twice), never for diagram text (it falls
  back), never over an existing target on re-translate. One
  exception: a diagram area or free label that is exactly `DWL` or `TR`
  (`WORDED_SYMBOLS`, `wordedLabel`) is planned as a `worded` copy whose 中文 `writesFor`
  takes from the glossary (效率損失, 總收入, or the teacher's choice); it counts as a gap. Jobs
  dedupe by direction, kind class and source; chunks are single-direction, ≤ 4 000
  characters and 60 jobs, and carry same-group bilingual context.
- **Wire** (`src/translate/wire.ts`): rich text travels as a closed tag set (`<b> <i> <u>
  <sub> <sup> <sN> <blank/> <br/>`). Edge newlines, boundary spaces and blank widths stay
  in the codec and are restored on decode; anything else that looks like a tag is literal.
- **Checks** (`src/translate/validate.ts`): deterministic. A lost blank, break (prose) or
  sub/superscript, or an added number, label or marks, is a fail and is **never applied**.
  HKEAA forms that rewrite Latin letters, currency or paper furniture (甲國, 500港元, 總供需圖,
  中六, 試卷一) are one table, `src/translate/conventions.ts`, which also renders prompt rule
  12. Clock times and durations spelled in Chinese, counting words and ordinals (兩個原因,
  第二季), a rescaled amount (450億 for 45 billion) and 5% for 5 per cent keep their
  numbers; cover and band
  lines may break anywhere. A symbol to keep is 1–2 capitals (D, AD, E1), a scripted
  token or a listed diagram label (SRAS, MSC); acronyms Chinese writes out (US, WTO, GDP,
  PPF, R&D) are not symbols. "Demand is (price) inelastic" as 富(價格)彈性, or "elastic" as
  缺乏彈性, is a `polarity` warn that unticks the row and sends it to repair: the glossary
  holds only the noun phrases. Money follows the paper (u-0xkl, u-jnv1): a whole number keeps
  "$" ($3 000 000, 價格 ($); DSE2024/P1/Q1), an amount in million / billion takes 百萬元／億元
  with no "$" (30 億元; DSE2012/P1/Q34, the wording check's `style.zhMoney`; `normalizeZh` writes that
  one space, the only exception to its no-space rule between Chinese and digits). A lost "$" on a
  whole number (5元, 價格（元）) or a "$" before 百萬元／億元 ($30億元) is a `money` warn sent to
  repair the same way; HK$/US$ are the conventions' (500港元). Hong Kong punctuation, forms and CJK–Latin spacing:
  `src/translate/normalize.ts`; Simplified detection by S→T pairs that are never valid
  Traditional and never one-to-many: `src/translate/simplified.ts`.
- **Prompt** (`src/translate/promptText.ts` words, `src/translate/prompt.ts` assembly): a
  static system prompt and few-shot pair, then one JSON payload per chunk with its
  glossary pins. A test pins a sha of the rendered prompt: any change bumps
  `PROMPT_VERSION` and re-runs the eval. The few-shot answers must pass the pipeline with
  no issue.
- **Run** (`src/translate/run.ts`): decode → normalise → validate → glossary check → deny
  auto-fix, then at most **one** repair request per chunk; each item keeps the better
  pass. Truncation and safety blocks bisect; a fatal provider error stops the remaining
  chunks; Stop keeps finished ones. It never rejects. The client's rate-limit wait shows
  as `waiting` through `RunDeps.sleep` (`announcedSleep`). `writesFor` fans an accepted
  job out to every slot it stands for, each with its own stale-guard snapshots.
- **Check terms** (`src/translate/termCheck.ts`): keyless, EN→ZH over printed slots with
  both sides (never alt text); fixes replace right to left and keep the replaced span's
  format. `termSummary` is what the paper check receives.
- **Deps** (`src/translate/deps.ts`): Settings → client, preset, model; a glossary that
  fails to load means no pins or chips, not a failed run.
- **Eval** (`evals/translate.eval.ts`, `npm run eval:translate`): live providers from
  `EVAL_*_KEY` environment variables, outside `npm test`; the report stays out of the
  repo.

---

## AI answers and mark schemes (E1)

**Paused** — built and tested, hidden from teachers by `PAUSED_VERBS` (§ The AI door).

The AI door's `write.answers` verb (`src/assist/verbs/writeAnswers.ts`) fills what the
scope leaves empty: a structured leaf's model answer, its HKEAA scheme, an MCQ option's
rationale. Engine in `src/answers/`, pure with injected deps like `src/translate/`.

- **Leaves come from the registry hook `mapAnswers`** (`src/model/answerLeaves.ts`): shapes
  (`written`, `choice`), never type ids — `src/answers/answers.test.ts` greps the engine.
  A leaf is a part without sub-parts or a sub-part; a partless question has no answer field.
- **Never overwrites.** Only an empty answer, an empty scheme or an empty rationale is a
  target, and the hook writes only into empty fields. `answerIndex` is never touched.
- **A scheme is written only for a leaf that prints marks**, and only when its derived total
  (`schemeMax`) equals them; otherwise the answer goes in alone with a `look` note.
- **Languages**: the mode's side plus any side the questions in scope carry; English is
  always asked for, so the glossary check (auto-fix, then `checkEnToZh` warns as `look`
  notes) can read the Chinese against it. Pins as translation does.
- **Apply** is `applyAnswerFills` in the store: one commit, stale-guarded per leaf by the
  hook's `stamp` (the part, or the MCQ). Unreadable or empty replies are `failed`, never
  inserted; Stop keeps finished chunks. `CompletionRequest.shapeHint` carries the schema's
  own JSON hint on rungs that don't enforce it.

---

## AI questions from a source (E3)

**Paused** — built and tested, hidden from teachers by `PAUSED_VERBS` (§ The AI door).

The AI door's `create.fromSource` verb (`src/assist/verbs/fromSource.ts`): the teacher pastes a
source (≥ 80 characters) and gets HKDSE items grounded only in it, inserted directly.
The engine is `src/generate/`, pure over injected deps like `src/translate/run.ts`.

- **What it makes follows the paper** (`recipeFor`, from `documentShape`): Paper 1 → 4
  MCQs, at least one an HKEAA combination-statement item; a Question-Answer Book or an
  LQ worksheet (dotted answer space in its questions) → one structured question of 8–12
  marks with per-part answer space; a classroom worksheet → 3 MCQs + a 3–6 mark
  structured question. Languages are the sides the edition prints.
- **The source prints once, verbatim**, on the side it is written in: a shared
  `stimulus` spanning the batch, or an unlabelled `SourceBlock` under the structured
  question's lead-in.
- **One request, its own schema** (`SOURCE_QUESTIONS_SCHEMA`); `CompletionRequest.shapeHint`
  replaces the items hint on rungs that don't enforce a schema. No repair pass.
- **Checks are deterministic** (`src/generate/validate.ts`). Never inserted (`failed`):
  not exactly 4 options, a key outside A–D, duplicate options, an empty stem or side,
  marks that are not positive integers, a combination item whose options don't combine
  its statements. Inserted and highlighted (`look`): a number the source never states, a
  marks total off the range, a 中文 term off the EDB glossary (deny forms are fixed in
  place, as in translation). A mark scheme whose points don't total the part is dropped.
- **The store builds every question** with its type's `create()`;
  `insertQuestionBatch` fills and inserts the batch at the anchor (else ahead of "END OF
  PAPER") as one commit. Type-specific filling lives in `src/generate/build.ts`, never
  in a shared module.

---

## AI question studio (k-0499)

**Shipped with 1.0.0 (k-0859): shown in every build** — the engine
(`src/questionStudio/`) and its page (`src/components/studio/`) are built and tested; before
1.0.0 a release build (the `v*` tag's, `NEXT_PUBLIC_RELEASE_BUILD=1` from `release.yml`, read
once in `src/platform/buildChannel.ts`) hid it and a develop build showed it. The user shipped it
without finishing the trial (u-87hs), so `trial.ts:studioDefaultOn` is `true` everywhere; a
setting on that computer (`?studio=trial` / `?studio=off`) still overrides it. The trial kit (the
settings block that logs the trial's arms) is the part that stays out of a release:
`trial.ts:trialKitAvailable`, develop builds only. Design: `docs/design/question-studio.md`.

Writes new multiple-choice questions from a syllabus key point, in the manner of real HKDSE
questions (the teacher's picks, written close to on purpose with no near-copy limit against them
in strict mode; else 3–5 the studio picks from the Past paper bank, a style only, the 30% limit
holding), and returns **drafts**. The key point list carries HKDSE counts and folds what DSE
never asks (§ `docs/design/question-studio.md` Quality). Pure over injected deps like
`src/generate/run.ts` (client, preset, glossary, a near-copy corpus); it never reads the
store and never touches a paper.

- **What is sent is the brief and nothing else** (`brief.ts:briefPayload`): the key point,
  its points and NOT-required limits from `src/syllabus`, EDB term lines, the picked examples
  whole (decision 1c: the user accepts the licence risk for bank questions they pick), the
  Change line as `teacherNote`. Never an example's label, year, paper or number. The form's
  "Sends this to {provider}" lines come from the same brief (`sentSummary`).
- **Everything the model reads is data**: the system prompt says so; only `teacherNote` is
  the teacher's request, and it cannot change the rules or the format.
- **At most five requests per click**: write; one rewrite of hard failures (a bad shape, a
  copy); the blind solve; one rewrite of key disagreements; its solve. A rewrite stands only
  if it passes the hard checks. Never repaired by hand.
- **Checks** are local and free except the solve (`validate.ts:localChecks`): shape and
  near-copy are hard (a failed draft is never built), key, numbers, terms, syllabus and
  lint are notes to read. The blind solve is a fresh request with the stem and options only:
  no key, no explanation, no brief (`prompt.ts:buildSolveRequest`).
- **Findings are codes** (`shape.keyRange`, `copy.close`, `key.differs`…) with params; the
  interface words live in the page's catalogue (English and 中文), never in the engine.
- **Near-copy** compares 6-word / 8-character runs (numbers read as `#`) with the bank, the
  teacher's own questions, the open paper, the examples and the other drafts; runs found in
  many questions are stock phrasing and do not count.
- **Insert** is `insert.ts:studioBuilds` → the store's `insertQuestionBatch`, on the
  teacher's Add only; a failed draft is refused there too. A question is tagged with its key
  point, so the coverage check counts it. No `src/coverage/` word and no `src/syllabus/`
  change: the coverage skill's golden tests pin them.
- **The page** is the start screen's view `studio` (source | drafts | checks | tray, the Past
  paper screen's anatomy; drafts are drawn by `PastPaperSheet`). Its state is
  `session.ts:createStudioSession`: in memory only, one run at a time, kept while the app is
  open. The provider, glossary and corpus come from `live.ts:liveEnv` when Write is pressed,
  never when the screen opens (the engine and the provider layer load on the first Write).
  The tray's ways out are `deliver.ts:insertIntoOpenPaper` (one `insertQuestionBatch`, one
  ⌘Z) and `deliver.ts:keepInMyBank` (`addToOneBank`); a draft that landed leaves the sheet.
  Errors are notices (§ Notices), with the VPN note for Gemini that cannot be reached
  (`errorNote`). "✦ Write like this" (Past paper cards, the 題庫 review page) adds an
  example and opens the page; with the trial off it is not drawn.
- **The AI-made label** (decision 5) is one optional question field, `Question.aiMade`
  (`true` or absent): set by `studioBuilds`, so a question is marked in a paper and in the
  bank, kept by every copy (`copyQuestion`), ignored by `contentKey` (review state, so Checked
  is never a new version), and read by no backend: it is a print-hidden chip on the page, a
  note with the Checked button in the Edit panel, a mark in the outline, and a warning in the
  export Paper check. A question field is nested, so it needs no `KNOWN_KEYS` entry and no
  schema bump (the set is the worksheet's top level only).
- **The trial kit** (decision 7a) is the studio's second tab. The record
  (`trialLog.ts`, `localStorage`, this computer only) holds each run's drafts and checks and
  the teacher's two marks; the 30 invented briefs (`trialBriefs.ts`) run one Write each on the
  teacher's key (`trialRun.ts`, resumable, off the sheet); `trialScore.ts:tally` judges the
  bar the proposal set (key defensible 90%, usable 60%, no near-copy shown). Taking the trial
  out for good removes the kit with the gate.

---

## AI question quality check (E4)

**Paused** — built and tested, hidden from teachers by `PAUSED_VERBS` (§ The AI door).

The AI door's `check.quality` verb (`src/assist/verbs/quality.ts`) over the engine in `src/quality/`
(pure, injected client; deps from `src/translate/deps.ts:createRunDeps`, no glossary).

- **Findings only.** It writes nothing to the document; each finding is a review item
  (`tone: 'finding'`) pointing at the page text it concerns, or at the whole question.
- **Read from the model, through the registry.** A type's `qualityView?` lists its anchors
  (stem, lead-in, statements, options with the key, parts with printed marks and scheme) in
  print order; `src/quality/` never names a type (`src/test/noTypeBranching.test.ts`).
- **Deterministic first, never a call**: a scheme totalling other than the printed marks
  (`anchorSchemeMismatch`), an option naming a statement that isn't there. Blank questions are
  not sent. The prompt tells the model to skip what the paper check already covers.
- **Whole questions per request** (≤ 6 questions, ≤ 6 000 characters), with request-local
  keys (`q2.A`, `q1.(b)(ii)`), never app ids. A cut-off, blocked or twice-unreadable reply
  splits the chunk; a finding whose key anchors to nothing sent is dropped, as are
  duplicates and a question's fifth. Stop keeps finished findings; a fatal error keeps them too.
- **Items-shaped schema** (`{items:[{key, issue, severity, text, suggestion}]}`), so a
  provider on an unenforced rung, told the plain `{key, text}` shape, still parses.
  Words in `src/quality/promptText.ts`; bump `PROMPT_VERSION` with any change.

---

## The per-keystroke render path

Typing commits per input, so the pipeline — `renderWorksheet`, the sheets *and* the
pagination probe — used to run twice per keystroke over the whole document. The pure
walk is not the cost (≈0.5ms at 70 questions); reconciling two full React trees is.
Seven rules bound it:

- **`renderWorksheet` caches per question, keyed on the question object** (`WeakMap`).
  Commits replace only the touched object (`mapQuestion`, and `mapAllBlocks` for a block
  found by id: a question it does not reach comes back as itself), so identity *is*
  "unchanged". A hit also requires mode, derived number, list stream and leading-gap
  count to match (`renderCache.test.ts`). Identity only, never content: a cold cache is
  byte-identical. Contract: questions are immutable. Layout elements are cached the same
  way (`layoutRenderCache`), with the section total and question count they print in the key.
- **`ItemBody` is the memo boundary** (`Preview.tsx`): skipped when its nodes array,
  selection, language and `ctxStamp` are unchanged. The comparator ignores ctx/handler
  identity, safe under two contracts: everything ctx closures **read at render time**
  is flattened into `ctxStamp` (a missing value is a silent staleness bug), and host
  handlers close over stable things (`useCallback` over store actions, fresh state via
  `getState()`).
- **`FlowItem` is the same boundary one level out** (k-1131): the frame that drags, drops and
  inserts around each item is skipped with its body, on the sheet and in the probe. Drawn on
  every key, those frames were 4,000 components on a 170-question paper. What a frame reads at
  render time is a value in `FlowItemFrame`; what it *does* goes through `act`
  (`useLatestCallback`), so a frame not drawn since still acts on the page as it is now. The
  same holds for a sheet's `SheetBand`, whose `layoutKey` names everything that moves a row's
  text from outside its markup, and for the page rail and its cards. Objects given to these are
  kept while their content is (`setup`, `header`, `footer`, `sheetNumbers`): a new one each
  render undoes the memo, and a new *context* value makes React search the whole paper. Proof:
  `scripts/typing-redraw-verify.mjs`.
- **The probe reads the inside of a block only when it can have moved**
  (`preview/blockMeasure.ts:blockReader`): heights are read for every block each time; line
  bottoms, heading rows and gap margins are kept until the block's DOM changes (an observer,
  so what counts is what is drawn), its size does, a font arrives, or anything it sits in is
  restyled. Page breaks come from these numbers, so a new way to move a line without one of
  those must be added there.
- **A header or footer row is laid out only when it changed** (`preview/bandRow.tsx`): every
  render renders every row of every sheet, and `layoutBandRow` writes then measures, one page
  layout per row. `bandRowState` is everything the layout reads: the markup, and where the
  zones, fields and sheet edges are drawn, because a font set on the sheet or print
  preview's page-number swap moves text without touching the row. It also keeps typing's
  DOM changes to the edited sheet, which the page rail relies on. Proof (both, through undo,
  page counts, settings, zoom): `scripts/page-chrome-verify.mjs` (k-1018).
- **Per-frame chrome is imperative, not state**: the marquee rectangle is an
  always-mounted hidden div positioned directly; catch-sets bail to the previous `Set`
  when membership is unchanged; the toolbar dock rect lives in `ToolbarDock`, its own
  component.
- **Pagination re-measures on content and geometry, not selection or drag** —
  selection chrome reserves no space; the probe's `ResizeObserver` catches anything
  that genuinely changes size.
- **A 題庫 drag re-paginates per slot, not per frame** (`bank/bankDrag.tsx`): the pointer
  lives in the drag session and is read once per animation frame; the page's input is a
  derived document (`provisionalWorksheet`, every other question object kept) that
  changes only when the slot does. The drawn copy is `Preview`'s `provisionalId`: inert,
  `data-print-hide`, and while it is set nothing measured is written back (split, trim,
  fill). Those writes also skip a render whose measurement is stale (`isFresh`), so the
  page coming back from a cancelled drag cannot dirty the document. ~50ms per slot
  change on a 20-question paper.
- **A 題庫 drag holds the tab list still** (`holdScrollers`): WebKit autoscrolls the
  container a press began in toward the pointer for as long as the button is held, so the
  row's scrolling ancestors (never the page's scroller) are put back on every scroll event
  and drag frame, until the button is up. Esc ends the drag with it still down.
- **Undo stands down while a 題庫 drag is in hand** (`isBankDragActive`, read by the
  editor's ⌘Z): the page shows a document the store does not hold. The drag layer
  swallows ⌘Z / ⌘⇧Z / Ctrl+Y rather than cancelling; only Esc cancels.

---

## State, persistence and text

### Store (`src/store/worksheetStore.ts`)

Zustand, 100-entry undo. Every mutation goes through `commit(recipe)`: apply, push
`past`, clear `future`. Loading resets history. **Drag gestures commit once**:
in-flight values stay local; the store is called on pointer-up.

### Persistence (`src/storage/index.ts`, `src/model/migrations.ts`)

- `WorksheetStore` interface; localStorage implementation today.
- **Autosave** debounced 1.2s. File download/upload as `.worksheet.json`, images
  base64.
- **Leaving the page saves** (k-0831, `src/components/editor/saveOnLeave.ts`): a closed tab
  never ran the 1.2 s timer, so a close lost everything since the last pause in editing.
  `visibilitychange` → hidden and `pagehide` write an unsaved paper at once, the autosave
  write. On the web that write must land **before the event returns** (a closing page runs
  no later task): `LocalStorageWorksheetStore.save` does the document's `setItem` before
  its first `await`, and neither wrapper (`withChangeFeed`, `forgetOnWrite`) awaits before
  calling it. Keep it that way, or this save moves to a microtask that may not run.
  **The web's `beforeunload` writes first, then shows the browser's leave prompt whenever the
  paper is unsaved** (user u-bq08, "like Word"; it replaced a prompt only on a failed write).
  Browsers allow only their own generic words and Leave / Cancel: no paper name, no Save
  button. Its listener is attached only while unsaved (a `beforeunload` listener can keep a page
  out of the back/forward cache). Desktop: no browser prompt; its own dialog, below.
  What no page code can reach: a browser ended without page events (crash, kill; in tests
  also Playwright's `context.close()` and SIGTERM), and the browser's own delay in writing
  `localStorage` to disk (WebKit ≈ 1 s, Chrome up to ~60 s): audit `Outbox/k-0831`.
- **Desktop: save before closing** (k-0831, u-bq08; `src-tauri/src/close_guard.rs`,
  `src/desktop/closeGuard.ts`, `components/editor/SaveBeforeClose.tsx`). Closing the window or ⌘Q
  with unsaved edits holds the close and asks **Save changes to "…" before closing?** Save /
  Don't Save / Cancel. Save waits for the write (`flushBeforeLeaving`, capped at 10 s; failed or
  slow = stays open and says so), Don't Save marks the paper clean first (so the hide-save doesn't
  write it) and closes, Cancel stays. Rules the code relies on:
  - **Rust decides alone when nothing is unsaved.** The page reports `dirty` on each change
    (`close_guard_set`), so a stuck or unloaded page never blocks a clean close.
  - **A held close must be acknowledged within 3 s** (`close_guard_ack`) or the app closes anyway:
    a hung page can't trap the teacher. After the ack, Rust waits for the answer.
  - **⌘Q needs our own menu item on macOS.** Tauri 2.11's default menu Quit is muda's predefined
    item, which sends `terminate:` straight to NSApplication; tao implements no
    `applicationShouldTerminate:`, so neither `CloseRequested` nor a preventable `ExitRequested`
    fires. `close_guard::app_menu` builds `Menu::default` with that one item swapped for "Quit Econ
    Studio" (CmdOrCtrl+Q). Quit from the Dock's menu, logging out and shutting down still end the app
    without asking (no hook); the hide-save has usually written by then.
  - The window's own close (red button, ⌘W via Close Window, Alt+F4 / ✕ on Windows) is
    `WindowEvent::CloseRequested`, held with `prevent_close`; the answer ends the app with
    `app.exit(0)` (one window).
- **A desktop paper's file is written whole or not at all** (`FileWorksheetStore`'s
  `writeDocument`): `<id>.worksheet.json.tmp` then a rename over it, as the library files and
  the sync base. In place, a quit between the truncate and the last byte left a file that no
  longer opens. The temp name doesn't end in `.worksheet.json`, so no build's rebuild scan
  reads it; `clear()` removes one a crash left. A refused rename writes in place, as before.
- **The index is what the file list reads**, never the documents. `WorksheetSummary`
  carries optional `questionCount`/`hasCover`/`totalMarks` (all derived at save, a cache
  of the document); entries are validated **per row** — one malformed summary must not
  empty the list, and one malformed field shows nothing rather than a wrong figure.
- **A row without `indexRev` ≥ 2 does not prove "paper"**: v0.5.0 writes no `kind`, even
  for a bank. `list()` reads such a row's kind from its document once and writes it back
  (`kindRepairs` in `summaries.ts`); a document that will not load keeps its row as is.
- **A row without `indexRev` ≥ 3 does not prove "in no set"** (paper sets, k-0299): rows
  record `set` and `paper` (Paper 1 / Paper 2, from `setRoleOf`) from revision 3, and every
  older build — including 0.8.7 re-saving a member — writes revision 2 without them. The same
  repair reads such a row's document once (`rowFacts`). The set itself lives **in each
  member** (`Worksheet.paperSet`), never in the index, a folder or a set file: the index
  copy is a cache, and a set is "the papers carrying this id", so nothing can dangle.
- **A set's shared details are copied, never referenced** (step B, `model/setDetails.ts`):
  the school and examination line are each paper's own cover text, tagged
  `CoverLine.sharedAs`; date sat and classes its own `satOn`/`classes`. Set details writes
  them to every member (one save each; the open paper through the editor, one undo step).
  No token is resolved at render, so an older build prints what was last written. An
  untagged (older) cover's lines are found only when they say what they are (the head line
  the foot repeats, an exam-worded line); otherwise nothing is written there.
- **A rename writes `worksheet.name`** (loads and re-saves), never `title` — see § *What
  a document is called is not what it prints*. It stays a field on the document because
  the index is derived from it, so patching the entry alone is undone by the next
  autosave.
- **A worksheet copy re-ids the document and nothing inside it** (the opposite of
  duplicating a question, where `freshIds` in `model/lineage.ts` renews every id but a
  diagram's own geometry — edits are addressed by id, so one shared id edits both).
- **Ids held twice are repaired on open.** `parseWorksheet` runs `dedupeIds` after
  `migrate`: the first owner in flow order keeps its ids, later holders are renewed. Not a
  migration; a document with nothing duplicated comes back as the same object.
- **Migration chain** `migrate()`: ordered pure functions, currently empty because v1
  is current — the machinery runs on every load (validation, `__unknown` stashing,
  `normalize` defaulting). Adding a migration = append to `MIGRATIONS` + bump the
  constant.
- **Forward compatibility**: unknown top-level fields preserved in `__unknown`; a document
  from a newer build keeps its `schemaVersion` and opens read-only (§ Schema evolution).
- **Trash is a separate list, not a flag** (`storage/trash.ts`): an older build reading
  the index would show a flagged row as live. Web: the document stays at
  `econ-worksheet:<id>`, its row moves from the index to `econ-worksheet-trash` (not under
  the document prefix). Desktop: the file moves to `worksheets/trash/` with its own
  `index.json`, which every build's rebuild-by-scan and `clear()` skip. To an older build
  a trashed document is simply deleted. Purged 30 days on, lazily in `listTrash()`.
  **Live wins**: on the web a trash row whose id is live again is dropped and its shared
  key never purged; `save()` of a trashed id makes it live. `remove()` still means
  delete for good; `clear()` takes the Trash too.
- **Folders are a separate list, not a row field** (`storage/folders.ts`): key
  `econ-worksheet-folders` (outside `econ-worksheet:`), `worksheets/folders.json` on
  desktop — neither a `*.worksheet.json` nor `index.json`, so no build's rebuild or
  `clear()` mistakes it. It holds folder rows and a document→folder map; a `folderId` on
  an index row would be dropped the next time an older build rewrites the index. Read
  per row; unparseable is no folders; an assignment to a missing folder is root — so no
  state of it can hide a document. Trash keeps a document's assignment (Restore brings it
  back to its folder; a desktop restore-as-copy copies it); purge, Empty Trash, expiry and
  `remove()` forget it; `clear()` takes the file. Writes go read-modify-write through
  `updateFolders`, from what is stored, never from a screen's copy.
- **The 題型 registry is a separate list too** (`storage/patterns.ts`): key
  `econ-worksheet-patterns`, `worksheets/patterns.json` on desktop, for the reasons above.
  It holds only the 題型 a teacher defined (sub-topic, type id, name); a question carries
  its own 題型 as a tag (`model/patterns.ts`), so the registry adds names no question uses
  yet and is never needed to read one. Validated per row; `clear()` takes it; it rides in
  the backup manifest (`patterns`) and a restore only adds. **It never deletes a newer
  build's data**: a row it cannot use is written back verbatim (`__rows`), a sub-topic is
  judged by the code grammar rather than this build's list, and a registry whose `format`
  is newer than `PATTERNS_FORMAT` is read-only here (`NewerPatternsError`). An unreadable
  registry is set aside before the first write replaces it (web:
  `econ-worksheet-patterns-corrupt-<time>`; desktop: `worksheets/patterns.corrupt-<time>.json`),
  or not replaced at all; `clear()` leaves those copies. Desktop writes go through
  `patterns.json.tmp` and a rename.
- **Sync** (`src/sync/`, `docs/design/sync-engine.md`; not wired in yet) mirrors the store to a
  `SyncSource` (folder, cloud API, server): the store stays primary, a pure planner compares
  local, remote and the last-synced base per document (hashes and revisions, never clocks), and
  changed-on-both keeps both. It writes through `adopt()`, which may replace a newer build's
  document but never with an older schema (`adoptRefused`), announced with `origin: 'sync'` so a
  download is not uploaded back; `loadTrashed()` reads Trash. Sync state lives outside documents.
- **Backup** (`storage/backup.ts`) is one zip of `.worksheet.json` entries plus
  `manifest.json`; Trash is left out. Restore parses every entry through `migrate`, skips
  and names bad ones, and **never overwrites**: an identical live id is skipped, any
  other collision (live or trashed) becomes a copy named "… (restored)". Each save is
  caught alone so a full `localStorage` reports what did not fit. JSZip is loaded on
  click — the start screen must not pay for it. **Folders ride in `manifest.json`**
  (`folders`: every folder, the assignments of the documents in the zip), never as an
  entry: v0.3.0's reader parses every other `.json` entry as a worksheet. Restore merges
  without overwriting — a same-id or same-named folder is reused, and a restored document
  (or its copy) is filed only if it has no folder here yet.
- **The question bank index is derived, and persisted beside the documents**
  (`src/library/bankIndex.ts`). The store singleton is wrapped in a change feed
  (`storage/changes.ts`) that announces each mutation after it succeeds — the only choke
  point every save passes. Rows persist in IndexedDB `econ-worksheet-library` (web) or
  `worksheets/library/docs/<id>.json` (desktop, one file per document so an autosave
  rewrites only its own; a subdirectory no rebuild or `clear()` reads; the single
  `library/index.json` unreleased builds wrote is migrated once, then removed; a launch
  reads `library/pack.json`, a cache of every file, plus the files `library/journal.json`
  names as changed since, not one file per document), with a
  stamp per document (`updatedAt`). On first use stored rows paint, then a
  reconcile re-indexes only documents whose stamp differs and drops those `list()` no
  longer names; events keep it current (saved/restored → re-index, trashed/removed →
  drop, cleared → wipe). A format mismatch (`STORED_INDEX_FORMAT`: the rows version `INDEX_FORMAT` plus a hash of
  the topic labels, which rows bake into `searchText`; a golden `rowsOf` test says when to
  bump) or an unreadable store is dropped and
  rebuilt; a stored entry that fails validation costs only its own document — never an
  error at the UI. **Indexing is total**: a tag or `rootId` that is not a string is read
  as absent, and a document that still throws is skipped and logged (no rows, no stamp,
  retried next reconcile), so one odd file never stops the scan. No image and no teacher's work is in it.
  Search also matches the paper's title (`searchRows`), read from `docTitle` at query time
  rather than baked into `searchText`, so a renamed paper is found by its new name with no
  format bump.
  **Identity contract**: a copy is `(docId, questionId)`, a question is `lineage.rootId`
  (`rootIdOf`), a version is `contentKey`. Question ids are unique per document only
  (whole-document Duplicate and restore-as-copy keep them), so anything stored about a
  question (results, canonical picks, reserves) keys on these, never a bare `questionId`.
  The stamp is freshness only: a row's use date (`usedOn` = `satOn ?? createdAt`) orders
  copies and dates uses, so editing an old paper never makes it look recently used.
- **One tag set per question: the newest tag change wins** (`src/library/sharedTags.ts:sharedTags`).
  Every tag write stamps `Question.tagsAt`; the set of all copies of a root is the tags of
  the copy stamped last (unstamped copies rank oldest, ties give their union, no stamp at
  all gives the union, as before stamping). Rows are resolved once where the index
  publishes; stored rows keep each copy's own. A write applies the edit to that set and
  every reachable copy adopts it under one stamp, so a removal outranks a copy it could not
  reach (hidden, trashed, newer build). Adoption is lazy: the editor resolves at display
  time (`src/components/editor/sharedTopics.ts:useShownTags`) and never changes a
  document's tags for being opened (`src/app/EditorHost.tsx:EditorHost` still saves every
  opened document once, as loaded, so a new one reaches the list). Stamps are device
  clocks; skew can let an earlier change win.
- **Topics per part: one tag state per question** (`src/model/tagSlots.ts`,
  `src/library/sharedTags.ts:sharedState`). On a structured question with parts, topics
  live on `QuestionPart.tags` / `QuestionSubPart.tags` (a sub-part's list replaces its
  part's), free tags on the question; `BankRow.tags` is derived (every leaf's topics, then
  free tags), so every reader is unchanged. One `tagsAt` covers every list: the newest
  copy's whole state wins, mapped part by part by the part `rootId` `copyQuestion` stamps,
  else by position between copies of the same shape. Whole-question topics written by
  develop builds read as every untagged part's; the first tag write moves them down in the
  same save, never an open. The part fields are optional and nested: no `KNOWN_KEYS`
  entry, no schema bump; v0.5.0 spreads parts, so it keeps them. **`contentKey` ignores
  part `tags` and `rootId`** (`IGNORED_PART`, pinned by
  `src/library/contentKeyFields.test.ts`), or every copy made since would be a false
  version and the ✦ AI writes would stop finding identical copies.
- **`KNOWN_KEYS` must list every top-level field** — an unlisted key is stripped into
  `__unknown`: it saves fine and vanishes on reload. A test fails when a populated
  worksheet carries a key the set lacks.

### The published-document promise

**The app is public and schema v1 has shipped.** A document saved by any released build
must keep opening, keep its content, and keep rendering. This outranks tidiness.

| Change | What it costs |
|---|---|
| **Add an optional field** | Free — but add it to `KNOWN_KEYS` |
| **Change a field's meaning or shape** | A `MIGRATIONS` step + version bump, proved against the frozen corpus |
| **Remove a field** | Only by migrating its data elsewhere first |

**The promise covers saved documents, not exported bytes.** Byte-identical export of
untouched documents stays a strong convention (many tests pin it) but is not a
guarantee — changing how an old document *prints* is allowed; breaking *open* is not.

- **A migration step is pure and total** — it may not assume optional structure is
  present.
- **The frozen corpus is the only witness.** `src/test/corpus/v1-published.json` was
  written once by the v1 build and is **never regenerated** — every other schema test
  round-trips a document this build constructed, which cannot catch a migration that
  drops a field. `scripts/emit-v1-corpus.test.ts` runs only when cutting a **new**
  version (named explicitly, with `EMIT_V1_CORPUS=1`, or it refuses); a new version
  gets a new corpus file beside the old.
- **`backwardCompat.test.ts` asserts six things** about the corpus: loads with nothing
  in `__unknown`, keeps every top-level structure, keeps all four block kinds, keeps an
  unmarked sub-part unmarked, loses no authored text, survives load → save → load.
  Verified to bite against a simulated field-dropping migration.

**The index fails independently of the documents.** Storage is two halves — the
document under `econ-worksheet:<id>` and its summary in `econ-worksheet-index` — and
the start screen is the only route in, so a broken index entry leaves a document
intact but unreachable.

- **One damaged entry may not cost the whole list**: entries are judged one at a time
  (an `id` to open and a `title` to print shows the row; undated rows sort last;
  unknown fields pass through). Only an unparseable index as a whole yields `[]`.
- `legacyIndex.test.ts` writes the storage keys as **literals**, deliberately not
  imports — they are the published contract with every browser holding data under
  them.

#### Schema evolution

- **Rendering changes never migrate**: numbering, marks and layout are derived, formatting
  is deltas. The promise is that a file *opens*, not that it prints identically.
- **Additive first**: an optional field with a default needs no bump (top-level ones go in
  `KNOWN_KEYS`; nested fields pass through).
- **A field that never shipped** in a release (only develop builds wrote it) is read
  tolerantly inside `migrate` (e.g. `foldLegacyClassTag`), not migrated: no released document
  holds it.
- **Bump only when used** (`src/model/migrations.ts:writtenSchemaVersion`): a save stores the
  oldest version that reads the content correctly, re-derived on every save; in memory a
  document is at `CURRENT_SCHEMA_VERSION`. A field an older build would silently mis-print
  raises the mark only in documents that use it, so they open read-only there and nothing
  else does. v2 = v1 + any of: the diagram answer layer (`answer: true`, any diagram
  anywhere); `answerKeyLayout`; a section whose `answerCount` leaves a question out (so a new Paper 2, whose Section C
  starts at "answer one", stays at 1 until a second elective, k-1214); a part-less question's own
  non-blank `answer` or `scheme` (the essay); an `importQuota` derived curve (v0.5 throws
  editing around an unknown derive kind). The 1→2 step is identity. Graphs follow the
  same rule. v3 = v2 + a stakeholder diagram or a data chart anywhere (`Diagram.stakeholder`, k-0469;
  `Diagram.chart`, k-0474; 0.9.1 and older would print empty axes; `hasV3Diagram`); the 2→3
  step is identity, and its frozen corpora are `v3-stakeholder.json` and `v3-chart.json`
  (`scripts/emit-v3-stakeholder-corpus.test.ts`, `scripts/emit-v3-chart-corpus.test.ts`). v4 = v3 +
  a stem figure grid anywhere (`FigureGridBlock`, k-0545; `hasFigureGrid`); the 3→4 step is
  identity, its frozen corpus `v4-figure-grid.json` (`scripts/emit-v4-figure-grid-corpus.test.ts`).
  Also v4 (k-0588, while no release had written 4): a flow chart with a dashed arrow, a loop,
  the grid layout or a key with words (`hasV4Flow`; 0.10.1 and older draw them solid,
  straight, in columns and without the key). Proven both ways against the releases' own
  code by `scripts/flow-release-corpus.test.ts`, run inside checkouts of v0.8.7, v0.9.1,
  v0.10.0 and v0.10.1: each wrote `flow-<tag>.json` + the SVG it drew (this build opens,
  re-saves byte for byte and draws them the same) and recorded opening this build's
  `v4-flow-figures.json` (read-only, all 114 words kept, every word drawn but the key's):
  `src/model/flowCompat.test.ts`.
  Also v4 (u-0c5q, still before any release wrote 4): a model answer holding more than its
  text and one diagram (`answerBlocks`; `hasAnswerBlocks`): every build before it reads
  `answer` and `answerDiagram` only, so it opens such a paper read-only with the answers'
  text still showing (proven in a real 0.10.1 by `scripts/answer-blocks-verify.mjs --old`);
  its frozen corpus is `v4-answer-blocks.json` (`scripts/emit-v4-answer-blocks-corpus.test.ts`).
  An answer of text and one diagram keeps the old shape (`withAnswerBlocks`, and
  `serializeWorksheet` for one built around it), so it never raises the mark;
  `src/test/legacyAnswer/` holds what the build before answer blocks printed for an
  old-shape paper, and this build must print it byte for byte.
  **A new block kind needs a picture for older builds**: 0.10.x and older draw any block kind
  they do not know as an image (reading `src`, `altText`, `widthPx`, `heightPx`), and a block
  without those stopped the page from loading. So a stored grid carries a small "made in a
  newer version, update" picture (`src/model/figureGridFallback.ts`, added by
  `serializeWorksheet`); proven in a real 0.10.0 by `scripts/figure-grid-verify.mjs --old`.
  A section's `targetMarks` alone, a paragraph's `tabStops` (an older build prints the words on the default grid), and bank and organising metadata (topics,
  題型, `tagsAt`, lineage, part roots, `kind`, `classes`, `satOn`, `bankHidden`), stay at
  1: v0.5.0 keeps them and prints the same. v0.4–0.5 open a v2 file read-only (export stays possible there);
  v0.2–0.3 have no guard and open it editable, keeping the fields and the mark.
- **A shape change** appends one `MIGRATIONS` step, bumps `CURRENT_SCHEMA_VERSION`, and adds
  a new frozen `src/test/corpus/v<N>-published.json` written by that version's last build;
  old corpus files never change. v2's (`v2-published.json`, `graph-v2.json`) were written
  once by `scripts/emit-v2-corpus.test.ts`; its later triggers by
  `scripts/emit-v2-optional-sections-corpus.test.ts` (`v2-optional-sections.json`).
- **Collapse at a major version** only if the single `v1→vN` step reproduces the old chain's
  output over every frozen corpus (pinned in a test first). Opening v1 is never dropped.
- **Past ~30 KB minified**, legacy steps move to a lazy chunk loaded only for an older
  `schemaVersion`. Not before.
- **A newer file opens read-only** (`isNewerThanBuild`): store `readOnly` makes `commit`,
  undo and `save` inert; both stores refuse to overwrite it (`NewerDocumentError`);
  "Duplicate as editable copy" (`editableCopy`) writes a downgraded copy under a new id.

### Bilingual text (`src/model/text.ts`)

- Every user-visible string is `BiText { en, zh }` of `InlineRun[]`.
- Storage markers: `**bold**`, `*italic*`, `__underline__`, `^{sup}`, `_{sub}`.
- Bilingual mode: both languages share **one paragraph**, separated by soft `w:br` /
  `<br>` — one list number per bilingual unit.
- **Newline is run text**: Shift+Enter is a plain `\n` inside run text. `runLines()`
  splits at the one point it must become markup — a raw newline renders as a **space**
  in `<w:t>` and HTML alike.
- Per-script fonts: every run carries `w:rFonts` with `w:ascii`/`w:hAnsi` +
  `w:eastAsia`.
  CSS backends spell the pair through `cssFontFamilies` (`src/model/fonts.ts`), which may
  append browser stand-ins after the East-Asian face; they never reach the `.docx`.

### The anonymised copy (`src/feedback/anonymise.ts`)

Send feedback can attach a copy of the open document with its content replaced (k-0180),
so a layout bug can be reproduced without the teacher's wording ever leaving the device.

- **Deny by default.** Every string is scrambled unless its key is in `KEPT_KEYS` (ids and
  references, enums, colours, font names). A new field is never leaked, only scrambled; the
  type census in `anonymise.test.ts` reads `types.ts` and fails until it is classified, and
  an enum left out of `KEPT_KEYS` fails it too (it would scramble into a value no build reads).
- **Same layout.** A character becomes a random one of its kind and width class (letters by
  Times width, digits, a common Chinese character); spaces, punctuation and typed markers
  stay. A text whose two sides read the same stays so (bilingual prints it once). Pictures
  become noise PNGs of the same pixel size and about the same bytes. The copy's render IR
  and `.docx` equal the original's with text replaced by its length.
- **Random per copy, never in place.** The CSPRNG, and a word or number that comes out as
  it went in is drawn again.
- **The preview is the file.** The copy is serialised once (`makeAnonymisedCopy`); the
  preview renders that text parsed back, and Save writes that text. The preview is the
  measure-only `Preview` under `.paper-view [data-sheet-stack]`, which shares the print
  preview's CSS rules, mounted after the dialog's entrance: the paginator measures in
  screen pixels, and a panel still scaling in would pack the sheets loose for good.

---

## Deployment

```
Web:      Next.js build → fully prerendered static `out/` (never deployed to Vercel, AGENTS.md). No API routes, DB, or server runtime.
Desktop:  the same `out/` wrapped by Tauri 2 → signed .dmg (macOS arm64 + x64) and .exe (Windows x64).
Browser:  .docx via JSZip client-side · localStorage autosave · file up/download · PDF via window.print() · optional AI translation: `fetch` from `src/ai/http.ts` straight to the teacher's chosen provider
```

Nothing in `src/` reads `process.env` or the filesystem at runtime. Two build-time
constants are inlined by Next when it builds, so a build carries them and nothing reads them
later: `NODE_ENV` (`whatsNew/notes.ts:SHOW_UNRELEASED`) and `NEXT_PUBLIC_RELEASE_BUILD`
(`platform/buildChannel.ts:RELEASE_BUILD`, `1` only in the Release workflow, so a feature
built but not shipped can hide itself in a release and nowhere else: Encrypted cloud, the
studio review, the troubleshooting export and the trial kit do; the AI doors stopped doing so
at 1.0.0, k-0859). New on-page chrome needs `data-print-hide`, or it appears in the PDF.

CI (`.github/workflows/ci.yml`) runs typecheck, tests and build on every PR and push to
`main`. A `v*` tag runs `release.yml`, which builds the three desktop targets into one
draft GitHub Release; `desktop-preview.yml` builds unsigned installers on demand (or on a
PR labelled `desktop-preview`) so a version can be tried before it is tagged. The release
steps and the secrets are in [`RELEASING.md`](./RELEASING.md).

---

## Export origin metadata

Every exported file says, in its own metadata only, that it came from this app (k-0558,
user u-kioy: "the hidden data in the file not a watermark or text that is visible"):
app name, version, export time (UTC, to the second) and the worksheet's `originId`.

- **The id** (`Worksheet.originId`, `model/origin.ts`) is a random UUID v4, optional, in
  `KNOWN_KEYS`. It is minted at the document's first editor save (`forSave`, which every
  editor save goes through: autosave, Save now, the flush on leaving, before a restart) or
  first export (`ensureOrigin`, which also marks the document dirty so autosave stores it),
  and written outside history: every undo snapshot gets it too, so ⌘Z never takes it away.
  **Opening never mints**: a load is not an edit, and the opened value stays the stored
  one. A duplicate (`duplicateWorksheet`, `duplicateSetPapers`) drops it and gets its own;
  a restore keeps it. A paper not open (a set's other paper, a key's "Also include") is
  given one and saved by `components/editor/exportOrigin.ts:withOrigins`, `updatedAt`
  untouched. A newer build's file is never written: its exports carry an id for the session.
  Feedback's anonymised copy drops it (it would tie a report to the teacher's files).
- **Anonymous by construction.** Only those four values; nothing from Settings, the
  account, a licence, the machine or a path. Nothing on the page and nothing in the page's
  text layer (copy, search and screen readers read that).
- **`.docx` / `.xlsx`**: `docProps/app.xml` `Application` + `AppVersion` (`XX.YYYY`, so
  0.10.0 is `00.1000`), and `docProps/custom.xml` with `DSEconApp`, `DSEconVersion`,
  `DSEconExported`, `DSEconDocId` (content type override and root relationship beside it).
  `buildParts` and both key builders always stamp; a combined key carries its first paper's id.
- **PDF (desktop)**: `print_to_pdf` writes the engine's PDF, then `savePdf` reads it back and
  **appends** an incremental update (`export/origin/pdf.ts:pdfOriginUpdate`): a new Info
  dictionary (Title, Creator, Producer, dates, the `DSEcon…` keys), an XMP stream
  (`pdf:Producer`, `xmp:CreatorTool`, `xmpMM:DocumentID uuid:…`, the `dsecon:` fields) and the
  catalog pointing at it, then a cross-reference section in the file's own form (table or
  stream). The engine's bytes are never rewritten, so a failed write cannot cost the PDF; a
  file that cannot be stamped (encrypted, unreadable trailer) is left as written. Covers the
  paper, the key, Whole set and the coverage report (`printJob.tsx:jobStamp`).
- **Not covered**: a PDF from a print dialog (the web's `window.print()`, the desktop's
  fallback when `print_to_pdf` fails) — the browser or OS writes that file. CSV has nowhere
  but its cells. The worksheet `.json` carries `originId` as part of the document.
- **Reading it back**: `scripts/origin.mjs` (pdf.js for PDFs, JSZip for packages).

---

## Desktop shell (Tauri)

One codebase, two targets: the desktop app is the *same* static export (`out/`) loaded by
a Tauri 2 webview. There is no desktop-only build of the UI and no second renderer.

**Tauri is never imported at the top level.** A static `@tauri-apps/*` import would put
Tauri in the web bundle's static graph — it still builds, so three guards catch it. Every
call goes through a dynamic `import()` inside a function, behind an `isDesktop()` check —
`src/platform/` for file access, `src/desktop/updater.ts` for updates,
`src/storage/fileStore.ts` for the file store.

- `src/test/tauriImports.test.ts` (`npm test`, CI) and ESLint forbid a static
  `import`/`export … from '@tauri-apps/…'` anywhere in `src/` (`import type` is erased),
  and `import()` of it outside those three places.
- `scripts/check-web-bundle.mjs` (`postbuild`) fails `npm run build` when a chunk carrying
  a Tauri IPC string (`plugin:fs|…`) is loaded by a page up front or together with app
  chunks; a sanctioned `import()` leaves each such chunk loaded alone, on demand.

**Documents are files on desktop.** `worksheetStore` is chosen once at load:
`FileWorksheetStore` (`storage/fileStore.ts`) under `$APPDATA/worksheets/` — one
`<id>.worksheet.json` per document plus `index.json` — when `isDesktop()`, else the
`localStorage` store. Both share the per-row index validation (`storage/summaries.ts`);
the file store can also rebuild a lost index by scanning the directory. Saving `.docx`,
`.json` and PDF uses the native save dialog on desktop; the web prints PDF, and saves the
rest as below.

**Saving asks where first** (`platform/index.ts:chooseSaveTarget`, `:chooseFolderTarget`).
The target is chosen inside the click, *then* the file is built and written: a browser
picker needs the click's activation, which a `.docx` build can outlast, so names come from
light modules (`export/docx/fileNames.ts`, `storage/backupName.ts`). Desktop: a save sheet.
Chrome/Edge: `showSaveFilePicker` (`platform/webPicker.ts`); any failure but a cancel falls
back to the anchor download, which Firefox/Safari always use (the dialog says so).
`undefined` means cancelled everywhere; nothing is written and the dialog stays. Several
files in one export ask once for a folder (desktop folder sheet, `showDirectoryPicker`)
and take ` (2)` rather than replace a file there; without a folder picker the web keeps
one download per click (`exportSession.ts:deliverFiles`).

**Where files go.** Save and open dialogs start in the last-used folder, else
`~/Documents/Econ Worksheets` (created on demand; the one `$DOCUMENT` path `fs:allow-mkdir`
grants). The last folder is a `localStorage` key outside the `econ-worksheet:` prefix.
Picked paths need no fs grant — the dialog plugin scopes them at runtime (a picked
folder's direct children, for a multi-file export). After a save the
toolbar offers `revealLabel()` (Show in Finder/Explorer); the start screen links the
store folder and the exports folder, and each saved document can be revealed.

**Updates** come from GitHub Releases: the app fetches `latest.json` from
`releases/latest/download/`, verifies its signature against the public key in
`tauri.conf.json`. A found update **downloads silently**; the banner appears only once
it is ready, and "Restart now" flushes pending edits (`setBeforeRestart`) before
installing and relaunching. It never restarts on its own. GitHub's `latest`
excludes prereleases, so a `-beta.N` tag never reaches a stable install.
One shared state (`desktop/updateStore.ts`) checks **once per launch**; the banner, the
start screen's version line (above its footer row) and the editor's ⋯ "Check for updates" all read
it. A failed check is `failed`, never "up to date".

**Names.** `identifier` (`hk.econworksheet.desktop`) is frozen: it names `$APPDATA`, the
webview's storage, the keychain service (`src-tauri/src/secrets.rs`) and the signed
macOS bundle's keychain access. `mainBinaryName` is pinned to `econ-worksheet`, the
executable every release has had: the installer's running-app check and shortcut targets
use it. `productName` became `Econ Studio` in 0.6.0 (0.5.0 and earlier: `Econ Worksheet`).
It names the `.app`, the menu, the release assets and, on Windows, the uninstall key,
`%LOCALAPPDATA%` folder and shortcuts, so the renamed installer lands beside an old copy.
`src-tauri/windows/hooks.nsh` (`NSIS_HOOK_POSTINSTALL`) runs that copy's uninstaller
silently, which keeps app data, and recreates the shortcuts an `/UPDATE` run skips. The
macOS updater unpacks into the running bundle's path, so an updated Mac first launches
from `Econ Worksheet.app`; `src-tauri/src/bundle_rename.rs` then, before any window,
renames that folder to `Econ Studio.app` and relaunches once via `open -n` (which also
registers the new path with LaunchServices). It skips, and logs why to
`~/Library/Logs/hk.econworksheet.desktop/bundle-rename.log`, unless the folder is exactly
`Econ Worksheet.app`, is not translocated or under `/Volumes`, has no `Econ Studio.app`
beside it, and sits in a folder the user can write without an administrator. One try
per folder: its path is appended to `$APPDATA/bundle-rename-attempted` first (a test copy
elsewhere never blocks the real one), and the relaunch carries `--econ-studio-renamed`. A
failed relaunch renames the folder back and starts normally. A fresh `.dmg` installs `Econ Studio.app`, sharing the same data.

**What's new** is `CHANGELOG.md`, bundled at build time (`scripts/sync-changelog.mjs` →
`src/whatsNew/changelog.generated.ts`, committed, checked fresh by a test) — no server,
no Markdown loader. The start screen pops the running version's section once when it is
newer than `econ-worksheet-last-seen-version` (a key outside the document prefix); a
first run only records the version, but saved work with no record counts as an update
from a build before the key. "What's new" on the start screen and in the ⋯ menu lists
every release. `Unreleased` shows only in dev builds (`NODE_ENV` is inlined at build
time). The release body comes from the same parser (`scripts/release-notes.mjs`).
Each bullet and Earlier paragraph carries its 繁體中文 as a `<!-- zh: … -->` comment under
it: the dialog shows it when the interface is 中文 (English where an entry has none),
with group names and dates in Chinese; `sectionMarkdown` drops the comments, so the
release body and English What's new read exactly as the English alone would.

**The start screen renders only after hydration** (`EditorHost`): it reads the platform
and `localStorage` while rendering, which the web-built prerender cannot match.

**`dragDropEnabled` is off** (`src-tauri/tauri.conf.json`, k-0182; `src/test/desktopDragDrop.test.ts`
keeps it off). On, which is Tauri's default, `tauri-runtime-wry` answers every native drag itself
(its handler returns `true` for files and in-page drags alike), and wry's macOS web view then never
passes the drag on to WebKit (`wkwebview/drag_drop.rs`: `false` means "invoke the OS default"), nor
does WebView2 on Windows. No `dragenter`, `dragover` or `drop` reached the page, so the Content
outline, the grip on the page and the page thumbnails did nothing in the app (seen in 0.8.4 and in
`npm run desktop:dev`) while working in a browser. Off, wry's handler is `|_| false`, WebKit and WebView2 behave as in a
browser, and a file from Finder or Explorer arrives as an ordinary HTML5 `drop` with `File`s. What
it costs: the shell's native event, with real paths and the fs-scope grant it carried (nothing needed
either), and a stray file now navigates the webview to it unless the page cancels the drop.
`platform/fileDropGuard.ts` does, once, on `window` (`EditorHost`): a file nobody took is cancelled
and shown as not allowed; a drag a component already took, and any drag without files, are left alone.

**File drops on desktop** are the page's own `drop` event, as on the web. The start screen takes a
`.json`, `.zip`, Word, PDF or picture file anywhere on it (`handleDrop` →
`start/fileDrop.ts:planDrop`, with the web's overlay), the feedback dialog takes a screenshot, and
the import review takes its own. The editor takes none and ignores one, as on the web.
The helpers the shell's native events fed (`listenForFileDrops`, `subscribeToFileDrops`,
`readDroppedFile`) were removed once nothing subscribed (k-0263); the test above fails on any
code that listens for `tauri://drag-*` again. Every Tauri unlisten still goes through
`unlistenSafely` (also the library watchers'): a listener's page half registers by an eval that can land
after `listen` resolves, and an unlisten before then rejects and leaves it live, so it retries briefly
and never rejects.

**Printing.** Export → PDF writes the file through the app's one command,
`print_to_pdf(path, widthPt, heightPt, landscape, pages)` (`src-tauri/src/pdf/`, declared
in `build.rs`, granted as `allow-print-to-pdf`). It refuses a relative or non-`.pdf` path
or a missing folder, and resolves only once the file exists. The engines paginate to the
paper they are given, not to CSS `@page size`, so JS passes the worksheet's paper in
points and zero margins apply (the sheets carry their margins as padding, matching
`@page { margin: 0 }`). `pages` is the sheet count: WebKit adds a blank page when the last
sheet overruns its page by a sub-pixel, so the range is capped.
- macOS: `-[WKWebView printOperationWithPrintInfo:]` with `NSPrintSaveJob` +
  `NSPrintJobSavingURL`, no panels, run modal for the window (a synchronous `runOperation`
  gets blank pages). WebKit runs the job on its own thread and calls `didRun` there; the
  delegate hands the result back to the main thread.
- Windows: WebView2 `ICoreWebView2_7::PrintToPdf` with print settings (size, orientation,
  zero margins, backgrounds, no header/footer, page range when the runtime has it). Not
  yet run on a Windows machine.

The print sheet stays as the fallback, and needs `core:webview:allow-print`: on macOS the
shell replaces `window.print` with an async `plugin:webview|print` call that opens it.
It resolves as the sheet opens; `afterprint` still fires when it closes.

**Offline OCR** (`src-tauri/src/ocr/`) is PP-OCRv6 small (detection + recognition, chosen in
`docs/research/2026-10-ocr-survey.md`) on ONNX Runtime 1.22.0 through `ort` 2.0.0-rc.10,
**linked statically**: no dylib in the bundle to sign. Two commands, granted as
`allow-ocr-status` / `allow-ocr-image`:
- `ocr_status` → `{ available, engine, version }`; it never loads the models.
- `ocr_image`: raw body = PNG/JPEG bytes, header `x-ocr-max-side` (default 2400) →
  `{ width, height, lines: [{ text, score, box, angle? }], ms }`. Boxes are clockwise from
  the top-left in the decoded image's pixels (EXIF-rotated), even when the page was read
  scaled down; `angle` is the reading direction (−90: bottom-to-top margin text). Errors
  start `decode:`, `model:` or `internal:`. The models load once, lazily, into managed
  state; pages run one at a time on the blocking pool. On macOS each page holds a
  user-initiated `NSProcessInfo` activity, so App Nap does not slow a read behind another
  app (~4× per page).

Detection runs at ≤960 px (the trial's best settings, `ocr/detect.rs`); lines are cut from
the full page and recognised 4 at a time. Models are bundle resources (`ocr/`): `build.rs`
downloads the two `.onnx` files, pinned by Hugging Face revision and SHA-256, into
`src-tauri/resources/ocr/` (gitignored beside the committed `rec_dict.txt`, `NOTICE.txt`).
ONNX Runtime is pyke's static build (1.22.0: the last with an Intel-Mac archive). CI and
releases vendor it per target with `scripts/fetch-onnxruntime.mjs` → `ORT_LIB_LOCATION`;
local builds fall back to `ort`'s `download-binaries` (same file and hash). The Windows
archive carries DirectML: `build.rs` links its system libraries and delay-loads their DLLs.

**Your AI app (local MCP, k-0759; on in every build at 1.0.0 if the Mac beta check passes, k-0859; one switch, `src/mcp/flag.ts:MCP_ENABLED`).** The
teacher's own AI app (Claude Desktop or Code, Antigravity, Codex) launches this binary with
`--mcp` (`src-tauri/src/main.rs`, before Tauri starts): `mcp/bridge.rs` speaks MCP over stdio and
carries each tool call to the running window over a Unix socket in a 0700 folder under app data
(a per-user named pipe on Windows), presenting the token the window's relay wrote when the
Settings switch started it (`mcp/relay.rs`). **No TCP port, not even loopback**: a browser tab
cannot reach it, and nothing listens until the teacher turns the switch on. Rust carries lines
only; the tools run in the page against the editor store (`src/mcp/`), so the document's rules
stay in one place: each write is one `commit` (one ⌘Z) with a notice and Undo, a read-only paper
or a stale read is refused, no tool takes a path. A kept coverage check is the one write outside
⌘Z (kept checks never are undo steps); its notice's Undo deletes it. **One-click Connect** writes
the `econ-studio` entry into one of three fixed config files chosen in Rust by app name
(`mcp/connect.rs`), text-level so nothing else in the file moves (`mcp/config.rs`), after copying
it to `<file>.econ-studio.bak`, and never edits a file it cannot parse. **The teacher never has
to open a paper** (u-i01z): `list_worksheets`, `open_worksheet` and `create_worksheet` use the home
page's own list, open and create (`ToolContext.library` from `src/app/EditorHost.tsx`), so a paper
the AI opens is opened as a click would (the one left is saved first) and edits stay ⌘Z steps;
any paper tool's `worksheet_id` opens that paper first. A closed app is started by the bridge, with
its window, only while the switch is on (a `launch-ok` marker the switch writes and removes; it
is the switch's record, read back at launch by `mcp_switch`, since WKWebView's localStorage can
lose a change made just before quitting, u-fs32) and
only when no copy holds the presence lock (`app.lock`, held for the app's whole run), so never a
second window (`mcp/presence.rs`); `tools/list` never starts it. Files on disk are never edited
without the editor. The design, clients and the hand test: `docs/design/local-mcp.md`.

**The desktop CSP** (`app.security.csp`, k-0807) is what keeps an injected payload from
running: paper content reaches the page through ~20 `innerHTML` / `dangerouslySetInnerHTML`
sites (SVG previews, page thumbnails, the bank's sheets), and the window may call
`secret_get`. `script-src` is `'self'` only: no `'unsafe-inline'`, no `'unsafe-eval'`, no
remote host. Next's inline bootstrap scripts still run because Tauri, at build time, adds the
sha256 of every inline `<script>` in each HTML file and of every `.js` file in `out/` to
`script-src` (tauri-codegen `embedded_assets.rs`, `context.rs`); adding `'unsafe-inline'` would
gain nothing and lose the protection. `style-src` keeps `'unsafe-inline'` (React `style`
props, the SVG markup's `style` attributes, Next's `<style>`), so
`dangerousDisableAssetCspModification: ["style-src"]` stops Tauri from adding a style nonce:
a nonce would make the browser ignore `'unsafe-inline'`. `connect-src` and `img-src` allow
any `https:` plus `http://localhost:*` / `http://127.0.0.1:*`, because a teacher types their
own AI endpoint, Ollama address, past-paper source or Mentor test origin, and the settings
validators accept exactly https anywhere or http on localhost (`src/ai/providers.ts` custom,
`src/pastpapers/config.ts`, `src/ai/mentorOrigin.ts`; `http://[::1]` can't be written in a
CSP, so a bank source on `[::1]` is refused). `ipc: http://ipc.localhost` is Tauri's own IPC.
`object-src`, `frame-src` and `form-action` are `'none'`. Tauri sends the header on HTML
responses only and only in a built app: `npm run desktop:dev` loads `localhost:3000` without
it, so a policy breakage shows only in a build. Check one without a Mac: `npm run build &&
node scripts/csp-verify.mjs` (WebKit + Chromium against `scripts/csp-serve.mjs`, which
rebuilds Tauri's header and reports what is blocked). A new kind of load (a CDN font, a
remote script, an iframe, `eval` in a new dependency) needs the policy changed here and in
`src-tauri/tauri.conf.json`, or it is silently blocked in the desktop app.

**Version** is `package.json`, synced into `tauri.conf.json` and `Cargo.toml` by
`scripts/sync-version.mjs` on `npm version`. **Signing**: macOS is Developer ID + notarised
in CI; Windows is unsigned for now (SmartScreen warns on first run).
