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
and the estimate before the click) and ⌘K for the selected question. The whole paper is greyed in
step 1 ("pick a question first").

## Credits

Estimated per job at its engine's cold price (`estimate.ts`). Measured before (dev Mentor): a
recreate ~37 cold / 8–21 cached, a diagram-maker call 31–38 cold / 11–15 cached, an answer
drawing 7–11. A fatal error (no credits, monthly cap, no key) stops the run; finished proposals
stay, and Continue makes only what is left, never repeating a paid call.

## Draft CHANGELOG line

Added when it ships (it stays out of `CHANGELOG.md` until then, as k-0654's):

```
- **✦ Make diagrams for this question**: one click reads the question with its answers and marking points and makes the diagrams it needs — editable copies of its pictures, a figure the words name but the paper lacks, the answer drawn in red on the figure, and model answer diagrams for "with the aid of a diagram". Each is a proposal you accept, edit or discard; nothing changes before you accept.
<!-- zh: **✦ 為此題製作圖表**：一按即可按題目、答案及評分要點製作所需圖表——把圖片轉為可編輯圖表、補回文字提及而試卷欠缺的圖、在圖上以紅色繪製答案，以及為「試以圖解釋」繪製參考答案圖表。每個圖表都只是建議，你可接受、編輯或捨棄；接受之前不會有任何改動。 -->
```

## Steps

1. One question (this note): the reading, the run, the dialog, the ✦ chip verb, ⌘K, offline tests.
2. The whole paper: confirm list, grouped run, Stop and Continue, review marks, proposals kept
   on this computer for 7 days (choice 4).
3. The live test set (10 Paper 2 questions, English and the app's own 中文 translations; choice 7),
   then Mentor hold rules for the base and answer calls from the measured calls (choice 5).
4. Your AI app's two tools (choice 9).
