---
name: break-it
description: Try to break your own Econ Studio change in the running app before saying it is done, look at every other place that shows the same thing, run it once in WebKit (the Mac app's engine), and report what was checked. Use after the tests pass and before any "done", "fixed" or merge to develop, for every change a teacher can see on screen, on paper or in an export. Skip it for docs, tests, scripts and refactors nobody can see.
---

# break-it: before you say done

Bugs teachers found after "done" were mostly content nobody had tried, or a twin of the fix
nobody had opened (k-1066). Passing tests catch neither.

1. **Plan.** `git fetch`, then `node .claude/skills/jev/bin/verify-plan.mjs origin/develop`: run
   what it requires. Then run the app from your worktree on a free port (`npx next dev -p 3106`).
2. **Try to break it.** Do the thing you changed, by hand or with a short Playwright script, at
   desktop sizes. Skip what can't reach your code; a small change needs 10 minutes, not an hour:
   - an **empty** paper;
   - a **very long** one (20+ questions, a stem over a page, a very long name);
   - **odd content**: 中文 only, one language missing, a table, a picture that is very wide or tall,
     a diagram, $ and fractions, a paper from an old build (`src/test/corpus/`);
   - the **same action twice**, fast, then again after closing and reopening the paper;
   - **undo and redo**: one step each, back to exactly what was there.
   Ready papers: `test-fixtures/manual/` (its README says what each is for).
3. **Name the twins, then look at each.** Write the list of every place that shows or does the same
   thing: page preview, PDF, Word, start screen card, page thumbnails, answer key, bank and picker
   previews; MC **and** long questions (and DRQ); English **and** 中文. `rg` the function you
   changed and its neighbours. A twin you didn't open is "not checked", never "fine".
   If a code comment or an old test says a twin is meant to differ, report that as a question.
4. **Once in WebKit**: `node scripts/shot.mjs <out.png> --seed --webkit --port=3106`, or your own
   script with `webkit` from `playwright-core` (`scripts/thumb-lines-verify.mjs` opens a saved paper
   in both engines). Look at the picture. WebKit here is not the Mac app: keychain, native
   printing, files and the Rust side stay unproven, so say so when the change touches them.
5. **Found something?** Fix it, with an assertion in the module's test file, and repeat the step.
   Out of scope, or the spec looks wrong: don't change it, report it.
6. **End the report with Checked**, one line each, only what you really ran:

   > **Checked:** empty paper: every topic marked · 40 questions: fine · twice, undo: one step ·
   > twins: preview, Word, PDF same; start card not checked (why) · WebKit: same as Chrome ·
   > still unproven: …
