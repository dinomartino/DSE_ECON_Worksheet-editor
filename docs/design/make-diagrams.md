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
shifted answer curve moves the way the answer says, red). A diagram that fails a check is still
shown, in red, and can only be accepted with the editor open (as Recreate).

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
   review gets a mark on the page, "✦ 2 diagrams to review" (`MakeReviewMark`: screen only, absolute,
   only on a page being typed on), which opens its cards; a question's dialog from the paper has
   "← All questions".
5. **Kept for 7 days** (choice 4, `keptProposals.ts`): undecided proposals are kept per paper on
   this computer, outside the file, in IndexedDB `econ-make-diagrams`; closing the dialog or the
   paper keeps them, opening the paper brings them back with their marks. Each question's are
   dropped 7 days after the run that made them; a decided question is not kept. Every Accept checks
   its stamp, so a kept proposal whose part changed since is refused with a note.

## Credits

Estimated per job at its engine's cold price (`estimate.ts`). Measured before (dev Mentor): a
recreate ~37 cold / 8–21 cached, a diagram-maker call 31–38 cold / 11–15 cached, an answer
drawing 7–11. A fatal error (no credits, monthly cap, no key) stops the run; finished proposals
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
   then Mentor hold rules for the base and answer calls from the measured calls (choice 5).
4. Your AI app's two tools (choice 9).
