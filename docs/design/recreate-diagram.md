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

## The PDF's lines and the whole page (k-0670b, u-p70i)

**Lines.** The importer keeps the stroked lines a text PDF draws inside each picture
(`ImageBlock.pictureLines`, from `src/import/pdfLayout.ts:figureLines`; a long, narrow filled
shape counts as a line, since Word fills its arrows). `src/diagramRecreate/lines.ts:readFigure`
reads them, and the copy's SVG, the same way. It works in four steps:

- **Join first.** Pieces of one line are merged: collinear pieces, and curves that carry on end to
  end.
- **Set aside what isn't a line.** Ticks, arrowheads and dots, dashed guides and solid guides (from
  an axis to a point on a line), boxes and what is inside them (hatching, a text box), and short
  pieces such as a shift arrow's shaft.
- **Find the axes.** They are an upright and a level line meeting at a corner. A frame's or a
  table's corner is not taken for axes.
- **Compare counts and direction, not geometry.** Each line is rising, falling, level or upright;
  a line from the origin must be copied from the origin. Where a line sits only breaks ties.

Without axes among the lines (a bitmap under a few drawn lines), only slanted lines are compared.
`src/diagramRecreate/check.ts:checkLines` makes a picture line with no match an error, and the
model gets the one repair turn. The dialog always says whether the lines were checked, and if not,
why:
- no lines from a PDF (a scan, a pasted picture, an older import);
- the PDF holds the figure as an image;
- the copy is a chart, pie or flow chart.

The model also gets the lines before it draws (`linesSummary`, payload `pictureLines`).

**Whole page.** At import the page a picture was cut from is kept small: the longer side 1,024 px,
JPEG at 70, about 85 KB (`src/import/pagePicture.ts`). It goes to IndexedDB `econ-page-pictures`
(`src/components/diagramRecreate/pagePictures.ts`, kept 120 days), never into the document, and
the picture holds its key (`ImageBlock.pagePicture`). Recreate sends it as a second picture,
"context only: recreate only the cropped figure". A page no longer kept is not sent, and the
dialog says so.

**Measured without credits** (`scripts/recreate-lines.test.ts` on the 12 saved results above):

- **The one unflagged miss is caught.** The regressive-tax picture's axes and curve are a bitmap
  in the PDF and its two rays are drawn lines. The copy has one rising line where the PDF draws
  two, so it is now an error.
- **No correct copy wrongly fails.** Of the five right copies, two were checked and pass (money
  market, the 3×3 grid). Three were not checked: two figures are images inside their PDF, and one
  is a data chart.
- **The flagged copies:**
  - Tax with gain/loss: its lines pass.
  - Money market: its lines pass.
  - The lettered-corner S&D was already red, and gets a second, true error: its supply does not
    start at the origin.

**Across the corpus** (950 pictures the importer keeps): 575 have lines to check, 513 with axes
found among the lines and 62 with slanted lines only. 375 have none, mostly bitmaps inside the
PDF, tables and photos. The median is 3 lines a picture.

**Cost.**
- **The page** is one more picture: Gemini's budget is about 1,100 input tokens a picture
  (`IMAGE_TOKENS`), about 1.3 credits a call uncached.
- **The line summary** adds about 100–300 tokens, under 0.4 credits.
- **A call** was about 23k tokens before. Expect about 24.5k: about 39 credits cold, 10–23 cached.
- **A 50-picture run** at the last run's mix (about 1.3 calls a picture, some cached) would cost
  roughly 1,300–2,000 credits (HK$13–20). Not run.

**Live before/after: not run.** Mentor holds a call's worst case before sending it: input as
Mentor estimates it, plus the whole output allowance (3,500 + 4,096 thinking tokens). For one
recreate call that is about 82 credits, or 86 with the page. The test account has 63.7, so every
call is refused with "not enough credits" before reaching the AI, with or without this change.
Nothing was spent. The same holds for a teacher with fewer than about 85 credits, although a call
then charges 8–40.
