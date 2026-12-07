/**
 * Hand-run harness for the local MCP server (k-0759, `docs/design/local-mcp.md` § Try it by
 * hand). It plays the app window: listens where the real relay would (a Unix socket in
 * `$MCP_HARNESS_DIR`, token and tool list beside it, same handshake as
 * `src-tauri/src/mcp/relay.rs`) and answers with the real tools over a sample paper in the
 * real editor store. It starts on the home page (no paper open) with three saved papers, so
 * list_worksheets, open_worksheet and create_worksheet can be tried (k-0759 follow-up, u-i01z).
 * Point a real AI client at the real binary (`<app> --mcp` with
 * `ECON_STUDIO_MCP_DIR=$MCP_HARNESS_DIR`) while it runs. macOS/Linux only.
 *
 *   MCP_HARNESS_DIR=/tmp/mcp-h MCP_HARNESS_SECONDS=300 npx vitest run scripts/mcp-harness.test.ts
 *
 * Every line in and out is appended to `$MCP_HARNESS_DIR/harness.log`.
 */
import { appendFileSync, chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { describe, it } from 'vitest';
import { handleMcpMessage, toolList } from '@/mcp/server';
import { rowsOf } from '@/library/indexer';
import { openInStore, samplePaper } from '@/mcp/testKit';
import { keepCoverageReport } from '@/store/coverageReports';
import { useWorksheetStore } from '@/store/worksheetStore';
import { bi } from '@/model/text';
import type { Worksheet } from '@/model/types';
import type { WorksheetSummary } from '@/storage/types';
import type { LibraryAccess } from '@/mcp/types';

const dir = process.env.MCP_HARNESS_DIR ?? '';
const seconds = Number(process.env.MCP_HARNESS_SECONDS ?? 120);

describe.skipIf(!dir)('MCP harness (hand-run)', () => {
  it('serves the sample paper until the time is up', async () => {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const log = (line: string) => appendFileSync(path.join(dir, 'harness.log'), `${new Date().toISOString()} ${line}\n`);
    const token = randomBytes(32).toString('hex');
    const socketPath = path.join(dir, 's.sock');
    rmSync(socketPath, { force: true });
    writeFileSync(path.join(dir, 'tools.json'), JSON.stringify(toolList()), { mode: 0o600 });
    const paper = { ...samplePaper(), id: 'unit-test', name: 'S5 Unit test' };
    const saved = new Map<string, Worksheet>([
      [paper.id, paper],
      ['s4-quiz', { ...samplePaper(), id: 's4-quiz', name: 'S4 Quiz 3', title: bi('Quiz 3', '小測 3') }],
      ['s6-mock', { ...samplePaper(), id: 's6-mock', name: 'S6 Mock Paper 1', title: bi('Mock Paper 1', '模擬試卷一') }],
    ]);
    let rows: WorksheetSummary[] = [...saved.values()].map((w, i) => ({ id: w.id, title: w.name ?? '', updatedAt: `2026-12-0${7 - i}T09:00:00Z`, questionCount: w.questions.length }));
    let open = false;
    const show = (w: Worksheet) => {
      open = true;
      useWorksheetStore.getState().replaceWorksheet(w);
      log(`window shows "${w.name}"`);
    };
    const library: LibraryAccess = {
      list: async () => ({ rows, folders: { folders: [{ id: 'f1', name: 'S5 Economics' }], assignments: { [paper.id]: 'f1' } } }),
      open: async (id) => {
        const w = saved.get(id);
        if (!w) return 'missing';
        show(w);
        return 'opened';
      },
      create: async (made, { partner }) => {
        for (const w of partner ? [partner, made] : [made]) {
          saved.set(w.id, w);
          rows = [{ id: w.id, title: w.name ?? '', updatedAt: new Date().toISOString(), questionCount: 0 }, ...rows];
        }
        show(made);
      },
    };
    const ctx = {
      ...openInStore(paper),
      // The home page: nothing open until the AI opens or makes a paper.
      editorOpen: () => open,
      library,
      onChange: (change: unknown) => log(`notice ${JSON.stringify(change).slice(0, 200)}`),
      // Kept in the store only (no disk); the bank is the sample paper, past papers not downloaded.
      coverage: { keep: (record: Parameters<typeof keepCoverageReport>[0]) => keepCoverageReport(record, { load: async () => paper, save: async () => undefined }) },
      bank: { mine: async () => rowsOf(paper), past: async () => undefined },
    };

    const serve = (socket: Socket) => {
      let greeted = false;
      const lines = createInterface({ input: socket });
      lines.on('line', (line) => {
        if (!greeted) {
          const hello = JSON.parse(line) as { hello?: number; token?: string; client?: { name?: string } };
          greeted = hello.hello === 1 && hello.token === token;
          socket.write(greeted ? '{"ok":true}\n' : '{"ok":false}\n');
          log(`hello ${greeted ? 'ok' : 'REFUSED'} ${JSON.stringify(hello.client ?? null)}`);
          if (!greeted) socket.end();
          return;
        }
        log(`in  ${line}`);
        void handleMcpMessage(line, { ...ctx, clientName: 'harness' }).then((out) => {
          if (out === null) return;
          log(`out ${out.slice(0, 400)}`);
          socket.write(`${out}\n`);
        });
      });
    };

    const server = createServer(serve);
    await new Promise<void>((resolve) => server.listen(socketPath, resolve));
    chmodSync(socketPath, 0o600);
    writeFileSync(path.join(dir, 'token'), token, { mode: 0o600 });
    log(`listening for ${seconds}s on ${socketPath}`);
    await new Promise((r) => setTimeout(r, seconds * 1000));
    server.close();
    rmSync(path.join(dir, 'token'), { force: true });
    log(`stopped; undo steps in the store: ${useWorksheetStore.getState().canUndo() ? 'some' : 'none'}`);
  }, (seconds + 30) * 1000);
});
