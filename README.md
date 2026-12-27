# Econ Studio 經濟備課室

Worksheets, papers and notes for HKDSE Economics teachers.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-dseconmentor-FFDD00?logo=buymeacoffee&logoColor=000)](https://buymeacoffee.com/dseconmentor)

Build printable Economics worksheets, quizzes and assessments at HKDSE level in English
and Traditional Chinese (Hong Kong usage), and export a **native Microsoft Word `.docx`**
that stays fully editable in Word — live numbering, real styles, real tables, per-script
fonts.

It runs on your computer, in the browser or as a desktop app. No account needed: papers are
saved on the computer, and the desktop app can also keep a copy in a cloud folder you choose
or in the Encrypted cloud, which only your own computers can read. The AI features are optional and run only when clicked; what they
send, and to whom, is under [Privacy and AI](#privacy-and-ai).

```bash
git clone https://github.com/dinomartino/DSE_ECON_Worksheet-editor
cd DSE_ECON_Worksheet-editor
npm install
npm run dev          # → http://localhost:3000
```

That is the whole setup. If the page loads, you have a working environment.

---

## Table of contents

- [Econ Studio 經濟備課室](#econ-studio-經濟備課室)
  - [Table of contents](#table-of-contents)
  - [Requirements](#requirements)
  - [Getting started](#getting-started)
    - [First run](#first-run)
  - [Project scripts](#project-scripts)
  - [How the app works](#how-the-app-works)
    - [What makes the `.docx` a real Word document](#what-makes-the-docx-a-real-word-document)
  - [Codebase tour](#codebase-tour)
  - [The five invariants](#the-five-invariants)
  - [Adding a question type](#adding-a-question-type)
  - [Testing](#testing)
  - [Privacy and AI](#privacy-and-ai)
  - [Deployment](#deployment)
  - [Desktop app](#desktop-app)
  - [Contributing](#contributing)
  - [Licence and third-party material](#licence-and-third-party-material)

---

## Requirements

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | **20.9+** (22 LTS recommended) | Next.js 16 requires ≥20.9. Developed on 22.16. |
| npm | 10+ | Ships with Node 20/22. `package-lock.json` is committed — use `npm ci` for a reproducible install. |
| Browser | Any modern Chromium, Firefox or Safari | Needs `Blob`, `atob` and the download attribute. |

Optional, only for the screenshot harness (`scripts/shot.mjs`):

- **Google Chrome** installed locally. The repo depends on `playwright-core`, which does
  *not* download its own browser; the script launches your system Chrome via
  `channel: 'chrome'`. Skip this and everything else still works.

The app has **no environment variables**. Nothing in `src/` reads `process.env`, so there
is no `.env` file to create. Only the optional live translation eval
(`npm run eval:translate`) reads provider keys, from `EVAL_*_KEY`.

## Getting started

```bash
npm ci               # reproducible install from the lockfile (or: npm install)
npm run dev          # dev server on http://localhost:3000
```

Then, to check your environment is sound before you change anything:

```bash
npm run typecheck    # tsc --noEmit
npm test             # ~2500 unit + export tests, ~7s
npm run lint
```

`typecheck` and `test` pass clean on a fresh checkout. `npm run lint` reports 40
pre-existing warnings (unused vars, exhaustive-deps) and **3 pre-existing errors**: a ref
read during render in `src/components/preview/InlineEditable.tsx`, and two in
`src/components/preview/Preview.tsx` from the React Compiler's `set-state-in-effect` and
memoization rules. The `MarksTrail` one flags a deliberate, documented pattern:
the marks label's placement can only be decided by measuring the laid-out line, so the
measurement must run in a layout effect and set state (see *"(4 marks)" sits on the last
line with text* in [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md)). Treat any *new*
error as breakage.

### First run

The editor opens on an empty worksheet with the paper in the middle of the screen.

1. **Question** in the left rail adds a multiple-choice or structured question.
2. Double-click any text on the page to edit it in place — the preview *is* the editor.
3. **Setup** in the toolbar opens per-document settings (fonts, paper, margins,
   header/footer, title block).
4. **Export…** saves the Word file — the question paper, a separate answer key, or both.
   **PDF** prints via the browser.

Your document autosaves to `localStorage` and reopens on refresh. Use the `⋯` menu to
download it as portable `.json` (images included, base64-encoded) or load one back.

## Project scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server with hot reload. |
| `npm run build` | Production build. Emits a fully static prerendered route. |
| `npm start` | Serves the production build. |
| `npm test` | Vitest over `src/` — model, numbering, migrations, pagination, diagram geometry, OOXML export. |
| `npm run test:watch` | The same suite in watch mode. |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run lint` | ESLint (`eslint-config-next`). |
| `npm run eval:translate` | Live translation eval against real providers; reads `EVAL_*_KEY` (outside `npm test`). |
| `npm run samples` | Writes real `.docx` files to `/tmp/econ-samples` so you can open them in Word by hand. Override with `SAMPLE_DIR=./out`. |

`npm run samples` is the fastest way to eyeball export changes:

```bash
SAMPLE_DIR=./out npm run samples && open ./out
```

## How the app works

```
┌────────┬────┬───────────────────────────────┬──────────────────────────┐
│  Add   │Page│                               │ [ Content 7 ][ Question 2]│
│  Rail  │Rail│          Preview              ├──────────────────────────┤
│        │    │     (scales-to-fit A4)        │  outline / inspector     │
│  Ques- │ 1  │                               │                          │
│  tions │ 2  │  ⠿ 1 What happens…  MC  1m    │  drag to reorder         │
│  Layout│ 3  │  ⠿ 2 Study the table… MC 1m   │  ⋯ overflow actions      │
└────────┴────┴───────────────────────────────┴──────────────────────────┘
```

**One render pipeline, three backends.** A question type emits a neutral render IR
once. The on-screen preview, the `.docx` exporter and the clipboard exporter all consume
that same IR, so numbering, ordering and student/teacher filtering cannot drift apart
between what you see and what you export.

```
Question ──registry.render()──► RenderNode[] ──┬──► preview (React)
                                               ├──► .docx (hand-built OOXML)
                                               └──► clipboard (text/html)
```

**Derived, never stored.** Question numbers, part letters, option letters and marks
totals are computed at render time. Reordering renumbers instantly and undo/redo needs
no special handling.

### What makes the `.docx` a real Word document

The export is hand-built OOXML rather than a library's approximation, because the
requirements include constructs most libraries cannot express:

| Requirement | How it is met |
| --- | --- |
| Live numbering | `numbering.xml` with three abstract multilevel definitions. Questions/parts/sub-parts (`1.` / `(a)` / `(i)`) share one, so Word renumbers automatically on insert or delete. |
| Options restart at A | Each question instantiates its own `w:num` with `w:startOverride`, so lettering restarts instead of running A–D, E–H. |
| Section restarts | A section flagged "restart numbering" opens a new numbering stream — the restart is Word's, not typed text. |
| Named styles | `styles.xml` defines `Question Stem`, `MCQ Option`, `Marks`, `Section Heading`, `Answer`, `Marking Scheme` and more. Every paragraph attaches to one; direct formatting stays minimal. |
| Per-script fonts | Every run carries `w:rFonts` with separate `w:ascii`/`w:hAnsi` (Latin) and `w:eastAsia` (CJK), so `GDP平減物價指數(GDP deflator)` renders each script in its own font. |
| Tables | Real `w:tbl` with `gridSpan`/`vMerge` merges, `cantSplit` rows, and named border modes (`all` / `box` / `headerRule`) that reach the boxed stimulus and T-account shapes the papers actually draw. Deliberately **no** header row: no HKDSE table has one, so nothing emits `w:tblHeader`, grey fill or automatic bold. |
| Images and diagrams | Embedded in `word/media/`, inline with text, alt text on the drawing. Never linked. |
| Page breaks | `keepNext`/`keepLines` across a question's paragraphs, so questions are not split across pages. |

Verified by unzipping real exports and asserting on the XML
(`src/export/docx/docx.test.ts`), and by opening generated files in Word and LibreOffice.

## Codebase tour

```
src/
├── app/          Next.js App Router shell; EditorHost dynamically imports the
│                 editor with ssr:false (the store is browser-only)
├── model/        Document model, derived numbering, marks, migrations, page setup,
│                 document flow, bands, cover page, page furniture, table and
│                 diagram geometry + templates
├── registry/     Question-type extension point — the one place types are declared
├── render/       Neutral render IR, worksheet walker, diagram SVG renderer
├── export/       .docx (hand-built OOXML) and clipboard HTML backends
├── store/        Zustand store with undo/redo
├── storage/      Persistence behind a WorksheetStore interface (localStorage today)
└── components/   preview/ (the paper, which is also the editor)
                  editor/  (right sidebar, left rails, dialogs)
                  ui/      (buttons, fields, dialog, menu primitives)
```

`SYSTEM_ARCHITECTURE.md` is the deep reference: full data flow, the rendering pipeline,
the numbering system, the diagram model, pagination, and the reasoning behind each
editor-layout decision. Read it before making structural changes.

## The five invariants

These are load-bearing. Breaking one produces bugs that unit tests do not obviously
catch, so they are called out here and enforced in the codebase.

1. **The registry allows no type branching.** No shared module may branch on a concrete
   question type (`'mcq'`, `'structured'`). `src/registry/registry.test.ts` greps eight
   shared modules and fails if one does.

2. **`questions` owns question order; `flow` only positions layout elements.** Section
   markers are `LayoutElement`s in one flat document flow — a section is a *marker*, not
   a container.

3. **The diagram projection is shared.** The drawing canvas takes its pixel↔unit maths
   from `diagramPlot()` and its anchors from the render module's anchor functions. If a
   drag handle computes a position independently, it drifts away from the drawn element
   the moment a constant changes.

4. **Formatting is layered over named styles.** `TextFormat` stores only deltas, so a
   document whose formatting was never touched exports byte-identically to the
   style-only baseline.

5. **Drag gestures commit once.** In-flight values stay in local component state; the
   store is called on pointer-up only. Committing per-move floods the undo stack.

A sixth, practical one: **`KNOWN_KEYS` in the persistence layer silently drops fields.**
Add a field to `Worksheet` without adding it there and it will save fine, then vanish on
reload.

And a seventh: **the two band paths must agree.** `BandEditor` (an active header/footer)
and `ReadOnlyBandRow` (an idle one, and the print/PDF path) draw the same rows, so they
share `bandFieldStyle` for formatting and must occupy identical space — editing chrome is
drawn with `ring` and absolute positioning so it reserves none. A difference between them
is a preview that lies about the printed page.

## Adding a question type

Only a registry entry is needed — numbering, marks totalling, persistence and export
orchestration stay untouched:

1. Add the variant to the `Question` union in `src/model/types.ts`. Bump
   `CURRENT_SCHEMA_VERSION` and append a migration if existing documents need a default.
2. Write an editor panel component.
3. Write `render(question, context) => RenderNode[]`.
4. Register `{ id, displayName, create, render, EditorPanel }` in `src/registry/index.ts`.

Because all three backends consume the render IR, one `render` function gives you
preview, `.docx` and clipboard output simultaneously.

## Testing

```bash
npm test                                  # everything under src/
npx vitest run src/export/docx            # one area
npx vitest src/model                      # watch one area
```

The suite covers the document model and migrations, derived numbering and marks,
document flow, pagination, diagram geometry and hit-testing, and OOXML export — the
export tests unzip a generated `.docx` and assert on the XML inside.

Two conventions worth knowing:

- **Verify UI in a browser, not by reading source.** Density and overflow problems are
  invisible in JSX. `node scripts/shot.mjs out.png --seed` drives the real app in real
  Chrome and seeds it with content first, because an empty document hides exactly the
  crowding you are looking for.
- **After UI work, prove the export still holds.** The `.docx` is the product. Run
  `npm run samples`, unzip one, and confirm the XML parses and `word/media/` contains
  what you expect.

## Privacy and AI

**Papers stay on the computer.** The web app keeps them in the browser's storage, the
desktop app as files in its own data folder. On the desktop you can also choose a cloud
folder (iCloud Drive, OneDrive, Google Drive or Dropbox) to have them on another computer:
that copy goes to the cloud company you chose, never to us.

**Encrypted cloud (desktop, Mac and Windows; optional).** Settings → Storage can also keep a
copy on DSEcon Mentor, but only after the app has locked each paper on your computer with a
**cloud storage password** you choose. The key stays in the computer's keychain (Keychain on
Mac, Credential Manager on Windows); Mentor stores the locked papers with their sizes, times
and computer ids, and cannot open a paper or a computer's name. Nobody, us included, can
recover the papers without your password or the backup code you print. The format is public
(`docs/design/encrypted-cloud.md`). Your local copy stays the main one.

**What else goes over the network, without your paper:** the past-paper bank downloads its
files from GitHub (`raw.githubusercontent.com`, or jsDelivr as a fallback), and the desktop
app checks GitHub Releases for updates. Send feedback opens a GitHub issue (or an email) with
your note filled in; nothing is sent until you submit it there, and it never carries the
paper's content.

In preview builds, the Question studio's DRQ tab opens the one web page whose link you paste, from your own
computer and without cookies or a login; the site sees your address as in a browser. The
article is not saved. Screenshots are read on the computer; only the text goes to the AI.

**AI features run only when you click them, and they do send text, and some send pictures.**
Depending on what you set up in **Settings → AI**:

- **Your own key** (Gemini, DeepSeek, Qwen, OpenRouter, OpenAI, Anthropic or a custom
  OpenAI-compatible endpoint): the text goes straight from the app to that provider, under
  its terms. Google may use text sent with a free Gemini key to improve its products, and
  people may read it; DeepSeek processes and stores data in mainland China. Each provider's
  settings card says which applies.
- **Ollama:** the text stays on your computer.
- **Your DSEcon Mentor account** (no key): the text goes to DSEcon Mentor's server (Vercel,
  Tokyo), which passes it to Google Gemini on Google's paid service, under which Google does
  not use it to improve its products. Questions you ask it to tag by topic, and your AI chat
  messages, with the first words of some questions and drafts on your paper, also go to
  TypeSafe (in the US), which doesn't train on them. Mentor keeps a usage record (when,
  which feature, cost) and your credit balance and purchases, never the text. This is a server of ours in between,
  and the text is readable there while it is processed: it is not end-to-end encrypted. New
  accounts get free trial credits; more credits are bought on dseconmentor.com in your
  browser, never inside this app. Mentor's privacy page on dseconmentor.com has the details.
- **Your AI app** (desktop: "Let my AI app use Econ Studio"): the AI app you
  connect (Claude Desktop, Antigravity or Codex) can read and edit your papers while the switch
  is on, and sends what it reads to its own AI provider, under that app's terms.

What is sent is what the feature needs: for a translation, the texts you chose plus
already-translated lines from the same question; for the question studio, your message, the
drafts and any example questions with their pictures; for a check, the paper or the question.
"Recreate as diagram" and "Make diagrams" send the picture and its question. If the picture
came from a file you imported, they can also send a small image of the whole page it was on.
A translation of a paper, a question or a larger figure states its counts before anything is
sent. Please leave out students' names.

**Keys and sign-ins stay on the device:** in the browser's storage or the desktop's system
keychain (on Windows, Credential Manager, set not to follow you to another computer). A key is never written into a worksheet, a backup, an export or the saved
settings, and is sent only in a request header to its own provider. The DSEcon Mentor sign-in
is dropped from a browser after 14 days unused.

Check terms (comparing a worksheet's Chinese with the EDB Economics glossary) needs no key
and sends nothing.

## Deployment

`npm run build` produces a fully prerendered static route (the desktop app wraps the
same `out/`; releases ship as desktop builds on GitHub Releases, see `RELEASING.md`):

- no API routes, no database, no server runtime;
- the `.docx` is generated in the browser (`JSZip` + `atob`), so export works on a
  static host with no serverless function;
- nothing reads `process.env` or the filesystem at runtime.

Keep it that way — client-side export is a design constraint, not an accident.

## Desktop app

The same static export also ships as a macOS and Windows app, wrapped by
[Tauri 2](https://v2.tauri.app). It is the identical UI — no second build of the
frontend — with native file dialogs and self-updates from GitHub Releases.

**Install:** download from the
[latest release](https://github.com/dinomartino/DSE_ECON_Worksheet-editor/releases/latest).
Apple Silicon Macs take the `aarch64` `.dmg`, Intel Macs the `x64` one; Windows takes the
`-setup.exe`. The Windows installer is unsigned, so SmartScreen shows "Windows protected
your PC" — click **More info** → **Run anyway**. After the first install, updates are
offered inside the app.

**Develop and build** (needs the [Rust toolchain](https://rustup.rs) and Xcode Command
Line Tools on macOS / Visual Studio Build Tools on Windows):

```bash
npm run desktop:dev      # Tauri window over the Next dev server
npm run desktop:build    # installers into src-tauri/target/release/bundle/
```

Every Tauri API is loaded with a dynamic `import()` behind an `isDesktop()` check, so the
web bundle never includes one — see [`SYSTEM_ARCHITECTURE.md`](./SYSTEM_ARCHITECTURE.md)
§ *Desktop shell (Tauri)*. Cutting and signing a release is
[`RELEASING.md`](./RELEASING.md).

## Contributing

Issues and pull requests are welcome. Before opening a PR:

```bash
npm run typecheck && npm test && npm run lint
```

- Match the surrounding code's style. This codebase comments the *why* — the constraint
  or the bug that forced a decision — rather than restating the code. Please keep that.
- If you change anything structural, update `SYSTEM_ARCHITECTURE.md` in the same PR.
- If you touch rendering, layout or export, include evidence it still works: a
  screenshot from `scripts/shot.mjs`, or a sample `.docx` you opened.

## Licence and third-party material

Licensed under the [MIT Licence](./LICENSE) — © 2026 Tino Ho. Use it, modify it, ship it
commercially; just keep the copyright notice.

**No exam-board material is distributed with this repository.** Development referred to a
local folder of HKDSE past-paper question scans and a school assessment PDF, used to
trace diagram templates and match header/footer layout. Those are exam-board and school
copyright, so they are gitignored and excluded from the repository and its history. If a
comment or a doc cites a reference paper, it is describing what was observed in it, not a
file you will find here.

**One third-party file ships, outside the MIT grant:** `src/glossary/data/edb-economics-2020.json`,
a transcription of the Education Bureau's *An English-Chinese Glossary of Terms Commonly
Used in the Teaching of Economics in Secondary Schools* (Curriculum Development Institute,
2020) — © The Government of the Hong Kong Special Administrative Region. It is included for
reference, so the app can check Chinese terms against the glossary Hong Kong schools use.
The Education Bureau is not an exam board. See [`src/glossary/NOTICE.md`](./src/glossary/NOTICE.md).

The diagram templates in `src/model/diagramTemplates.ts` are original code that
*reproduces the conventional shapes* of standard Economics diagrams (supply and demand,
AD–AS, PPC). Those conventions are not copyrightable, so the templates ship freely.

Worksheets **you** create are yours. The app stores them in your own browser and exports
them to your own disk; nothing is uploaded anywhere.
