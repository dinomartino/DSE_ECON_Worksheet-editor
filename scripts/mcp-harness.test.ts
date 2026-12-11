/**
 * Hand-run harness for the local MCP server (k-0759, `docs/design/local-mcp.md` § Try it by
 * hand). It plays the app window: listens where the real relay would (a Unix socket in
 * `$MCP_HARNESS_DIR`, token and tool list beside it, same handshake as
 * `src-tauri/src/mcp/relay.rs`) and answers with the real tools over a sample paper in the
 * real editor store. It starts on the home page (no paper open) with three saved papers, so
 * list_worksheets, open_worksheet and create_worksheet can be tried (k-0759 follow-up, u-i01z).
 * The fourth, "S5 Market diagrams", is for ✦ Make diagrams (diagram_inputs / add_diagrams, k-0764):
 * an invented market figure as a picture with a part that draws on it, and a part that asks for a
 * diagram of its own.
 * Point a real AI client at the real binary (`<app> --mcp` with
 * `ECON_STUDIO_MCP_DIR=$MCP_HARNESS_DIR`) while it runs. macOS/Linux only.
 *
 *   MCP_HARNESS_DIR=/tmp/mcp-h MCP_HARNESS_SECONDS=300 npx vitest run scripts/mcp-harness.test.ts
 *
 * Every line in and out is appended to `$MCP_HARNESS_DIR/harness.log`; after each change the paper is
 * written to `$MCP_HARNESS_DIR/paper.json`.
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
import sharp from 'sharp';
import { createImageBlock, createParagraphBlock, createPart, createStructuredQuestion } from '@/model/factories';

/** An invented market (D and S crossing at E0), drawn as a picture the way an imported paper holds one. */
const MARKET_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">
<rect width="480" height="360" fill="#fff"/>
<g stroke="#000" stroke-width="2" fill="none"><path d="M60 30 V310 H450"/><path d="M90 60 L400 290"/><path d="M90 290 L400 60"/>
<path d="M60 175 H245 V310" stroke-dasharray="6 5" stroke-width="1.5"/></g>
<g font-family="Times New Roman, serif" font-size="20" fill="#000"><text x="12" y="28">Price</text><text x="400" y="340">Quantity</text>
<text x="405" y="300">D</text><text x="405" y="58">S</text><text x="250" y="168">E0</text><text x="28" y="181">P0</text><text x="236" y="332">Q0</text><text x="44" y="330">0</text></g></svg>`;

async function diagramPaper(): Promise<Worksheet> {
  const png = await sharp(Buffer.from(MARKET_SVG)).png().toBuffer();
  const picture = { ...createImageBlock(`data:image/png;base64,${png.toString('base64')}`, 360, 270), pictureWords: ['Price', 'Quantity', 'D', 'S', 'E0', 'P0', 'Q0', '0'] };
  const para = (en: string, zh: string) => createParagraphBlock(bi(en, zh));
  const fall = bi(
    'Bad weather reduces the supply of rice. The supply curve shifts to the left from S to S1. The new equilibrium is E1: the price rises from P0 to P1 and the quantity falls from Q0 to Q1.',
    '惡劣天氣令米的供應減少，供應曲線由 S 向左移至 S1。新均衡點為 E1：價格由 P0 上升至 P1，數量由 Q0 下降至 Q1。',
  );
  const q1 = { ...createStructuredQuestion(), blocks: [para('Figure 1 shows the market for rice.', '圖 1 顯示米的市場。'), picture], parts: [{ ...createPart(), blocks: [para('With the aid of Figure 1, explain the effect of bad weather on the price of rice.', '試以圖 1 解釋惡劣天氣對米價的影響。')], answer: fall }] };
  const tax = bi(
    'The tax raises the cost of production, so the supply curve shifts upward from S0 to S1 by the amount of the tax. The price rises from P0 to P1 and the quantity falls from Q0 to Q1.',
    '稅項令生產成本上升，供應曲線由 S0 向上移至 S1，移動幅度等於稅額。價格由 P0 上升至 P1，數量由 Q0 下降至 Q1。',
  );
  const q2 = { ...createStructuredQuestion(), blocks: [para('The government imposes a per-unit tax on cigarettes.', '政府向香煙徵收從量稅。')], parts: [{ ...createPart(), blocks: [para('With the aid of a diagram, explain the effect of the tax on the price of cigarettes.', '試以圖解釋此稅對香煙價格的影響。')], answer: tax }] };
  const base = samplePaper();
  return { ...base, id: 's5-diagrams', name: 'S5 Market diagrams', title: bi('Market diagrams', '市場圖表'), questions: [q1, q2], flow: [...base.flow.filter((f) => f.type !== 'question'), { type: 'question', id: q1.id }, { type: 'question', id: q2.id }] };
}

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
      ['s5-diagrams', await diagramPaper()],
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
      onChange: (change: unknown, committed: Worksheet) => {
        log(`notice ${JSON.stringify(change).slice(0, 200)}`);
        // The paper as the change left it, to look at afterwards (a diagram the AI drew, say).
        writeFileSync(path.join(dir, 'paper.json'), JSON.stringify(committed));
      },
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
