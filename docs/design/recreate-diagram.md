# ✦ Recreate a picture as an editable diagram (k-0670)

The user (u-vf2s): "If there is a PDF import and we know that that is a diagram, … one click on
that picture … to ask AI to recreate the diagram with our app editable version."

No choice here needed the user: each follows k-0654's rules (proposal first, develop builds
only, failures shown) or the task's own words. Code map: `docs/CODEMAP.md` § diagramRecreate.

## What it does

**Doors.** (1) The figure bar: select a picture on the page → "✦ Recreate as diagram" beside the
position buttons. (2) ⌘K "✦ Recreate a picture as a diagram": a picker of the paper's pictures
(straight to the run when there is one). (3) ✦ AI → Create → "Recreate pictures as diagrams"
(counted), the same picker. Only in a develop build (`RELEASE_BUILD` and `MAIN_BUILD` hide them,
as k-0666), only with the Question studio switch on, never in a read-only paper. Any picture
that is a block of its own in a stem, a part, an option, an answer or a stimulus; not one inside
a figure row or a grid of figures (those keep one kind).

**What the AI gets.** The picture (attached, as the studio sends a reference picture), the words
the PDF printed inside the picture's box (`ImageBlock.pictureWords`, new: the importer used to
drop them as part of the picture; a scan or a Word picture has none), and the question it sits
in (stem, statements, options, parts) as context. The system prompt is diagramGen's own (its
whole vocabulary, economics and label rules) plus a RECREATE section: copy this figure, add
nothing, leave nothing out, trust the file's words, say plainly when it cannot be drawn.

**What it returns.** diagramGen's spec (kind `curves` / `scene` / `template` / `chart` / `flow` /
`lorenz`; names, never coordinates), plus `seen` (every label and word on the picture as read),
`drawable` (`yes`, or `photo`, `table`, `text`, `notEconomics`, `notSupported`), `arrows`
(whether the picture draws any: code adds one to every shift otherwise) and `what` (a few words
in both languages).

**How code checks it.** diagramGen's drawing checks (it compiles, curves meet where points are
named, nothing on one spot, names by their curves, nothing cut off: `evaluateSpec` with no
question words, because its question checks take the words as the truth and drop letters the
words never name, where here the picture is the truth), then the picture's words
(`check.ts:checkWords`):
- a label the model read on the picture that the copy does not print → **fails** (one repair turn);
- a label only the PDF's words have → look ("check whether the picture shows it");
- a label the copy prints that the picture does not → look;
- an axis or category word the copy does not print → look (English copies only).

**Accept.** "Replace the picture" is one commit: the diagram goes where the picture was, at its
width and alignment; the picture is kept whole in `DiagramBlock.fromPicture` (never printed) and
the diagram's figure bar shows "Restore picture" (one commit back; ⌘Z works too). "Replace and
edit" opens the diagram editor on it. A copy that still fails a check can only be replaced and
edited, never replaced silently; the failure is shown in red. Discard changes nothing. The
picture changed while the AI worked → nothing written, said so. A copy that would raise the file
past what released builds read (> 3) says so first.

**Not drawn.** A picture that is not a diagram (a photo, a table or box of text drawn as a
picture, a page-turn arrow, a blank box) or a diagram the vocabulary cannot draw faithfully
(a dual-axis chart, cost-curve families) gets no proposal: the dialog says what it is and that it
stays a picture.

**Stored data.** Two optional fields nested in blocks (no `KNOWN_KEYS`, no schema bump):
`ImageBlock.pictureWords` and `DiagramBlock.fromPicture`. An older build ignores both; the
diagram prints either way. The anonymised copy scrambles `pictureWords`
(`src/feedback/anonymise.ts`).

## Credits

One call: ~23k tokens in (the diagram prompt ~13k, its schema, the question, the picture) and
~1k out with Gemini's thinking. Measured on the live run: **37 credits cold, 8–21 with the prompt
cached** (Gemini caches the fixed prompt for a few minutes), and about twice that when the
repair turn runs (3 of the 12 pictures). The estimate shown before a run (`prompt.ts:recreateJob`)
is the cold price, about 35.

## Evaluation (live, 2026-12-02)

`scripts/recreate-corpus.test.ts` imported every PDF in the local mock-paper corpus: **950
pictures in 150 files** (932 croppable; 678 with words from the PDF). A fixed random sample of 36
(seed 670, `Outbox/k-0670/eval/sample.txt`) was taken; the first 13 in that order were sent to
the dev Mentor (Gemini 4 Hydrogen), 12 ran before the credit cap. Judged by eye on the picture
beside its copy (`Outbox/k-0670/eval/*-sheet.png`). Spent: 301.54 credits on the test account
(≈ HK$3); 63.7 left there.

| Kind | Sent | Right | Needs editing, and said so | Wrong, not flagged |
|---|---|---|---|---|
| Supply and demand | 3 | 1 (3×3 grid of S and D, lettered points) | 2 (tax with gain/loss areas: T missing, red · lettered corners a/c on the axes: can't be drawn, red) | 0 |
| Money market | 3 | 2 (Ms/Md shift with A, B · M₁ → M₂) | 1 (three Ms, three Md, five letters: names crowd, amber) | 0 |
| Plain graphs (tax schedules) | 2 | 1 (flat tax line) | 0 | 1 (regressive tax curve drawn, the two rays from the origin left out) |
| Data charts | 2 | 2 (CPI line chart, values right · dual-axis chart: refused as not supported) | 0 | 0 |
| Not a diagram | 2 | 2 (blank box, "Go on to the next page" arrow: refused) | 0 | 0 |
| **All** | **12** | **8** | **3** | **1** |

Fixed after the first runs: diagramGen's question checks (tick order Q₁ < Q₂, "the question sets a
quota", corner letters the words never name) failed faithful copies → only drawing checks now;
three copies had shift arrows their pictures lacked → `arrows` (re-run: gone); labels were named
in upper case ("A, E, C" for a, e, c) → named as printed.

Open: an unlabelled line the copy leaves out is not caught (nothing to read it by); points where
a curve meets an axis can't be drawn (k-0600 noted the same); dual-axis charts; the sample is
small (the test account ran out), so the rates above are a first read, not a measure.
