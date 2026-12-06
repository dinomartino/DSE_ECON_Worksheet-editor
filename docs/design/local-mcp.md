# Your AI app: a local MCP server (k-0759)

The teacher's own AI plan (Claude Pro/Max, Google AI Pro, ChatGPT Plus) drives the editor:
their AI app launches this app's binary as an MCP server and calls tools that read and edit
the paper open in the editor. Nothing is hosted, no key or plan credential is ever touched,
nothing is sent to us. Plan: the k-0759 notes (outside the repo). User's calls (u-ql9k): develop
builds first; each AI change applies at once with a notice and Undo; one-click Connect may
edit the AI app's own config file (one entry, with a backup).

## Shape

```
AI app (Claude Desktop / Claude Code / Antigravity / Codex)
  └─ launches  "<app binary> --mcp"                 stdio, MCP JSON-RPC, one JSON per line
        └─ Unix socket in <app data>/mcp (0700)     or the per-user named pipe on Windows
           + the token that start wrote (0600)      no TCP port at all
              └─ the app's relay  ── event "mcp-call" ──▶  the page: src/mcp/server.ts → tools
                                  ◀─ command mcp_reply ──
```

- `src-tauri/src/main.rs` — `--mcp` as the first argument runs `src-tauri/src/mcp/bridge.rs:main` and
  exits: no window, no update check, no bundle rename.
- `src-tauri/src/mcp/bridge.rs:Bridge` — answers `initialize` and `ping` itself (so a client
  always starts it); passes `tools/list` and `tools/call` to the app. App closed or switch off:
  `tools/list` reads `tools.json` (the list the app last wrote) and `tools/call` returns
  `NOT_OPEN` as an `isError` result. The app dying mid-call answers that call with `CLOSED`.
  When the link comes up after a list from the file it sends `notifications/tools/list_changed`.
- `src-tauri/src/mcp/relay.rs:Relay` — started by the Settings switch (`mcp_start`), never at
  launch. Refuses a connection without the token (`{"ok":false}`), and a second window
  (`already-running`). `stop` closes every connection and removes the socket and the token,
  so the next start has a new token.
- `src-tauri/src/mcp/paths.rs:default_dir` — the folder both sides compute alone
  (`ECON_STUDIO_MCP_DIR` overrides it for tests and the harness).
- `src/mcp/host.ts:startMcpHost` — the page half: starts and stops the relay with the switch
  (in order), answers calls one at a time, keeps `src/mcp/status.ts:useMcpStatus` current.
  Mounted by `src/app/EditorHost.tsx` (desktop, develop builds); tools see `editorOpen`.
- `src/mcp/server.ts:handleMcpMessage` — JSON-RPC: `tools/list`, `tools/call` (a throwing tool
  is an `isError` result), `ping`; notifications get no reply.
- Tools: `src/mcp/tools/index.ts:MCP_TOOLS`. Errors the AI may pass on carry English / 中文.
  Read (phase 1): `get_paper` (outline), `get_question` (every text with its `path`, the MC
  letter; a number shared by two sections asks for the id, `src/mcp/tools/find.ts:findQuestion`),
  `list_topics` (codes, names, in scope), `get_style_guide` (`DSE_STYLE_PROFILE`),
  `check_questions` (`checkDseStyle` + the EDB term check, `termResultFromSlots`; no AI).
  Write (phase 2), each one `commit` = one ⌘Z, refused on a read-only paper
  (`src/mcp/tools/write.ts:refusal`), followed by `ToolContext.onChange` → the notice with Undo
  (`src/components/mcp/notices.ts:changeNotice`, Undo only while that change is on top):
  `add_questions` (the studio's drafts: `src/generate/validate.ts:draftOf` + `:checkDraft`, built
  by `src/generate/build.ts:fillMcq` / `:fillStructured`, MC stems through
  `src/questionStudio/stemTable.ts:stemBlocks`; `aiMade`, known topic codes only; a draft that fails
  a basic check is left out and named; both languages kept, the toolbar's EN / 中文 being a view;
  at most 10 per call), `edit_text` (`applyTranslations`' stale guard on `expected`; a whole-text
  style is carried, mixed inline formatting refused: `src/mcp/tools/editText.ts:carriedStyle`),
  `set_topics` (`src/components/editor/topicSync.ts:setQuestionTopics`, free tags kept),
  `set_topic_scope` (`withTopicScope` in one commit). Undo proof: `src/mcp/tools/undo.property.test.ts`.
  Phase 3: `coverage_inputs` (the paid check's questions and units, `src/coverage/prompt.ts:buildPayload`,
  its own instructions verbatim, `src/coverage/promptText.ts:systemCoverage`, and
  `src/coverage/questions.ts:paperFingerprint`) and `save_coverage` (the AI's items through
  `src/coverage/run.ts:validatePicks`, refused when the fingerprint changed; the record from
  `src/coverage/result.ts:coverageRecord`, kept by `src/store/coverageReports.ts:keepCoverageReport`,
  so it is outside ⌘Z like every kept check; the notice's Undo deletes it,
  `:deleteCoverageReport`); `search_bank` (`src/library/search.ts:searchRows` + `src/library/group.ts:groupRows`,
  the bank screen's own filter, and `src/pastpapers/pack.ts:matchItem` over the Past paper
  bank's search list; a past-paper question always carries its source tag, words clipped at
  1,200 characters). Coverage and the bank reach the tools through `ToolContext.coverage` /
  `.bank` (`src/mcp/desktopHost.ts`), so tests pass fakes.
- Seen by the teacher: `src/components/mcp/McpChip.tsx:McpChip` on the bar from 1440 px (the
  bar is full below that: Export would be pushed off), and below that the notice on connecting
  (`src/mcp/desktopHost.ts`), each with Disconnect (the switch off).

## Clients (checked 2026-12-06)

| Plan | Client | Entry |
|---|---|---|
| Claude Pro/Max | Claude Desktop | `mcpServers` in `claude_desktop_config.json` |
| Claude Pro/Max | Claude Code | `claude mcp add --scope user econ-studio -- "<binary>" --mcp` |
| Google AI Pro | Antigravity (CLI, IDE, app) | `mcpServers` in `~/.gemini/config/mcp_config.json` |
| ChatGPT Plus | Codex CLI / IDE / ChatGPT desktop | `[mcp_servers.econ-studio]` in `~/.codex/config.toml` |

Web chats (claude.ai, gemini.google.com, chatgpt.com) cannot reach a local server. Gemini CLI
no longer takes an AI Pro sign-in (moved to Antigravity, 2026-06-18). Snippets:
`src/mcp/connect.ts:connectStep`.

**One-click Connect** (phase 3, the user's answer u-ql9k): Claude Desktop, Antigravity and Codex
get Connect / Update / Disconnect; Claude Code stays a command to copy (its own CLI owns its
config). `src-tauri/src/mcp/connect.rs:connect` picks the file by app name (the page never
sends a path), needs the app's own folder to exist, copies the old file to
`<file>.econ-studio.bak`, writes a temp file renamed over it with the old permissions (through
a symlink to its target), and refuses a file it cannot parse, leaving it as it was. The edit is
text-level so nothing else moves: `src-tauri/src/mcp/config.rs:json_connect` splices one member
using borrowed raw values (key order, spacing and other servers untouched; Disconnect gives the
same bytes back), `:toml_connect` uses `toml_edit` (comments kept). A path macOS will not keep
(`AppTranslocation`, a mounted disk image) is refused: move the app to Applications first. When
the relay starts, an entry of ours whose binary is gone (the app moved) is re-pointed quietly with
a notice (`src/mcp/oneClick.ts:repairMoved`); one pointing at another copy that still exists
waits for the teacher's Update. Golden tests: `src-tauri/src/mcp/config.rs`, file tests in
`src-tauri/src/mcp/connect.rs`. Codex 0.163.0 `codex mcp list` read a merged file (2026-12-06).

## Try it by hand

Server only (no window needed): `scripts/mcp-harness.test.ts` plays the app window with the
real tools over a sample paper, at the socket the real relay would use:

```bash
MCP_HARNESS_DIR=/tmp/mcp-h MCP_HARNESS_SECONDS=300 npx vitest run scripts/mcp-harness.test.ts &
# then point a client at the real binary with ECON_STUDIO_MCP_DIR=/tmp/mcp-h, e.g.
claude -p "Read the open paper with econ-studio" --mcp-config cfg.json --strict-mcp-config \
  --allowedTools mcp__econ-studio__get_paper
```

Run on Linux 2026-12-06 with the real debug binary: Claude Code 2.1.337 (`claude-code`),
Codex 0.163.0 signed in with ChatGPT (`codex-mcp-client`), Antigravity 1.5.23 signed in with
Google (`antigravity-client`; print mode needs an allow rule `mcp(econ-studio/get_paper)`,
a window asks the teacher). All three read the sample paper back. Claude Desktop and Windows
are checked on the user's machines.

## Rules a change must keep

- No TCP listener. A new transport needs the MCP spec's rules for it (127.0.0.1 only,
  `Origin` checked, a bearer token) and a reason in this file.
- The relay starts only from the switch; the switch is off by default.
- Every write is one `commit` (one ⌘Z) with a notice; read-only files and stale reads are
  refused, never forced. No tool takes a file path. A kept coverage check is the exception to
  ⌘Z (kept checks never are undo steps); its notice's Undo deletes it.
- One-click Connect touches only the `econ-studio` entry of three fixed files, after a backup,
  and never a file it cannot parse.
- Hidden outside develop builds: `src/mcp/flag.ts:MCP_ENABLED` (Settings section, host).

## Draft CHANGELOG line

Added when it ships (it stays out of `CHANGELOG.md` until then, as the studio's does):

```
- **Use your own AI app with Econ Studio** (desktop): turn on Settings → Your AI app and connect Claude Desktop, Antigravity or Codex with one click (Claude Code with one command). The AI plan you already pay for (Claude Pro or Max, Google AI Pro, ChatGPT Plus) can read and edit the open paper, check its syllabus coverage and search your questions and past papers; every change shows at once and can be undone. Nothing is sent to us.
<!-- zh: **在 Econ Studio 使用你自己的 AI 應用程式**（桌面版）：開啟「設定 → 你的 AI 應用程式」，一按即可連接 Claude Desktop、Antigravity 或 Codex（Claude Code 只需一個指令）。你已付費的 AI 計劃（Claude Pro 或 Max、Google AI Pro、ChatGPT Plus）可讀取及修改開啟中的試卷、檢查課程覆蓋，以及搜尋你的題目和歷屆試題；每項修改即時顯示，並可復原。不會傳送任何資料給我們。 -->
```
