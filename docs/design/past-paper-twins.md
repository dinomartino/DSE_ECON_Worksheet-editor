# Twin set: new questions on the same concepts as past-paper questions — plan (k-0983)

Status: **phase 1 built, 2026-12-21** (develop builds only; § 5 → Phase 1 as built). Planned against `develop` at
`3295b236`. The user's ask (u-zz7m):

> During lessons I go through past papers with my students to explain concepts and question types, so asking them
> to redo the same questions is less valuable. Can the econ editor have a mode that creates a worksheet from the
> past-paper questions I select, but uses AI to change each one into a NEW question that teaches exactly the same
> concept behind it? Maybe an extra tab under AI Studio, instead of the right sidebar.

## Decisions

| # | Decision | By |
|---|---|---|
| 1 | **Approach B:** the AI is sent the questions the teacher picks. § Why not A records the option that was dropped. | u-jwwy |
| 2 | **The whole question ships:** every part, stimulus, table, data and option (and the answer or scheme when Answers is on); diagrams and pictures as images where the AI can take them (§ 3). This is the shipping approach, not a trial setting. | u-49it |
| 3 | **HKEAA licence risk acknowledged by the user, u-49it, 2026-12-21.** Not an open question and not a blocker. No in-app warning pop-up: the Set up step already lists what is sent, as the studio's form does. | u-49it |
| 4 | **§ 8 answered as recommended:** the name is **Twin set 變式題**; the set **stops at Set up** to show the concept cards, with a **"Write straight away next time"** tick; **1 twin** per question by default; **answers on** by default; the **"Twin of …" line yes, but later** (phase 4, not now); the phase 1 live run may spend **up to 150 Mentor dev credits**. | u-khma |

It takes E7 (`docs/design/ai-pattern-questions.md`, "Write one like this", one question at a time, not built) from one
question to a whole set. It uses what the Question studio already has (`docs/design/question-studio.md`): the reference
picker, step 1's key point and concept read, the MC writer with its checks and blind solve, the LQ draft engine,
diagrams, and the near-copy check.

Mock screens (desktop, 1440×900, questions invented for the mocks): `Outbox/k-0983/1-pick.png`, `2-setup.png`,
`3-review.png`, with their HTML beside them.

## Words

- **Original:** a question the teacher picked: from the Past paper bank, from their own papers (imported or
  written; the studio's "My questions"), or from the open paper.
- **Twin:** a new question that tests the same concept as one original, in a new context with new numbers and new
  words. Never "the same question with the numbers changed".
- **Twin set:** the new tab, and the worksheet it builds. 中文 **變式題** (Decisions 4).
- **Concept card:** what a twin must keep, read from its original before writing (§ Same concept).

## 1. The teacher's flow

A new tab in the Question studio's header, beside today's chat: **Chat 對話 | Twin set 變式題**. It is a full
screen, not the editor's right sidebar (the user's word). Three steps, one screen each, with a step line in the
header. Going back keeps everything.

### Step 1 · Pick questions (`1-pick.png`)

- **Where from:** Past papers · My questions · This paper (when the studio was opened from a paper). The same lists
  the reference picker uses today (`src/components/studio/ReferencePicker.tsx`, `src/components/studio/myQuestions.ts`),
  switched to **tick many** instead of "use one".
- **How:** By topic (the bank's topic tree, MC | LQ) or **By paper**: a paper, then its questions in order, with
  **Whole paper** to tick every question at once. An imported paper is a "My questions" paper, so "the 2019 mock I
  imported" is one tick.
- **Your set** (right column): every pick in order, with its kind, marks and topic; drag to reorder; ✕ to drop. MC
  and LQ can be mixed. The new worksheet keeps this order.
- Labels like "2019 Mock P1 Q3" are shown to the teacher only. They never reach the AI (§ 3).
- Limit: 40 originals a set (a Paper 1 is 45 MC; a bigger set splits into two runs). The limit is a number to tune.

### Step 2 · Set up (`2-setup.png`)

Options, all remembered between runs (local setting, not in any document):

| Option | Choices | Default |
|---|---|---|
| Twins per question | 1 · 2 · 3 | 1 |
| Same type | MC stays MC, LQ stays LQ | on (off is not offered in phase 1) |
| Same marks for every part | on / off | on |
| A diagram where the original has one | on / off | on |
| MC: the same trap behind each wrong option | on / off | on |
| MC: move the answer letter | on / off | on (the set's letters are balanced, as the studio's batch lint does) |
| Language | as each original · English · 中文 · both | as each original |
| Answers | MC answer + short explanation; LQ marking scheme | both on |
| Put the twins in | a new worksheet (name prefilled) · the open paper, at the end | new worksheet |

Phase 1 shows only the Keep switches (diagram, traps), the language (English · 中文 · both, starting in Settings →
Language → Papers) and the new worksheet's name: 1 twin a question, MC only and a new worksheet are fixed; "as each
original", 2–3 twins and the open paper are phase 3; the answer letter is the writer's, as in the studio.

The right side lists one **concept card** per original (§ 2), read by the AI as soon as the teacher reaches this
step (one request per 8 originals, at most 6 pictures a request). The set stops here to show them (Decisions 4)
unless **Write straight away next time** is ticked. The teacher can change any line and add **what they said in class**
(optional; the most useful thing a teacher can give). The footer shows what will be written ("12 questions → 12
twins · 3 with diagrams · English"), the **estimate** in credits (§ 4) and **✦ Write 12 twins**. The "Sends …"
lines say exactly what goes to the AI, as the studio's form does today (`src/questionStudio/brief.ts:sentSummary`).

### Step 3 · Review and build (`3-review.png`)

- Twins arrive one by one (two requests at a time); the left column lists each with its state: writing, drawing the
  diagram…, Checked, Look, Failed (too close / shape), Accepted.
- The main pane shows **the original beside its twin**, both as they print, with the check chips (§ 2) and
  **Accept · Reject · Another**. "Another" writes that one again, the rest stay.
- A failed twin is never offered as if it were fine: it shows why (too close to the original; wrong number of
  marks; no diagram) and **Try again**. Failures don't stop the set.
- **Stop** keeps what is written.
- **Build worksheet (n)** makes the worksheet from the accepted twins in the set's order (or inserts them at the end of
  the open paper): numbering and marks derived as always; answer key / marking scheme included; each twin carries the
  studio's **AI-made** label until the teacher ticks Checked (`Question.aiMade`, question-studio decision 5); tagged
  with its concept card's key point, so coverage counts it. One commit, one Undo when inserting into a paper.
- Phase 3: the run is kept like a chat (Chats ▾ lists twin sets too), so a teacher can come back, accept more, and
  build again. In phase 1 a set lives in memory until the app closes or **New set**.

## 2. What "same concept" means, and how it is kept

A twin keeps the **concept card** of its original and changes everything else (context, figures, wording, answer
letter).

### The concept card

Read once per original, before writing. Two halves:

| Field | Read by | From |
|---|---|---|
| Kind (MC / LQ), MC shape (plain / combination "(1) and (2) only"), option count | this computer | the question's type and blocks |
| Marks per part | this computer | the question |
| Command words per part (state, explain, with the aid of a diagram, compare, discuss…; 列出, 解釋, 試以圖解說明…) and the skill band (Know · Apply · Evaluate) | this computer | a bilingual word list (E7's `pattern.ts` idea) |
| Stimulus (none, text, table, figure, data) and diagram kind (supply–demand with a tax, PPF, Lorenz…) | this computer | the blocks and the diagram's kind |
| Key point (EDB code, e.g. C(iv)) | the AI, checked against the bank's own tag when there is one | step 1's pick (`src/questionStudio/pick.ts`) |
| **Concept**: the one thing the question makes a student tell apart ("a movement along the demand curve from a shift of it") | the AI | step 1 already returns this (k-0554, `src/questionStudio/concept.ts`) |
| MC: **the trap behind each wrong option** ("income rises: a shift, mistaken for a movement") | the AI | new field in the same read |
| LQ: what each part asks for, in one line a part | the AI | new field in the same read |
| **Your note**: what the teacher said in class | the teacher | step 2 |

The local half is exact and free; the AI half is what makes a twin a twin, so the teacher sees it and can correct it
before anything is written. It is one request for up to 10 originals (the read the studio already makes, with the
originals batched), on the main model.

### Writing

- **MC:** the studio's writer (`src/questionStudio/run.ts`) with one original as the example, the concept card as the
  brief, and a new instruction: *write a new question that tests exactly this concept card; the original is shown so
  you see the concept; do not reuse its scenario, its numbers, its wording or its figure.* Then the studio's
  checks and blind solve, as today.
- **LQ:** the LQ draft engine (`src/lqDraft/run.ts:draftLongQuestion`) with the original as the example and the card's
  parts and marks fixed; marking scheme when Answers is on.
- **Diagrams:** the studio's diagram path (`studio.diagram`: the AI plans, the code draws), never model coordinates.
  A diagram kind the scenes don't cover yet is written with an empty diagram area and a "draw this" note, as E7 says.
- **Several twins of one original** (2 or 3) are written in one request and must differ from each other too.

### Checks after writing

Local and free unless marked. **Hard** = the twin is never offered; the teacher sees why and can Try again.

| Check | What | Hard? |
|---|---|---|
| Near-copy vs the original | `src/questionStudio/nearCopy.ts:checkNearCopy` with the original **in** the comparison (strict mode leaves its pick out; twins do not). 6-word / 8-character runs, numbers read as `#` (so new numbers alone don't pass), 30% limit (`NEAR_COPY_LIMIT`) to start | yes |
| Near-copy vs the rest | the same check against the bank, the teacher's own questions and the set's other twins (a memorised other past question, or two twins alike) | yes |
| Same kind and shape | MC stays MC with 4 options, combination stays combination, LQ keeps its parts | yes |
| Same marks | per part, when the option is on | yes |
| A diagram | present when the original had one and the option is on | yes (else the empty area) |
| Same key point | the twin's key point (the writer states it; one Flash-Lite / Jev `tag` call in phase 2 for a second opinion) equals the card's | Look |
| Command words | the same list per part, by the local word list | Look |
| Trap per option | the writer labels each wrong option with the card's trap it uses; local compare | Look |
| Answer | the blind solve (MC, a fresh request, as today) | Look |
| New context | `src/components/studio/chat/whatChanged.ts` says the scenario or every number is unchanged | Look |
| Studio's own | numbers EN = 中文, EDB terms, NOT-required terms, item lint | Look |

## 3. What is sent: the whole question (decisions 1–2)

**Sent**, per original, to DSEcon Mentor's hosted AI (or the teacher's own key, as for the rest of the studio), the
**whole question** as the teacher picked it:

- **Words:** the stimulus or passage, the stem, every part and sub-part with its marks, statements, options, and
  data, in each language the original has.
- **Tables** row by row, one line a row with cells split by "|" (as the studio shows an example's table today,
  `src/questionStudio/source.ts:tableLines`; the LQ engine keeps a part's table rows the same way), never flattened
  into a sentence.
- **Diagrams and pictures as images** where the AI can take them: Mentor's hosted AI does, as it does for the
  studio's references today (`src/questionStudio/brief.ts:sentFigures`). Each image says where it sits ("stem",
  "part (b)", "option A"). A diagram the editor drew goes as its rendered picture. On an own-key model without
  images, the request says a picture was not shown (`figureNotShown`, as today) and the twin's checks say so too.
  One request carries a limited number of images (earlier originals first), so a set is split into requests by
  picture count as well as by question count.
- **Answer:** the MC key and explanation; the LQ marking scheme when Answers is on (so the twin's scheme matches the
  original's marking points).
- The original's concept card and the teacher's note.

**Never sent:** a year, paper, question number, source tag, file or worksheet name, school, or anything else from the
label. The same guard as the studio's (`src/questionStudio/brief.ts:briefPayload` and its test, which fails on any key
outside the allowed list or a label reaching the request), plus a test that feeds originals with real-looking labels
("2019 Mock P1 Q3", "HKDSE 2015 Paper 1 Q1") and fails if any of their words reach a request.

**Where the words come from:** only from this computer: a Past paper bank topic already downloaded and kept there, the
teacher's own saved papers (imported or written), or the open paper. **Econ Studio itself still ships no HKEAA text**:
nothing in the app or this repo, and every test fixture is invented.

### Why not A

A (send only a locally read pattern, no words) was E7's rule. It cannot read the trap behind each wrong option or
the precise concept without someone reading the question, and those two are what make a twin teach the same thing.
Teachers would have to type both for every question. The studio already sends a picked bank question's words
(decision 1c), so B is consistent with what ships.

## 4. Cost

Hosted AI: 100 credits = HK$1 of Google's list price (`DSE_Mentor/docs/HOSTED_AI.md` § 3). Figures are from live calls
on Mentor dev where we have them (k-0537 studio worksheet, k-0577 diagrams, k-0827 / k-0971 LQ, k-0981 bench), so
they are ranges, not quotes. Phase 1's live run measures the real numbers, and the screen shows a per-run estimate
first and "Used n credits" after (`src/ai/spent.ts`).

| Piece | Credits (Hydrogen) |
|---|---|
| Concept cards, 10 originals (one batched read) | ≈ 5–8 |
| MC twin, one language: write + checks + blind solve | ≈ 8–13 |
| … both languages | ≈ 11–18 |
| LQ twin, 2–4 parts, with marking scheme | ≈ 12–25 |
| A diagram (MC or LQ) | + ≈ 20–25 (measured 8.8–39.5) |
| A rewrite after a failed check (at most one per twin) | + ≈ one write |

**Measured, phase 1 live run (2026-12-21, Mentor dev, Gemini 4 Hydrogen, 8 invented MC originals, English, no
diagrams; `evals/twinSet.eval.ts`, out `Outbox/k-0983/live/summary.json`; two sittings, after a 150-credit dev top-up,
u-mrmp):** 168.20 credits in all.

- **Concept cards:** 8 in one request, **28.55 credits (≈ 3.6 a question**; the syllabus list sent with the read is most
  of it). 8/8 key points and concept lines right, 24/24 traps match their wrong option (read by the agent against
  each original, not yet by a teacher).
- **Twins:** 8 written, **6 Checked, 2 Look, 0 failed**; every one kept its concept (the blind solve on topic and agreeing
  with the key in all 8). Near-copy against the original 0–27% (mean 8.1%, limit 30%; the closest, a unit-tax
  question at 27%, keeps the original's option shapes). One rewrite in 8. The two Looks: an item-lint wording point,
  and a combination option written "(1), (2) and (3) only".
- **Credits per twin: 12.5–31.4, mean 17.5** (15.5 without a rewrite; the rewrite one 31.4 = write 16.6 + rewrite 11.3 +
  solve 3.5).
- The screen's own estimate (`twinSetJob`) is on the safe side: ≈ 39 a twin, ≈ 23 for 8 cards (cards measured 20%
  higher).
- So a **20-MC set, no diagrams, one language ≈ 20 × 17.5 + 20 × 3.6 ≈ 420 credits ≈ HK$4.2**, not the 300 planned.
  Cheaper ideas for phase 2: send the cards only the topic's key points (not the whole syllabus), and write several
  twins per request as the studio's batches do.

**Planned (before the live run), per worksheet, one twin each, one language:**

- **20 MC, 4 with diagrams** (a Paper 1 section): 20 × ≈ 10 + 4 × ≈ 22 + ≈ 12 read ≈ **300 credits ≈ HK$3**
  (both languages ≈ 380). A HK$50 top-up (4,150 credits) is about 13 such sets.
- **8 LQ, 3 with diagrams** (a Paper 2 section): 8 × ≈ 18 + 3 × ≈ 22 + ≈ 6 ≈ **215 credits**.
- **Twins ×2** roughly doubles the write part (the read is shared).

**Model.** The editor never names a model; Mentor picks by job. Twins reuse the studio's job tags (`studio.pick` for
the cards, `studio.write` (the LQ engine uses it too), `studio.solve`, `studio.diagram`), so they run on the main model
and Mentor's measured holds apply, with no Mentor change. Today that is **Gemini 4 Hydrogen**. k-0981 (2026-12-21)
found **Gemini Helium** at the same price per token, level or slightly better in quality, and **8–18% fewer credits**
on most jobs (it thinks less). If the user switches the main model, twins get it with no editor change, and the
numbers above fall by about that much; the diagram jobs were not in that test. Flash-Lite is not used for writing (it
misread turns and missed defects in k-0539); it may do the key-point second opinion (`tag`) in phase 2.

## 5. Phases (smallest useful first)

Each phase is a branch from `develop`, merged on tests, with a CHANGELOG line in English and 中文. Twin set is shown
in **develop builds only** (the switch `src/questionStudio/trial.ts` and `src/platform/buildChannel.ts` already give the trial kit) until phase 1's live run passes and the
user says it ships.

1. **MC twins into a new worksheet.** The tab; Pick (Past papers + My questions, by topic and by paper, Whole paper);
   Set up with concept cards (MC traps), 1 twin, the language of each original; Review with side by side, checks,
   Accept / Reject / Another; Build a new worksheet with the answer key. MC diagrams through the existing path.
   New engine module `src/twins/` (pure over deps like `src/questionStudio/`): card, run (two at a time, a failure
   stays with its original), checks, build (through `src/questionStudio/insert.ts:studioBuilds`).
   Then one live run on Mentor dev (about 20 invented originals; budget asked of the user first).
2. **LQ twins** with marking schemes and diagrams; the key-point second opinion.
3. **More options:** 2–3 twins a question, both languages, **insert into the open paper**, This paper as a source,
   saved twin sets in Chats ▾.
4. **Optional, on the user's word:** a teacher-only line in the Teacher version / answer key, "Twin of 2019 Mock P1
   Q3", so the lesson can point back to the original (question 5 below). This would be a new optional question
   field: in `KNOWN_KEYS`, in `contentKey`'s ignored list, kept on this computer, never sent.

No schema change in phases 1–3: twins are ordinary questions with the existing `aiMade` label and topic tags.

### Phase 1 as built (k-0983, u-khma)

- **Engine** `src/twins/`: `card.ts` (concept cards: one batched read, feature `studio.pick`, the whole question with
  its pictures, the bank's tag as `filedUnder`; a reply missing a card gives a computer card on the question's own key
  point), `run.ts` (`twinRequest` → the studio's `writeDrafts` in a new **twin** reference mode, two at a time;
  `twinFindings`, `twinVerdict`, `twinSetJob` for the estimate), `settings.ts` (the remembered choices), `build.ts`
  (the worksheet's printed name). The studio's engine gained the twin mode (`src/questionStudio/brief.ts`,
  `prompt.ts:TWIN_RULE`): the original is the one example and is **not** exempt from the near-copy check (strict
  mode's pick is); `twinTraps` sends the card's traps; nothing else changes for other requests.
- **Screen** `src/components/studio/twins/`: the Chat | Twin set switch in the studio's header (develop builds only,
  `trialKitAvailable`), Pick through the reference picker in a new pick-many mode (Add all shown, Done), Set up,
  Review with the original beside its twin, Build through the studio's own delivery (`deliver.ts:buildsOf`,
  `insertIntoOpenPaper`).
- **Checks as built:** the studio's checks as hard/Look as today; the twin's own two (a lost diagram, a changed plain /
  combination format) are **Look** with a line saying so, not hard: the twin is still usable and the teacher can add
  a diagram or ask for Another. A diagram is asked for only where the original has one.
- **Not in phase 1:** LQ, Whole paper / This paper as sources, the same-marks and command-word checks (MC has 1 mark
  and no command words), the key-point second opinion, saved sets.

## 6. Test plan

One test file per module (the repo's rule); fixtures invented, never HKEAA text.

- **What is sent** (`src/twins/` brief test): the whole question arrives (every part with its marks, stimulus, each
  table's rows, options, key, scheme when on, both languages); each picture is attached with its place, or marked
  not shown on a model without images; the image limit splits a set across requests; only allowed keys; no label
  word reaches any request (years, "Paper", "Q3", source tags, file and school names, in English and 中文).
- **Concept card:** local half from fixed questions (marks, command words EN/中文, combination shape, stimulus,
  diagram kind); the AI half parsed and capped like `conceptOf`; a reply missing a trap leaves that row empty, never
  invented.
- **Checks:** a twin that copies the original fails; one with only the numbers changed fails (numbers read as `#`);
  wrong marks, lost diagram, lost combination shape fail; a different key point is Look.
- **Run:** one failure doesn't stop the set; Stop keeps finished twins; at most one rewrite per twin; two at a time.
- **Build:** a worksheet from accepted twins in the set's order; marks and numbering derived; saves, reloads and
  exports to `.docx` unchanged (round trip); `src/model/backwardCompat.test.ts` untouched.
- **Interface:** every string in the studio's catalogue in English and 中文 (`src/i18n/` guards).
- **Browser:** a verify script with a stand-in relay (no credits), screenshots at 1440×900, 1366×768 and 1024×700
  in English and 中文; `npm run samples` to prove the built worksheet exports.
- **Live:** phase 1 and 2 each one run on Mentor dev with a credit budget the user sets: concept-card accuracy
  (teacher-scored), twins that keep the concept, near-copy rate, blind-solve agreement, credits per twin.

## 7. Risks

- **Licence:** the HKEAA school licence says its papers may not be used with AI tools; the user acknowledged this
  risk (Decisions 3, u-49it, 2026-12-21). Not legal advice.
- **Too close or too far.** A twin can drift into a near copy (caught, hard) or into a different concept (caught only
  as Look). The concept card the teacher sees first, and the side by side, are the guard; the live run measures it.
- **A memorised past question** can come back; the near-copy check only sees questions on this computer (the bank's
  downloaded topics, the teacher's papers).
- **Diagrams:** many kinds aren't covered by the scenes yet (k-0583: 15 of 34 supported); those twins get an empty
  diagram area.
- **Cost surprise and time:** a 40-question set is ≈ 600 credits and several minutes; the estimate shows first, the
  run streams, Stop keeps what is done.
- **Wrong card:** a bad AI read makes a good-looking twin of the wrong idea. The card is short on purpose so the
  teacher can scan it in seconds.

## 8. Questions for the user: answered

All six answered as recommended (u-khma, 2026-12-21; Decisions 4): **Twin set 變式題**; stop at Set up to show the
cards, with a "Write straight away next time" tick; 1 twin a question; answers on; the "Twin of …" line yes, in
phase 4; up to 150 Mentor dev credits for the phase 1 live run.
