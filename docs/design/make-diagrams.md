# ✦ Make the diagrams for a question (k-0764)

The user (u-2ts2): teachers have papers with questions and their answers or marking schemes and do
not want to draw the diagrams themselves; one click should send the whole question to the AI,
which works out which diagrams are needed and makes them. The plan, with its nine choices, is the
k-0764 notes (outside the repo); the user took every recommendation (u-p9jc). Code map:
`docs/CODEMAP.md` § diagramMake.

## What one click does

The app first reads the question itself, with no AI and no credits (`src/diagramMake/triage.ts`),
then runs only the engines it needs, one call at a time, in this order:

| The question has | Made | Engine | Accept writes |
|---|---|---|---|
| A picture of a diagram (stem, part, option, answer) | An editable copy | ✦ Recreate (k-0670) | In the picture's place; the picture kept in `fromPicture` |
| Words naming a figure it lacks ("Figure 1 shows…", 下圖) and no figure at all | The question's blank figure | diagramGen, `figureNote` | Under the paragraph that names it |
| An answer that draws on a figure the part reads | The red answer layer | ✦ Draw from the answer (k-0654) | On that figure; several parts on one figure each get a copy in their answer (4a) |
| An answer that needs a diagram the question lacks ("with the aid of a diagram", or marking points naming curves) | The model answer diagram | diagramGen, `MODEL_NOTE`: a typed scene draws the starting position as `given` and the rest as its answer layer in one call; other figures draw the starting position, then k-0654 draws the answer on it | At the end of the part's answer, like Add model diagram |
| An answer on a Lorenz, flow or chart figure (no answer layer) | The model diagram drawn whole (choice 6) | diagramGen, `WHOLE_NOTE` with the figure as reference | In the part's answer |

Choice 1: "draw / illustrate / with the aid of a diagram" is the student's own diagram, so it goes
in the answer; a question figure is drawn only when the words point at a figure that is missing.
Choice 2: the reading is code (cue words in `cues.ts`); each AI call may still answer "nothing to
draw". A part that already has a model diagram (in its answer or a marking point) is left alone and
said so (k-0654 3a); several figures where the drawing would go are not guessed.

A drawing on an earlier proposal (the copy of a picture, a missing figure) is shown as depending
on it: accepting the drawing accepts its base in the same commit, discarding the base discards the
drawing.

No prompt changed: each engine's fixed system prompt is used as it is (so it stays cached), and the
per-question instruction rides in the payload's `figure` note. No stored field was added.

## Checks

Each engine's own checks and repair turn, unchanged (Recreate: words and lines of the picture;
diagramGen: drawing, scene words, key; k-0654: names, direction, new equilibrium, labels, layout,
student copy). A model answer that a scene drew in one call also gets k-0654's checks that read a
drawing itself (`checks.ts:checkDrawnAnswer`: every label the answer names is drawn, look; a
shifted answer curve moves the way the answer says, red). Since the live test (step 3) those checks
run on every answer drawing too, and read more: a concept the answer names but no label draws
(TSS, DWL, CS, PS, the output gap: "差距", a bracketed "(output)"), an answer point off a
full-employment LRAS the answer puts it on (`offLras`), and a label drawn twice (`labelTwice`). A
diagram that fails a check is still shown, in red, and can only be accepted with the editor open
(as Recreate).

A figure the paper prints only in part (empty axes, or one curve such as a lone D) is not an answer
drawing's base: k-0654 cannot add a curve. Its answer is drawn whole by the diagram maker on a
copy of the printed figure (`run.ts:isPartialFigure`, `completeNote`; the scene's `given` = exactly
the printed parts), with the note "the figure on the paper was only partly drawn…" (`completed`).
A picture of blank axes alone (no curves, no words) is not copied at all (`triage.ts:blankAxes`).

## Doors (develop builds only)

`makeOn()` = Recreate's `RECREATE_AVAILABLE` (off in release and `main` builds) and the Question
studio switch. The question's ✦ AI chip (Create → Make diagrams for this question, with the count
and the estimate before the click) and ⌘K for the selected question. The paper's ✦ AI menu (Create
→ Make diagrams for the whole paper, with the count) and ⌘K for the whole paper (step 2); in the
paper's menu the one-question row stays greyed with "pick a question first".

## The whole paper (step 2)

1. **Confirm list, nothing sent.** One row per question with something to make: what it needs
   (pictures to turn into diagrams, missing figures, answer diagrams; a model diagram counts as an
   answer diagram), about what it costs, a tick. The total and the balance on top; when the
   balance is below the total, "Your N credits may cover about K of the M questions" (the ticked
   questions in paper order until the credits run out). A question that still has proposals from
   an earlier run is unticked, with Open, so nothing is paid twice. Questions the reading left
   alone are listed with why.
2. **Grouped run** (`run.ts:runOrder`, plan §3): every picture of every ticked question, then every
   missing figure and model diagram (the diagram maker's calls), then every answer drawing, each
   group in paper order. Back-to-back calls of one kind reuse the cached instructions. The
   progress line names the group ("Turning pictures into diagrams: 3 of 4…"); a question opens
   once nothing of it is still being made.
3. **Stop** cuts the call in progress (charged only for what it used): that diagram reads "not
   made yet", like everything after it, never an error. **Continue** makes only what is not made;
   a finished call is never sent again. A fatal error (no credits, the cap) stops the same way,
   with Buy credits and Continue.
4. **Afterwards** one row per question: "2 to review · 1 not drawn · Open"; Accept all without
   problems over the whole paper (one ⌘Z) and Discard the rest. Each question with something to
   review gets a mark on the page, "✦ 2 diagrams to review" (`MakeReviewMark`: screen only, just
   above the question's box at its right, beside the AI-made label, since k-0847; only on a page
   being typed on), which opens its cards; a question's dialog from the paper has
   "← All questions".
5. **Kept for 7 days** (choice 4, `keptProposals.ts`): undecided proposals are kept per paper on
   this computer, outside the file, in IndexedDB `econ-make-diagrams`; closing the dialog or the
   paper keeps them, opening the paper brings them back with their marks. Each question's are
   dropped 7 days after the run that made them; a decided question is not kept. Every Accept checks
   its stamp, so a kept proposal whose part changed since is refused with a note.

## Credits

Estimated per job (`estimate.ts`), and a run priced as one: after an engine's first call its long
instructions come from Gemini's cache, so later calls of that engine are priced warm (`Warm`). An
answer on a partly printed figure is priced as the diagram maker's call. Measured in the live test
(gemini-4-hydrogen): a recreate 12–33, a diagram-maker call 9–39, an answer drawing 5–15. 11 of 18
questions came within ±30% of the estimate; most of the rest cost less than it said. A fatal error (no credits, monthly cap, no key) stops the run; finished proposals
stay, and Continue makes only what is left, never repeating a paid call.

## Draft CHANGELOG line

Added when it ships (it stays out of `CHANGELOG.md` until then, as k-0654's):

```
- **✦ Make diagrams for a question or the whole paper**: one click reads the question with its answers and marking points and makes the diagrams it needs — editable copies of its pictures, a figure the words name but the paper lacks, the answer drawn in red on the figure, and model answer diagrams for "with the aid of a diagram". For the whole paper you first see the list and the cost, and can leave questions out. Each diagram is a proposal you accept, edit or discard; nothing changes before you accept, and the ones you haven't decided on stay on your computer for 7 days.
<!-- zh: **✦ 為一題或整份試卷製作圖表**：一按即可按題目、答案及評分要點製作所需圖表——把圖片轉為可編輯圖表、補回文字提及而試卷欠缺的圖、在圖上以紅色繪製答案，以及為「試以圖解釋」繪製參考答案圖表。為整份試卷製作時，會先顯示清單及所需點數，你可略過個別題目。每個圖表都只是建議，你可接受、編輯或捨棄；接受之前不會有任何改動，未決定的圖表會在你的電腦上保留 7 天。 -->
```

## Steps

1. One question: the reading, the run, the dialog, the ✦ chip verb, ⌘K, offline tests. Done.
2. The whole paper: confirm list, grouped run, Stop and Continue, review marks, proposals kept
   on this computer for 7 days (choice 4). Done (above).
3. The live test set (10 Paper 2 questions, English and the app's own 中文 translations; choice 7),
   then Mentor hold rules for the base and answer calls from the measured calls (choice 5). Done
   (below).
4. Your AI app's two tools (choice 9). Done (below).

## Live test (step 3, 2026-12-07)

Dev Mentor (gemini-4-hydrogen), the dev test account only, 994.88 credits over 81 calls (top-ups
1,500 of the 1,800 allowed). 10 Paper 2 questions from five schools' mock papers, in English and in
中文; **the 中文 copies are the app's own translations** (Fill missing 中文, flash-lite), not a
teacher's, so the 中文 run tests the app reading its own translation. Plus one whole paper as a
batch. The set and its truth live in `/root/mock-corpus/make/k0764` (never in the repo); the
harness is `evals/makeDiagrams.eval.ts` (`scripts/make-diagrams-set.test.ts` builds the set).

What the first run found, and the fixes it led to (all with tests in `realPapers.test.ts`): answers
on empty axes or a lone D that k-0654 could not draw (now drawn whole, above); a missed TSS gain,
output gap, DWL label and a point off LRAS that no check caught (now flagged); a label drawn twice;
blank-axes copies spent for nothing (now skipped); 中文 asks the cues missed (「以…圖」, 「借助/利用/輔以
…圖」, 「以一幅圖」); "As aggregate output…" read as AS (`words.ts:allowedDirs` reads abbreviations
only in capitals). Estimates ran ~80% high cold; now priced warm (above). Mentor hold rules for
`studio.diagram` and `diagram.answer` are on Mentor's development branch.

Not fixed here, seen in the run: the translation turned "diagram" into 「圖書」 once; the importer
misplaced some answers on one paper; Recreate sometimes keeps a stray "$" or "," in an axis title;
diagramGen's `key.missing` note fires on figures that need no key.

## Your AI app (step 4, 2026-12-07)

Two tools for the teacher's own AI app (`docs/design/local-mcp.md`), shaped like the coverage pair,
no credits: `diagram_inputs` (the jobs, each engine's request word for word, the pictures; with
`format`, one engine's instructions and schema) and `add_diagrams` (the replies through the same
engines and checks; a failing item refused with its reasons, the rest written at once in one ⌘Z
with the notice, as u-ql9k chose for the AI app, not kept as proposals). One mechanism serves both
(`fromApp.ts:runFromApp`): the run with a client that answers each engine call with the app's reply
for that job, and records the first request of each format. A job that needs another reply first
comes back under `next` with its request. Proven with Antigravity through the harness (local-mcp.md
→ Try it by hand); not every app passes pictures to the model, and a copy needs one that does.

Found on the way: after a step drawing, the drawn-answer check named the missing labels a second
time (the steps engine already names them); it now names only what the steps engine does not read
(`run.ts:afterSteps`).
