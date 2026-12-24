# Working in this repository

## Fresh session? Start here

1. [`docs/STATUS.md`](./docs/STATUS.md) — what we are doing now, and what is broken.
2. [`docs/CODEMAP.md`](./docs/CODEMAP.md) — the map: areas, key files, invariants.
3. [`docs/RECIPES.md`](./docs/RECIPES.md) — how to do the recurring tasks.
4. [`docs/GLOSSARY.md`](./docs/GLOSSARY.md) — words this repo uses in its own way.
5. [`docs/IDEAS.md`](./docs/IDEAS.md) — the ranked feature backlog, from competitor research.

Read `STATUS.md` whole. For the rest, ask for the section first and read only that line
range: `node .claude/skills/jev/bin/find.mjs "<question>"` (the `jev` skill). Read a doc
whole only when the pointers miss.

Open `SYSTEM_ARCHITECTURE.md` only for the section you are about to touch. **Update
`docs/STATUS.md` before ending the session.**

Read [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md) before structural changes. It
records the rules a change must keep, and why. Where it and the code disagree, the code
is right — fix the document in the same change.

## Backward compatibility is not optional

**This app is published and schema v1 has shipped.** Real teachers have real worksheets
saved on their machines. A document saved by any released build must keep opening, keep
its content, and keep rendering. A file that will not open is someone's work destroyed,
and there is no undo for it.

Before changing anything in `src/model/types.ts` or the shape of stored data, decide
which of these you are doing:

- **Adding an optional field** — free, but it *must* go in `KNOWN_KEYS`
  (`src/model/migrations.ts`) or it will save correctly and vanish on reload.
- **Changing a field's meaning or shape** — append a step to `MIGRATIONS`, bump
  `CURRENT_SCHEMA_VERSION`, and prove it against the frozen corpus.
- **Removing a field** — only after migrating its data somewhere else.

`src/test/corpus/v1-published.json` is a frozen document written by the v1 build. **Never
regenerate it to make a test pass** — that rewrites the evidence instead of migrating the
data. It is the only fixture in this repo not constructed by the current build, and so
the only one that can catch a migration which silently drops data. A new schema version
gets a *new* corpus file beside it; the old one never changes.

**The promise covers saved documents, not exported bytes.** A teacher's file must always
reopen. An untouched document exporting byte-identically stays a strong convention (and
many tests pin it), but is not a binding guarantee — changing how an old document *prints*
is allowed, breaking its ability to *open* is not.

**Storage has two halves that fail independently**: the document under
`econ-worksheet:<id>`, and its summary in the `econ-worksheet-index` array. The start
screen is the only route in, so a document with a broken index entry is intact but
unreachable. Index entries are validated per row — one malformed summary must never empty
the list.

Two guards: `src/model/backwardCompat.test.ts` (documents) and
`src/storage/legacyIndex.test.ts` (the index). If either fails, a published document just
broke.

The full policy — collapsing migrations, their size budget, files from a newer build
(opened read-only, never overwritten) — is `SYSTEM_ARCHITECTURE.md` § Schema evolution.

## Tests are the spec

**Never make a check pass by changing the check.** Don't delete, skip (`.skip`, `.only`,
`.todo`, `xit`, `{ skip: true }`) or loosen a test (`toEqual(x)` → `toBeTruthy()`), and
don't rewrite its expected values or snapshots to match what the code now does. Don't
special-case test inputs or detect the test runner (`process.env.VITEST`,
`NODE_ENV === 'test'`). Don't add `@ts-ignore`, `@ts-expect-error`, `any`,
`eslint-disable` or empty catches to get green. Don't loosen tsconfig, lint, test-runner
or `package.json` script settings, or local-ci's. Changing a test is right only when the
task changes the behaviour it pins: say so in the commit message (a
`Test-Change: <task> <reason>` line). **If a test looks wrong, or the job can't be done
cleanly, stop and say why.** That is a good result, better than a green check that lies. A
person reviews every diff. End your report with **Tests changed:** added / edited /
removed / skipped, each with one reason.

local-ci's `test-integrity` commit status flags removed, skipped or loosened tests,
expected values changed without a code change, suppressions and loosened test settings.
Don't work around a flag: name the change in your report. Only the user or the lead can OK
it (`zo-space/local-ci.md` → Test integrity).

## Growing the tests

The suite doubled every three months, and almost nothing left it (k-0604 audit). So
(k-0611, the user's "go recommended"; how-to: `docs/RECIPES.md` § Add or grow a test file):

- **One test file per module.** A feature adds to its module's test file; a fix adds an
  assertion to the existing file. A new file only for a new source module, and before
  adding one, see whether a sibling file of the same module should take it. Never a file
  named after a task.
- **A generated table over ~60 cases samples itself** in `npm test` and runs whole under
  `TEST_FULL=1` (`npm run test:full`): `src/test/sample.ts`; property tests use `holds`
  (`src/test/property.ts`). A sample is fixed, never random.
- **Every test asserts something.** No empty `it()`, no test that only prints.
- **Logic tests don't load the editor.** Outside `src/components`, don't import
  `Preview.tsx`, `EditorHost.tsx` or the editor panels for a helper.
- **Behaviour over wording.** Read interface text from its catalogue; a class name,
  markup or source-text pin needs a comment saying why.
- **Shared fixtures live in `src/test/`.** Don't redefine an MC question, a `.docx`
  reader or a fake `Storage` in another file.
- **A file passes alone and in the shared lane.** `npm test` shares a module cache;
  `src/test/freshModules.ts` resets modules and puts back globals, env and timers between
  files. A test that only passes alone is broken: fix the test.
- **One-off harnesses and develop-only shapes** carry a note naming the task that removes them.
- **Budget:** the fast lane stays under **100 CPU-seconds** on Zo (warn at 100, fail at 130;
  local-ci's check is k-0612). Measure with `time npm test` (user + sys).

## Devices: desktop only (u-vhnt, k-0879)

The editor is a **desktop app for macOS and Windows**. Design and check it at desktop window
sizes only: MacBook 1440×900 / 1512×950, a small Windows laptop 1366×768, 1920×1080, and a
narrow desktop window about 1024×700, in English and 中文. No iPad, iPhone, Split View or
touch layouts, and no touch/phone checks in verify scripts, unless the user asks. (The
workspace-wide "all three devices" rule in `/home/workspace/AGENTS.md` is for Helm's zo.space
pages, not the editor.) Existing phone/iPad code in the app stays until the user decides.

## Verifying work

- `npm test` — the fast lane (shared module cache, sampled tables; about a minute).
  `npm run test:full` — the full lane: every file isolated, every table whole, 120 sync
  seeds; CI, nightly and the release gate run it. `npm run typecheck`, `npm run lint` (your
  change adds no problems; the known ones are in `.claude/skills/jev/lint-baseline.json`, which
  can lag `develop`: a problem in code you didn't touch isn't yours).
- `node .claude/skills/jev/bin/verify-plan.mjs` lists which of the checks below a diff
  needs. Tests and typecheck always run; when unsure it says required.
- **Before "done", try to break it** (k-1066): for any change a teacher can see, follow
  `.claude/skills/break-it/SKILL.md` (the `break-it` skill): odd papers, twice, undo, every twin,
  once in WebKit. The report ends with **Checked:** what was run and what it showed.
- `src/test/codemap.test.ts` guards the docs: every path and `path:symbol` cited in
  `docs/` must still exist. If it fails, the map rotted — fix the map.
- **UI work is verified in a browser**, not by reading source: screenshot with
  `scripts/shot.mjs`. Density and layout problems are invisible in the code.
- **After UI work, prove the `.docx` still exports** and is leak-free — it is the
  load-bearing output. `npm run samples` emits real files.
- `scripts/cover-verify.mjs` and `scripts/lq-verify.mjs` check that the three backends
  (preview, `.docx`, print PDF) still agree.
- **Desktop work is verified in the shell**: `npm run desktop:dev` runs it, `npm run
  desktop:build` produces installers. To hand the user an unreleased `.dmg`, follow
  `docs/DESKTOP-PREVIEW.md` (copy-paste steps, no tag, no `main`). The web build must stay green
  too. A static `@tauri-apps/*` import fails `npm test` (`src/test/tauriImports.test.ts`),
  `npm run lint`, and `npm run build` (`postbuild`: `scripts/check-web-bundle.mjs`).
- **Every feature or fix adds a line under Unreleased in `CHANGELOG.md`**, in the same
  commit, written for teachers, with its 繁體中文 as a `<!-- zh: … -->` line under it. It
  is the release body and the in-app "What's new" (the 中文 one shows the comment).
- Releases are tags, not pushes: `npm version <patch|minor|major>` then `git push
  --follow-tags`, then publish the draft once its assets are complete
  (`gh release edit vX.Y.Z --draft=false --latest`). See `RELEASING.md`.

## Branches: work on `develop`, `main` ships

**`main` is what ships**: a release is cut from it (the desktop builds on GitHub Releases). So:

- **All work — yours and any sub-agent's — happens on `develop`**, or on a short
  feature branch cut from it and merged back. Never commit or push to `main` directly.
- **Never switch branches in the main checkout.** Parallel sessions share it, so one
  session's switch or commit lands on another's branch. Each session works in its own
  worktree cut from `origin/develop`: `git fetch && git worktree add -b <branch>
  .claude/worktrees/<name> origin/develop`, then `ln -s ../../../node_modules` there and
  run its dev server on a free port (3000 serves the main checkout). Merge back from it
  too: `git fetch && git switch --detach origin/develop && git merge <branch> && git push
  origin HEAD:develop`. Releases too, from a worktree on `origin/main` (`RELEASING.md`).
- **Agents push `develop` themselves** once tests pass (no force); the user does not want
  to be asked to. Pushing `main` stays only on the user's word (see the release bullet below).
  Pushing `develop` is safe: CI runs, nothing reaches teachers.
- **Never deploy the editor to Vercel** (the user, 2026-10-26: "PLEASE NEVER DEPLOY TO
  VERCEL"). Agents never deploy it there, never run the `vercel` CLI for it, never add a
  `vercel.json` or a Vercel integration, and never try to check a Vercel deploy. The user
  runs the editor locally (`git pull`, then `npm run dev`).
- **Releasing is the user's call, and their word is the sign-off.** Only when they say
  so, but then do the whole sequence without further confirmation: merge `develop` into
  `main`, tag on `main` (`npm version …`, `git push --follow-tags origin HEAD:main`), wait
  for the Release workflow, check the draft's assets, and publish it. See `RELEASING.md`.
- An urgent fix for teachers: branch from `main`, merge to `main`, then merge `main`
  back into `develop` so the two do not drift.

## The constraints that shape everything

- **One IR, three backends.** `registry.render()` emits `RenderNode[]` once; preview,
  `.docx` and clipboard all read it. They must never disagree.
- **Browser-only.** Static export, no server runtime, nothing reads `process.env` at
  runtime. `.docx` is built client-side.
- **Never import `@tauri-apps/*` at the top level.** The same `out/` serves the web and
  the desktop shell; a static import puts Tauri in the web bundle (it still compiles — the
  guards above catch it). Load them with a dynamic `import()` inside a function, behind
  an `isDesktop()` check, in `src/platform/`, `src/desktop/` or `src/storage/fileStore.ts`.
- **Numbering and marks are derived, never stored.**
- **New on-page chrome needs `data-print-hide`**, or it appears in the PDF.
- **Every new interface string ships in English and Hong Kong Traditional Chinese.** Put it
  in the area's `messages.ts` catalogue (`defineMessages({ key: { en, zh } })`, read with
  `useMessages`), never as a bare literal in JSX, `aria-label`, `title` or `placeholder`.
  Use the terms in `docs/design/ui-language.md` (Paper 1, MC, LQ, PDF, Word… stay English).
  Printed text and anything reaching the `.docx` stay out of catalogues. Recipe:
  `docs/RECIPES.md` § Translate an area's interface text. Guard: `src/i18n/` tests.
