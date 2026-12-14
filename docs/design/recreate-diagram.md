# ✦ Recreate a picture as an editable diagram (k-0670)

The user (u-vf2s): "If there is a PDF import and we know that that is a diagram, … one click on
that picture … to ask AI to recreate the diagram with our app editable version."

No choice here needed the user: each follows k-0654's rules (proposal first, develop builds
only until 1.0.0, failures shown) or the task's own words. Code map: `docs/CODEMAP.md` § diagramRecreate.

## What it does

**Doors.** (1) The figure bar: select a picture on the page → "✦ Recreate as diagram" beside the
position buttons. (2) ⌘K "✦ Recreate a picture as a diagram": a picker of the paper's pictures
(straight to the run when there is one). (3) ✦ AI → Create → "Recreate pictures as diagrams"
(counted), the same picker. Every build since 1.0.0 (k-0859: `RECREATE_AVAILABLE` is `true`; `RELEASE_BUILD` and `MAIN_BUILD`
hid them before, as k-0666), only with the Question studio switch on, never in a read-only paper. Any picture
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
(seed 670, the k-0670 notes (outside the repo)) was taken; the first 13 in that order were sent to
the dev Mentor (Gemini 4 Hydrogen), 12 ran before the credit cap. Judged by eye on the picture
beside its copy (the k-0670 notes (outside the repo)). Spent: 301.54 credits on the test account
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

**Live before/after: not run in k-0670b.** Mentor then held a call's worst case before sending it:
the input as Mentor estimates it plus the whole output allowance, about 81–86 credits for one
recreate call, more than the test account's 63.7, so every call was refused unsent. Since Mentor
development b21df2d (k-0676) the hold is the input estimate plus 512 output tokens, **about 39.6
credits** for a recreate call; the real cost is still what is charged. The 63.7-credit account
can now make one cold call or two cached ones (k-0670c's live run below).
## Round 3: the audit's recommendations and scanned papers (k-0670c, u-v44z)

**What changed** (audit the k-0670 notes (outside the repo), items 1–5 and its bugs):

- **Refused before any call** (`src/diagramRecreate/screen.ts:screenPicture`): a mark or banner
  (a side under 30 pt, or under 60 pt with no words and no figure lines), a lone small box, or
  a small picture holding only page furniture ("Go on to the next page"). The dialog says what it
  found, that nothing was sent, and offers **Try anyway**. On the corpus it refuses 72 of 950
  pictures (7.6%), every one by eye a non-diagram: logos, headers, page-turn arrows, answer boxes,
  a table, clip art. A box larger than 120 pt is sent: it is often the frame round a diagram held
  as an image.
- **Its own prompt** (`src/diagramRecreate/prompt.ts:systemPrompt`): built from the same parts as
  diagramGen's (`src/diagramGen/prompt.ts:PROMPT_PARTS`; diagramGen's prompt is byte for byte as
  before). Dropped: always use a scene, the question figure's rules (Q1 tick numbering, a short
  arrow on each shift), agreeing with an answer key, every key present. About 9% shorter.
- **Compact replies**: only `kind` and the recreate keys are required, so an unused kind's object
  is left out (`parseSpec` defaults every missing key, tested). OpenAI's strict mode still gets the
  all-keys schema. The live reply was 693 characters on one line, 205 output tokens, against
  1,130–2,280 before.
- **Words** (`src/diagramRecreate/check.ts:checkWords`):
  - the importer keeps only words near the figure's own graphics;
  - no label is read out of a sentence ("is a progressive tax <== WRONG" has no label "a");
  - case counts (point a ≠ area A);
  - a label the PDF printed that the copy leaves out is an error;
  - a label only a scan's recognition read is a look ("So", "Do" read back as S0, D0);
  - 中文 words are checked on a 中文 copy.
- **Only Replace and edit** while a copy has anything flagged (red or amber).
- **The audit's bugs:**
  - a refusal on the repair turn is shown beside the failed copy;
  - arrows are kept per shift, and the layout is checked after they go;
  - the estimate counts the repair turn (about one picture in three);
  - a cut-off reply is asked for once more, compact;
  - a question over 4,000 characters keeps its stem and the picture's own part, with the other
    parts cut short. The 38 corpus questions over the limit are long Paper 2 questions, not merged
    ones.
- **Scanned papers:**
  - A scan's recognised words stay with its crop (`readOcrPages` dropped them).
  - Its page goes as context, as a PDF's does.
  - The dialog says when a copy had no words or lines from the file to check against.
  - Crops of a text PDF's small figures are now finer: up to 4× (288 dpi), until the longer side
    reaches 768 px (`src/import/readPdf.ts:cropScale`). Large figures stay at 2× (144 dpi). At
    Gemini's default media resolution a picture costs the same tokens at either size; only a small
    figure's stored bytes grow.
  - A scan's crop is at its recognition's 200 dpi already.
  - The figure's size in points is kept (`ImageBlock.pictureSizePt`) for the screen.

**The sample** (`<mock-corpus>/recreate/k0670c/sample.json`, local only):
- 61 pictures, stratified by kind: 18 supply and demand, 12 AD-AS, 7 tax/graphs, 6 not diagrams,
  5 money market, 4 charts, 3 MC/MR, 3 PPF, 2 Lorenz, 1 flow. 10 of them are scans.
- It includes the 12 from round 1.
- Each has a rubric: whether it is drawable, its lines, labels, point letters, area letters, and
  notes.
- `scripts/recreate-score.test.ts` scores saved replies against it, re-checking them with the
  current code.
- Scans: `scripts/recreate-scan-pages.py` + `scripts/recreate-corpus.test.ts` with
  RECREATE_OCR find 314 drawings on 65 scanned files, 273 with recognised words.

**Offline re-score of the 11 saved round-1 replies** (free):

| | Before (round 1) | Now |
|---|---|---|
| Silent wrong | 0 by status, but the regressive tax's "look" was noise from swallowed text | 0 (it fails for its missing line) |
| Right but flagged | 1 of 8 (money market: names touch) | 1 of 8 (the same) |
| Refused for free | 0 | 2 (blank box, page arrow: about 16 credits saved) |

**Live (dev Mentor at b21df2d, hold ~39.6):**
- **The run.** One call fitted the 63.7 credits: the regressive tax, with its lines and page. It
  cost 31.15 credits for 23,856 input and 205 output tokens. The AI drew the curve and both rays,
  but diagramGen's graph vocabulary cannot give two straight lines from the origin different
  slopes. They land on one spot, a check fails it (red), and it is no longer silent.
- **One false error.** "The picture prints D": an option letter from the options table the import
  took into the crop (audit item 6, the importer's box, not done in this round).
- **The repair turn was refused unsent**: 32.58 was left, under the hold. The account is at 32.58.

**What is left for the top-up** (t-i01e):
- The other 60 pictures of the sample, about 1,400 credits at the round-1 mix (about 1.3 calls a
  picture, a cold call about 31, cached about 10–20). Allow 2,400 at most.
- Each call needs about 40 credits of balance before it starts.
- Run: `EVAL_ONLY=@<ids> RECREATE_DIR=<mock-corpus>/recreate/k0670c … evals/recreate.eval.ts`,
  then `scripts/recreate-score.test.ts` for the three numbers by kind.

## Round 4: the sample run, two check fixes, the importer's boxes (k-0670d, u-zfiz)

**Top-up.** 1,200 credits added to the dev test account through Mentor's own
`ledger.ts:adjustCredits` (one `adjust` entry, note "k-0670 test top-up (u-zfiz)", dev
database only): 32.58 → 1,232.58.

**The run** (dev Mentor at b21df2d, `live2/` beside the sample):
- 58 pictures asked (61, less the one run in round 3 and 2 the screen refuses free), in an
  order that takes the kinds in turn so a cap still covers each one. Capped at 1,150: 51 ran
  for 1,158.70 credits, 7 were not reached (6 supply and demand, 1 AD-AS). The account is at
  73.89.
- 33 pictures took one call (median 15.62 credits, 13.26–30.01); 18 took the repair turn
  (median 34.84 for both calls), and only 5 of those 18 came back fixed. Input about 23.3k
  tokens a call, 61% of it cached; median reply 284 output tokens. No call failed.

**The three numbers** (`scripts/recreate-score.test.ts`, 54 scored: the 51, the round-3 call,
the 2 refused free):

| | With round 3's checks | With this round's |
|---|---|---|
| Silent wrong | 2 of 54 | 1 of 54 |
| Right but flagged | 21 of 38 (55%) | 17 of 38 (45%) |
| Credits per accepted copy | 31.31 | 31.31 |

- **The one silent wrong left** is a Lorenz copy that is right by eye: the scorer counts no
  lines on a Lorenz copy, and its rubric has no line count.
- **By kind:** AD-AS 10 right of 11 (5 flagged); money market 5 of 5 (3 flagged); tax 7 of 7
  (4 flagged); charts 4 of 4 (1 flagged); supply and demand 7 right of 12 run (3 flagged), 5
  wrong but flagged; MC/MR 1 of 3; PPF 0 of 3 (all flagged); the flow figure flagged wrong.
  Not diagrams: 4 of 6 refused or said so, 2 drawn and flagged.
- **What the flags on right copies are now:** layout notes on the copy itself (names
  touching 4, cut off 3, a name away from its curve 2), words the crop took in (marking-table
  words, an option letter), and a few line and label errors the rubric does not count.

**Two check fixes:**
- A typeset prime is a prime: `D’` (U+2019) was never read as a label, so a copy that left
  it out passed silent (`check.ts` `LABEL`).
- Recreate drops diagramGen's `eq.none` ("no equilibrium is marked"). It is about what a new
  question should show; a picture that marks an equilibrium prints its letter, which the word
  check holds the copy to. It was 6 of the 21 flags on right copies, and the only flag on 4.

**The importer's boxes (audit item 6, `pdfLayout.ts:findFigures`):**
- A drawing set in a ruled table touches the cell borders, so the touching graphics took in
  the whole table: a question laid out in cells, a graph above its options table.
- Now such a group is cut back to its drawings, each with only the rules that stay by it
  (within its box widened by a third). It is cut only when the whole box would hold text that
  is no label and no caption (a sentence, an option row).
- On the 950-picture corpus (`scripts/recreate-corpus.test.ts`, before and after), 18 pages
  change:
  - the regressive-tax graph is cut free of its options table;
  - 8 diagrams the import used to drop with their table now come in (AD-AS, money market,
    consumer surplus, three marking-scheme graphs, a growth chart, a tax-payment graph), and
    a photo with its source line;
  - two marking tables that were taken for pictures become smaller ones;
  - a few small new boxes are not diagrams (a page-turn arrow, which the screen refuses;
    clip art in a table; arrows in a table).
- A caption alone never sets it off (a PPF whose long axes hold only "Figure 5" stayed whole).
- **Not fixed:** the four page-tall boxes (one paper whose answer pages are all one table with
  pictures in it) still take the page. The words inside boxes count 14 at 30 or more, as before.
- The saved sample replies were made from the old crops; the new crops were not run live (the
  account is at 73.89).

**Open:**
- Right copies flagged for layout (45%).
- The repair turn: 18 calls for 5 fixes.
- PPF copies, and two rays from the origin with different slopes.
- The page-tall boxes.

## Round 5: PPF and MC/MR causes, needless flags, subscripts (k-0670e, u-cm0p)

**Top-up.** 1,300 credits through `ledger.ts:adjustCredits`, as in round 4 (one `adjust`
entry, note "k-0670 round 4 top-up (u-cm0p)", dev database only): 73.89 → 1,373.89. The run
used 1,193.06; the account is at 180.82.

**The sample** (`k0670e/` beside round 4's): round 4's 61, the same rubrics except three
corrected by eye (the two Lorenz rubrics count 2 curves, as neither draws the line of equality;
the rent ceiling's dashed "Controlled rent" is a level the scorer does not count, so 2 curves and
the printed words), plus 14 PPF and 10 MC/MR pictures from the 950 and 3 pages the round-4 box
fix changed. The importer ran again first, so the rows carry the subscript fix below; boxes are
unchanged, 7 ids moved with round 4's new boxes.

**The live run:** 47 pictures (the 6 PPF and MC/MR, the 24 extras, the 7 round 4 did not reach,
3 box pages, 7 others as a control) in three capped chunks, then the rent and tax pictures again
after the two vocabulary fixes. The other 41 of the 61 keep round 4's replies, checked again
with this round's code (free).

| Round 4's sample (61) | Round 4 | Round 4's replies, this code | This round |
|---|---|---|---|
| Scored | 54 | 54 | 61 |
| Silent wrong | 1 (2%) | 1 (2%) | 1 (2%) |
| Right but flagged | 17 of 38 (45%) | 7 of 41 (17%) | 7 of 48 (15%) |
| Credits per accepted copy | 31.31 | 29.02 | 27.48 |

- **By kind**, right (flagged) before → after: AD-AS 10 (5) → 12 (0); money 5 (3) → 5 (0); tax
  7 (4) → 7 (3); charts 4 (1) → 4 (0); S&D 7 of 12 run (3) → 10 of 18 (2); MC/MR 1 → 3 (0); PPF
  0 → 1 (0); Lorenz 0 → 2 (2: the copies leave off "100" and the file's curves).
- **The silent wrong** is now the scan sketch the rubric calls not drawable (widening took away
  its only flag, a name cut off); round 4's, a Lorenz copy, was the scorer's (it counted none of
  a Lorenz copy's lines).
- **Extras**: PPF 6 right of 14 (2 flagged), 0 silent; MC/MR 7 of 10 (3 flagged), 0 silent.
  The 3 box pages: all right, 2 flagged (words of a note box the crop takes in; long names).
- **The 7 not reached**: 4 right, 3 wrong and flagged (letters a crowded S&D figure prints).

**PPF: why they failed, and what changed**
- The scene printed only the named parts, and blanked numeric ticks too (the copy's own
  intercepts): a tick keeps its number now (`run.ts:copyOfPicture`).
- A CPF subscript the importer lost ("CPF" for CPF_A) failed the label check; `trade: true`
  drew extra CPFs (prompt: true only for a country whose CPF is drawn); a CPF's lettered
  intercepts now print (`trade.ts`).
- Still failing: intercept letters on a dotted terms-of-trade line (A, B), the no-trade
  point's ticks when the model names none (40, 32), a tangent line L, Y0/X0 guides. The
  vocabulary has the parts; the model leaves them unnamed.

**MC/MR: why they failed, and what changed**
- A scene's axes said "Price"/"Quantity" where the picture says "$"/"Q"; a scene printed Pm and
  Qm the picture lacks; a key line ("MR: marginal revenue") was read as labels. All three fixed.
- Two MC curves meeting MR at one point had no stage: `mcPivot` (MC2 rising through where MR
  meets MC; same price and output, a smaller efficient output and deadweight loss).
- A dashed price line across the plot could not be drawn: level style `dashed`, named at its end.

**Needless flags, and wrong copies that passed**
- A copy too narrow for its names takes the first wider width they fit (320–480 px), and the
  dialog says so.
- Silent wrongs the extras showed, now flagged: a number the PDF printed as a tick that the
  copy leaves out (as a missing label); a line the copy draws that the file does not (a look;
  not an arrow's shaft, not a line the picture draws dashed and the copy solid).
- Words: a PDF word set in pieces ("PP" … "FA") counts as printed; a key line in capitals is
  prose; a scan's "160PPFB" is 160 and PPFB; a scan's label without its subscript counts as
  the printed one with it.
- Two rays from the origin lay on one spot; now they take their slopes.

**The importer**: a subscript set right after a kept label goes with it, however far its
small size reaches from the drawing (`SRAS` kept, its `0` lost); in `figureWords` a subscript
joins its base's line and links no lines, so "Md0" over "Md1" stay two words. On the 950,
words change in 74 pictures, boxes in none.

**Open:**
- PPF parts the model leaves unnamed (above); the repair turn rarely fixes them.
- A crop that takes in a note box beside the figure (its words, its border as a line).
- Lorenz copies leave off the axes' numbers.
