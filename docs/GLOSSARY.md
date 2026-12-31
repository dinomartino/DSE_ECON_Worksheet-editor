# Glossary

Words this repository uses in its own way. One line each, with where the thing lives.

- **IR** — the neutral `RenderNode[]` a question renders into once, read by all three
  backends. `src/render/ir.ts`
- **Backend** — a consumer of the IR: preview, `.docx`, clipboard. Never a server.
- **Edit target** — an id-keyed address for one authored string on the page, so a click
  becomes a typed edit. `src/render/ir.ts` · `src/model/edits.ts`
- **Band** — one printed row of the masthead or a header/footer: one Word paragraph with
  tab stops, not a table. `src/model/bands.ts`
- **Zone** — one of a band's three fixed slots (left/centre/right). Placement is
  slot-based, never free. `src/model/bands.ts`
- **Band field** — authored prefix · derived value · authored suffix inside a zone.
  `src/model/bandSegments.ts`
- **Flow** — the interleaved display order of questions and layout elements. It positions
  layout only; `questions` owns question order. `src/model/flow.ts`
- **Section-as-marker** — a `section` is a `LayoutElement` carrying `restartNumbering`, not
  a container; the questions after it simply follow it. `src/model/types.ts`
- **Layout element** — anything on the page that is not a question: heading, spacer,
  divider, page break, answer lines, part header, stimulus, label list.
- **Stimulus** — a shared lead-in owned by a layout element and spanning the next N
  questions, which number against it. `src/model/flow.ts:createStimulusElement`
- **Source** — a *labelled panel* block ("Source A") framing a mix of blocks, with its own
  label line and footnote. Not the same thing as a stimulus. `src/model/types.ts:SourceBlock`
- **Provenance** — an MCQ's teacher-only source note ("Modelled on DSE 2023 Q1"), printed
  "Source:"; not a Source panel. `src/model/types.ts:McqQuestion`
- **Rationale** — why one MCQ option is right or wrong; teacher-only, stored on the option.
  `src/model/types.ts:McqOption`
- **Marking scheme** — HKEAA notation on a part, sub-part or essay (`/` alternatives, `n@`,
  `max: N`, OR routes, levels, EC) with derived totals; teacher-only.
  `src/model/markSchemeTypes.ts:MarkScheme` · `src/model/markScheme.ts`
- **Stem** — a question's own text, above its parts. The interface says "Question text" (題幹 in 中文) since k-0201; the code keeps `stem`. `STEM_TEXT_INDENT` in `src/model/numbering.ts`
- **Part / sub-part** — `(a)` and `(i)`; marks may be absent, shared, or per sub-part.
  `src/model/marks.ts`
- **QAB** — Question-Answer Book: the long-question booklet, a 10pt document with dotted
  answer space and page furniture. `src/model/pageFurniture.ts:isQabDocument`
- **LQ** — long question; LQ mode is the QAB's feature set. `src/export/docx/styles.ts:LQ_LINE_PITCH_TWIPS`
- **Marking scheme view (評卷參考)** — the toolbar's third view: the answer key on its own
  sheets, editable and printable; editor state, never stored. Chrome calls the key 評卷參考;
  the printed title keeps 答案及評分參考. `src/components/preview/AnswerKeyPreview.tsx:AnswerKeyPreview`
- **Answer key layout (版面)** — how the key is laid out, saved with the paper as a preset plus
  the teacher's changes to it (deltas); absent = Classic, the key as it always printed. Set
  in the Marking scheme view's Layout tab. `src/model/answerKeyLayout.ts:resolveAnswerKeyLayout`
  · `src/render/answerKey.ts:ANSWER_KEY_STYLES`
- **HKEAA style (HKEAA 評卷參考)** — the preset modelled on HKEAA marking schemes: the MC key
  as a Question No. | Key table in two column pairs ruled in fives, a right-hand Marks column
  headed "Marks / 分數" on every page (a point's "(1)" on its first line), model answer
  diagrams captioned "Figure n" under "Indicate in Figure n:", the notation legend and a
  note for markers.
  `src/render/answerKeySections.ts:hkeaaTable` · `src/render/answerKeySections.ts:LQ_KEY_RENDERERS`
- **Suggested answers (參考答案)** — the student-handout preset: answers, model diagrams and the
  first route's marking points as plain bullets; never notation, levels, EC, legend,
  disclaimer, source notes or the version map. Its file is named "Suggested answers".
  `src/model/answerKeyLayout.ts:ANSWER_KEY_FIXED` · `src/render/answerKeySections.ts:LQ_KEY_RENDERERS`
- **Detailed table (詳細表格)** — the CIE-style preset: long questions as Question | Answer |
  Marks | Guidance (a point a row, the group's rules in Guidance), levels and EC in their own
  table, MC with a "why the other options are wrong" column. `src/render/answerKeySections.ts:rationaleTable`
- **Combined answer key** — one answer-key `.docx` covering several saved documents (Paper 1
  + Paper 2), chosen in Export; export-time only. `src/render/answerKey.ts:renderCombinedAnswerKey`
- **Paper 1** — the HKDSE multiple-choice paper shape: wider boundaries, derived question
  count, its own indents. `src/model/documentShape.ts`
- **Paper summary** — the toolbar's derived line "38/45 MCQ · 52/50 marks · ~65/60 min · 5
  pages"; chrome only. `src/model/paperSummary.ts:summarizePaper`
- **Target** — the teacher's optional blueprint (`Worksheet.target`: marks, minutes, items
  per type); the only stored part of the summary. `src/model/paperSummary.ts:targetOf`
- **Optional section** — a section whose candidates answer only some questions ("answer any
  ONE"): `section.answerCount`; every total counts its best n. A section may also carry its
  own `targetMarks`. `src/model/marks.ts:answerCountOf`
- **HKEAA targets** — what a new mock starts with: Paper 1 45 MCQ, 45 marks, 60 min; Paper 2 A 44, B 60,
  C 16 (one elective), 120 marks, 150 min. The teacher's to change. `src/model/examTargets.ts:PAPER2_SECTIONS`
- **Paper 2** — the long-question paper; in this app, the QAB with 58% dotted answer lines.
- **Document shape** — which of `classroom` · `paper1` · `lqWorksheet` · `lqMock` a document
  is, derived not stored; it decides what the editor offers. `src/model/documentShape.ts`
- **Answer lines** — ruled lines (paragraph bottom border, 24pt pitch). A different
  primitive from answer space. `src/render/ir.ts:AnswerLinesNode`
- **Graph space** — blank axes (optional grid) a student draws a diagram on; a part's
  `answerGraph`, whole 12pt lines tall, one PNG in the `.docx`. `src/render/ir.ts:AnswerGraphNode`
- **Model answer diagram** — a teacher-only `DiagramBlock` on a leaf's `answerDiagram`: the
  answer to "draw a diagram", printed after the answer text and in the answer key. Since
  u-0c5q the first of the answer's blocks.
- **Answer blocks** — what a model answer holds after its text: paragraphs, tables, pictures,
  diagrams, in any order, teacher-only (`answerBlocks`, schema v4 when more than one diagram).
  `src/model/answerBlocks.ts:answerBlocksOf`
- **Corner letters** — an area a studio question names by the points at its corners ("area
  fgmj", "area 0abc"; 0 is the origin). Every one must be printed on the figure and each side
  must run along a line (`src/diagramGen/sceneCheck.ts:checkCornerLettersDrawn`), or the diagram
  fails its check.
- **Point figures** — a marking point's own diagrams, tables and pictures, printed straight
  under its line and kept with it (`MarkPoint.blocks`, k-0595, schema v4 when any). Not answer
  blocks: those sit outside the scheme, after the answer's text; "Move answer … into this
  point" turns one into the other. `src/model/markScheme.ts:pointBlocksOf` ·
  `src/model/answerBlocks.ts:moveAnswerBlockToPoint`
- **Answer layer** — elements of an axes diagram flagged `answer: true` (Draw answer on the
  canvas): red in the teacher version and answer key, absent with their dependents from the
  student version. `src/model/diagramAnswers.ts:answerLayer`
- **Insert menu** — the rail's second menu, called Element / 版面 before k-0201: Table… and
  Picture… first (into the anchored question or stimulus, else a new question:
  `src/model/insertHost.ts:insertHostFor`), then the layout elements, with one "Answer lines…"
  choosing ruled (`answerLines`), dotted (`answerSpace`) or to page end (fill answer space).
  `src/components/editor/AddRail.tsx:AddRail`
- **Answer space** — the QAB's dotted lines (dotted underline over a tab, 22.1pt pitch).
  `src/render/ir.ts:AnswerSpaceNode`
- **Fill answer space** — an `answerSpace` whose `lines` is the paginator's *output*, not
  the author's input; it absorbs the sheet's slack and ends the sheet.
  `src/components/preview/pagination.ts:resolveFillCounts`
- **Boundary gap** — the blank line(s) between two items; straight under a question of the
  same type a teacher's number (`gapBefore`, `Worksheet.examGapLines` for MC,
  `Worksheet.longGapLines` for long questions) widens it, on every paper shape. `src/render/questionGap.ts:boundaryGapLines` · `src/render/ir.ts:withLeadingGap`
- **Keep on one page / Start on a new page** — a question's two asks of the page it prints on
  (`QuestionBase.keepOnOnePage`, `startOnNewPage`, both `true` or absent). Not a keep chain in the IR
  nor a break element: the walker marks the item (`startsPage`, `keptTogether`) and the paginator
  acts on the mark, so the `.docx` follows the measured sheets. An MC and a Paper 1's questions are
  kept whole already. `src/render/pageFlow.ts` · `src/components/preview/pagination.ts:PackItem`
- **Cover** — a mock exam's front page: two unequal columns of regions, never seen by the
  paginator. `src/model/cover.ts`
- **Furniture** — per-page frame and margin notes, drawn as one running header of anchored
  shapes. `src/model/pageFurniture.ts` · `src/export/docx/furniture.ts`
- **Sheet / paper** — one `.paper` element in the preview: a measured page, derived, never
  stored. `src/components/preview/pagination.ts`
- **`KNOWN_KEYS`** — the allowlist of `Worksheet` fields; anything absent from it is stashed
  into `__unknown` and disappears from the typed document. `src/model/migrations.ts`
- **`__unknown`** — fields written by a newer build, preserved verbatim through a
  round-trip so a downgrade does not destroy them. `src/model/migrations.ts`
- **Corpus** — `src/test/corpus/v1-published.json`, a frozen document written by the
  shipped v1 build. Never regenerated.
- **Index** — the `econ-worksheet-index` summary array (or `index.json` on desktop); the
  other half of storage, validated per row. `src/storage/summaries.ts`
- **Folder** — a dashboard label a document is filed under; metadata in its own key/file,
  never in the index or the document. A missing or stale one means "at root".
  `src/storage/folders.ts:FolderState`
- **Set / 套卷 (paper set)** — the exam papers sat as one exam (Paper 1 + Paper 2 of a mock).
  Not a file: each member stores `paperSet { id, name }`, and a set is the papers sharing the
  id. Exam papers only, one set per paper, a duplicate leaves it. Not a folder (filing).
  `src/model/paperSet.ts` · `src/storage/paperSets.ts:setGroups`
- **Set details / drift** — a set's shared school, examination line, date sat and classes,
  copied into each paper (cover lines tagged `sharedAs`); drift = two papers disagreeing,
  never a stored set value. `src/model/setDetails.ts`
- **Whole set** — Export → What → Whole set (each paper + one marking scheme for the set, a
  `.zip` on the web, a folder on desktop; PDFs one print each on the web) and the Marking
  scheme view's This paper / Whole set (`keyScope`, view state only). Blank members are left
  out. `src/components/editor/setMembers.ts:setPapersInOrder`
- **Print job** — a document that is not open, shown in the page's place for one print.
  `src/components/editor/printJob.tsx:PrintJob`
- **Platform adapter** — `src/platform/index.ts`: the only place that may reach Tauri, always
  through a dynamic import behind `isDesktop()`.
- **`data-print-hide`** — the attribute that keeps on-page chrome out of the print PDF.
  `src/app/globals.css`
- **Teacher-only** — a node included in the teacher version and filtered from the student
  one, by `OutputMode`. `src/render/ir.ts:includeNode`
- **Twips** — 1/20 pt, Word's unit; every stored geometry is in twips. `src/model/page.ts`
- **Hatch pattern** — how a hatched area is drawn (diagonal, reverse, cross, horizontal,
  vertical, dots; normal or dense): plain clipped lines or dots, never an SVG `<pattern>`,
  so areas differ on a monochrome copy. `src/render/diagram.ts:areaFillMarkup`
- **Preset role** — the part a curve or line plays for a Shade preset (demand, supply,
  shifted supply, price line, Pw, Pw + t, MR, MC); guessed, or picked when ambiguous.
  `src/model/diagramPresets.ts:PresetRoles`
- **Band cap** — an optional third edge that trims a band's edge 0 toward edge 1, so a
  rectangle-plus-triangle (CS loss, PS gain) is one area. `src/model/diagramAreas.ts:areaPolygon`
- **Revenue area** — TR (a band under E's price to E's quantity) or a revenue gain/loss:
  one P×Q rectangle less another, derived from two points each render — a rectangle, an
  L, or nothing. `src/model/diagramAreas.ts:revenueArea`
- **Anchor** — a position named by what is drawn ("where D meets S", "S at Pw + t"),
  not by coordinates; an anchored point follows it. `src/model/diagramAnchors.ts:resolveAnchor`
- **Derived curve** — a curve defined by a relation (MR of D, parallel, tangent, a level);
  `points` keeps its last resolved shape. `src/model/diagramAnchors.ts:resolveDiagram`
- **Shifted copy** — a derived curve that is its source moved by a stored vector (D₁, S₁ =
  S + t): it follows the source; dragging it changes the shift. `src/model/diagramTemplateKit.ts:shiftOf`
- **Span** — a bracket or change arrow between two places (shortage, tax wedge, P₁→P₂),
  optionally on an axis. `src/model/diagramSpans.ts:spanGeometry`
- **Diagram template** — a starting geometry picked by shape, grouped by syllabus topic; an
  initial value only (`templateId` is a note, never a dependency), so a shipped id is never
  removed. `src/model/diagramTemplates.ts:DIAGRAM_TEMPLATES`
- **Unit space** — a diagram's 0–1 coordinate system; pixels come only from
  `src/render/diagram.ts:diagramPlot`.
- **Run** — one formatted span of text; `RichText` is `InlineRun[]` and a `\n` inside
  `run.text` is a real line break. `src/model/types.ts:InlineRun`
- **BiText** — `{ en, zh }`, the bilingual pair every authored string is. `src/model/text.ts`
- **Pattern (題型)** — a teacher-defined kind of question inside one sub-topic, for one
  question type (MCQ and LQ are separate 題型, shown in one list with a type badge);
  stored on the question as the tag `C.ped::<name>`, never printed. The English UI keeps
  the word 題型, glossed "question pattern". Not "question type" (題目類型), which is the
  registry's MCQ vs structured: the 中文 UI never says 題型 for that. `src/model/patterns.ts:parsePatternTag` · `src/storage/patterns.ts:PatternRegistry`
- **MCQ topic** — one of the teacher's 72 topics from DSEcon Mentor's MCQ section (k-0569), what
  the bank groups by; stored as the EDB codes it stands for, plus a system tag `@mcq:<key>` only
  where those codes do not say it. `src/model/mcqTopics.ts` · `src/model/mcqView.ts`
- **View code** — a topic as the bank reads it: a section letter, `@mcq:<key>`, or an EDB code
  still to be sorted (`pick`: several MCQ topics share it, "Pick the MCQ topic") or that no MCQ
  topic names (`edb`). `src/model/mcqView.ts:viewCodesOf`
- **Tag topics (AI tagging)** — the bank's ✦ verb (k-0560) that *suggests* a syllabus part,
  topic and maybe one of the teacher's own 題型 for untagged questions; a suggestion is never a
  tag until the teacher accepts it. Not the coverage check (`check.syllabus`, a report on one
  paper, nothing written), and not tag as you go (the teacher's own picks, one question at a
  time). `src/autoTag/run.ts:runTagging` · `src/components/bank/aiTag/aiTagStore.ts:createAiTag`
- **Saved settings (已存設定)** — a named set of a paper's look (watermark, header, page, fonts…), kept on this computer and put on new or open worksheets; never questions. `src/model/worksheetSettings.ts`
- **Settings** vs **Setup** — *Settings* is the app's: this browser or computer, every
  worksheet, never saved in one (`src/settings/sections.ts`). *Setup* is the document's own
  dialog (`src/components/editor/DocumentSettings.tsx`, titled "Document setup"), opened by
  Setup in the toolbar and the Outline.
- **Slot** — one BiText in a worksheet as the translation walk sees it: its path, kind,
  role and page target. `src/model/textSlots.ts:TextSlot`
- **Fill** — write the missing side of a one-sided BiText; never overwrites a side that
  has words (that is *re-translate*), except a 中文 box that only repeats the English box's
  words. `src/model/textSlots.ts:missingSide`
- **Other English under 中文** — the 中文 box holds English that differs from the English box.
  Fill leaves it; its result, Export's paper check and the field's tag say so.
  `src/model/textSlots.ts:otherEnglishOnZh`
- **Swapped sides** — Chinese in the English box, English words in the 中文 box. Fill
  leaves both; Export's paper check and the field's tag say so. `src/model/textSlots.ts:swappedSides`
- **Pin** — a glossary line put in the prompt next to the text it governs ("price level →
  物價水平"). `src/glossary/types.ts:PinnedTerm`
- **Rank-1 form** — the first rendering the EDB glossary lists for a term, the one pinned
  and preferred; lower ranks still pass as "not preferred". The one exception table is
  `src/glossary/overrides.ts:PREFERRED_OVERRIDES` (import → 進口).
- **Deny form** — a known wrong or non-HK rendering of a glossary term (市場失靈 for market
  failure), fixed deterministically; never itself a glossary variant.
- **Symbol-only** — text with no words to translate (E₀, $14 000, MC = MR, AD); never sent
  to a model; copied as-is into the missing side in a one-language edition, never in bilingual. `src/model/symbols.ts:isSymbolOnly`
- **Question studio** — the page (and engine) that writes new MC questions from a syllabus
  key point and shows them as drafts to review before Add. `docs/design/question-studio.md`
  · `src/questionStudio/run.ts:writeDrafts` · `src/components/studio/QuestionStudioScreen.tsx:QuestionStudioScreen`
- **Strict reference** — a picked question the studio writes close to on purpose (same concept, stem and option pattern, new scenario and figures) with no near-copy limit against it; off = a style only. `src/questionStudio/brief.ts:referenceMode`
- **Style reference** — a real HKDSE question the studio adds by itself (3–5, none picked) so drafts read like DSE; never copied (the 30% limit holds). `src/questionStudio/references.ts:findReferences`
- **Arm** — a way of writing the trial's briefs, to compare: key point alone, with real questions, or strict. `src/questionStudio/trialLog.ts:ARMS`
- **Trial switch** — what shows the studio at all: on in every build since 1.0.0 (it was off in a
  release build until then), and a setting on the computer that `?studio=trial` /
  `?studio=off` give once. The trial kit's block in Settings → AI is for develop builds only.
  `src/questionStudio/trial.ts:studioDefaultOn` · `src/questionStudio/trial.ts:trialKitAvailable`
- **Write like this** (✦ 擬類似題目) — the button on a bank question that opens the studio with it
  as the example to write like. `src/components/studio/openStudio.ts:writeLikeThis`
- **Brief** — everything sent to the provider for one writing request, built on the computer
  (key point, limits, EDB terms, picked examples, the Change line). Not a 題型 pattern.
  `src/questionStudio/brief.ts:makeBrief`
- **AI-made** (AI 擬題) — a question the studio wrote that nobody has checked yet: `Question.aiMade`,
  set when a draft is added or kept, shown (never printed) as a chip on the page, a note in the
  Edit panel and a ✦ in the outline, and warned about in the export Paper check, until the
  teacher presses **Checked** (已核對). `src/components/editor/AiMadeNote.tsx:AiMadeNote`
- **Trial kit** (試用工具) — the studio's second tab: the 30 invented **briefs** (`B01`…`B30`, a
  different place in the syllabus each) run on the teacher's key, every draft with the two
  marks to give it (key defensible? use as it stands / after one edit / reject), and where it
  stands against the bar. `src/components/studio/TrialView.tsx:TrialView`
- **Draft** — a written question that is not in any paper yet; only Add builds it.
  `src/questionStudio/types.ts:StudioDraft`
- **Near-copy check** — local comparison of a draft's words with every question the app holds;
  too close is rewritten once, then shown with a red warning (never left out, k-0531); runs of
  mostly numbers (table cells) never count. `src/questionStudio/nearCopy.ts:checkNearCopy`
- **Blind solve** — a fresh request that answers a draft from its text alone, with no key; a
  different answer makes the draft "Look". `src/questionStudio/prompt.ts:buildSolveRequest`
- **Plan** (計劃) — what the ✦ Write chat will do with a typed message, read before anything is
  spent (k-0876): New, Change, Rewrite, New explanation, Improve wording or Answer, on targets
  named by the numbers on the page. Sure → it runs at once and the line under the box said so;
  unsure → a plan card waits for Go (or a question back). Saved inside an AI turn as `SavedPlan`.
  `src/components/studio/plan/types.ts:Plan` · `src/components/studio/plan/read.ts:reader` ·
  `src/components/studio/panel/planFlow.ts:sendPlanned` · `src/components/studio/plan/PlanCard.tsx:PlanCard`
- **Attached** — the questions a door (Draft / Modify this question, Write with AI… on a
  selection) puts on the ✦ Write composer as chips: context for the read, never a mode; ✕ drops
  them. Not the same as a reference (a question to write like). `src/components/studio/panel/planFlow.ts:Attached` ·
  `src/components/studio/panel/AttachedComposer.tsx:AttachedQuestion`
- **Auto** (自動, ⚙ New questions) — MC or LQ decided per plan from the words, the section at the
  cursor and the references; absent `ChatSettings.kind`. ⚙ can pin MC or LQ; the plan card can flip
  it before Go. `src/components/studio/panel/planFlow.ts:kindOf`
