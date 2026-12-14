# ✦ Draw the answer on the diagram (k-0654)

The plan, with the conflicts it avoids, is the k-0654 notes (outside the repo) (outside the repo). The user
took every pick ("all picks go", u-wcy1). Code map: `docs/CODEMAP.md` § diagramAnswer.

## What it does

A part's answer says what to draw ("D shifts to D₁", "indicate the new equilibrium", "shade
the tax revenue"). The model reads the diagram in words and the answer (sentences `a1…`,
marking points `m1…`) and returns **steps by name** (`shift`, `meet`, `line`, `shade`,
`bracket`, `change`, `label`). Code draws each step with the hand tools' own rules, checks it,
and shows a proposal; nothing changes until the teacher accepts. Accept writes ordinary
`answer: true` elements, the red layer "Draw answer" already makes: no new stored field, no
schema change.

## The picks (u-wcy1)

| # | Pick | Built as |
|---|---|---|
| 1a | Both doors | Diagram editor's Draw panel (`DrawFromAnswerButton`, beside Draw answer) and the right panel under a part's Answer (`DrawOnDiagramButton`) |
| 2a | Add only what is missing | `apply.ts`: a step whose result the diagram already shows is `already`; nothing existing is moved, renamed, re-anchored or removed. **Switching to 2c later** ("Replace my drawing"): add a mode to `planFor…` that bases the proposal on `questionLayer(block.diagram)` (as `copy` mode already does) and writes it in place; the proposal view would show old vs new. Nothing else changes. |
| 3a | A part with its own answer diagram: don't draw, say so | `target.ts` refuses `hasAnswerDiagram`; the right panel's door stays so the click can say why |
| 4a | Second part on a shared figure: a copy in its own answer | `target.ts:otherPartsAnswer` — a stem/parent figure shared by ≥ 2 parts whose answer layer prints names this part's words never use → `mode: 'copy'`: the student version of the figure plus this part's answer, added to the part's answer blocks (a lone diagram stays `answerDiagram`, the old shape) |
| 5a | Keep red | Same `ANSWER_INK` layer as Draw answer |
| 6a | Blank axes later | Not built (studio scene maker, `placement: 'answer'`) |
| 7a | Mentor credits, where the studio is shown, one switch | The app's AI door (`createRunDeps`, as the studio), feature `diagram.answer`; doors and dialog read `useStudioTrial()` |

## Hidden before launch (u-myrs), shipped with 1.0.0 (k-0859)

Until 1.0.0 it was develop builds only: `useStudioTrial()` was off by default in a release build
(`platform/buildChannel.ts:RELEASE_BUILD`). It follows the Question studio's switch, which is now on in every
build, so a release has the doors. With the switch off there is no door, no dialog, no ⌘K entry and no ✦ menu
verb. Test: `src/components/diagramAnswer/drawAnswer.test.tsx`.

The CHANGELOG line was held out of `CHANGELOG.md` until it shipped (as the studio's). **It is in `CHANGELOG.md`
now** (k-0859, "✦ Draw from the answer", with its 繁體中文), under Unreleased → Added.

## Checks (all code, before the teacher sees anything)

Names exist; direction against the step's sentence ("demand increases" + `left` fails); the new
equilibrium against "price rises / quantity falls" (look); every label the answer names is on
the figure afterwards (look); a shade's roles resolve or are named (fail); nothing on one spot
(same line fails, already drawn is `already`); labels still fit (look); the student version
unchanged (the whole proposal refused — never expected; a property test pins it). One repair
turn on failed steps, kept only when it fails less and draws no less.

## Evals

`src/diagramAnswer/evalCases.ts`: seven HKDSE-style items written for the set (demand rise,
per-unit tax, price ceiling, quota, tariff, AD rise, words only). Offline in `npm test` with a
good reply each and with the recorded live replies (`liveReplies.json`). Live:
`evals/diagramAnswer.eval.ts` (only with a token and `EVAL_ONLY` / `EVAL_ALL=1`, capped by
`EVAL_MAX_CREDITS`, default 60; dry-run against a closed port first, k-0601).

Live run 2026-12-01 (dev Mentor, test account, 91.61 credits in all): 7/7 right after two
prompt fixes; ~7–11 credits a call, ~2.6k input tokens. First pass 6/7 (tariff needed the
repair turn because a line could only be placed beside a point; AD rise left the first
equilibrium unmarked) → `line` may sit beside a line, and the prompt asks for the first
equilibrium when the answer names it (prompt `k0654.2`); both re-run in one call. The tariff
reply drew the two things its marking points ask (Pw + t and the revenue) without Q₃/Q₄
ticks, so that case's minimum was set to 2 elements (it had been written as 3).

## Not covered (v1)

Monopoly, externalities, import-quota kinks and PPF shifts may work through the same steps
but are not in the eval set; pie, flow, stakeholder, chart and Lorenz figures carry no answer
layer; pictures of diagrams; blank axes (6a). The proposal dashes only new curves (points,
spans and areas show as they will print).
