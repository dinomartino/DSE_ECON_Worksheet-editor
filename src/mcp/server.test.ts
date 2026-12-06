import { describe, expect, it } from 'vitest';
import { handleMcpMessage, toolList } from './server';
import { MCP_TOOLS } from './tools';
import type { McpTool, ToolContext } from './types';
import { openInStore, samplePaper } from './testKit';

const call = (name: string, args: unknown = {}, id: number | string = 1) =>
  JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });

async function ask(line: string, ctx: ToolContext, tools?: readonly McpTool[]) {
  const out = await handleMcpMessage(line, ctx, tools);
  return out === null ? null : JSON.parse(out);
}

describe('MCP server (page half)', () => {
  const ctx = openInStore(samplePaper());

  it('lists every tool with a name, description and object schema, and nothing else', async () => {
    const reply = await ask(JSON.stringify({ jsonrpc: '2.0', id: 'l', method: 'tools/list' }), ctx);
    expect(reply.id).toBe('l');
    expect(reply.result.tools.map((t: { name: string }) => t.name)).toEqual(MCP_TOOLS.map((t) => t.name));
    for (const tool of reply.result.tools) {
      expect(Object.keys(tool).sort()).toEqual(['annotations', 'description', 'inputSchema', 'name', 'title']);
      expect(tool.name).toMatch(/^[a-z][a-z_]{2,40}$/);
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.description.length).toBeGreaterThan(40);
    }
  });

  it('tool names are unique', () => {
    const names = toolList().map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('answers a call with a text result and structured content', async () => {
    const reply = await ask(call('get_paper', {}, 7), ctx);
    expect(reply.id).toBe(7);
    expect(reply.result.isError).toBeUndefined();
    expect(JSON.parse(reply.result.content[0].text)).toEqual(reply.result.structuredContent);
  });

  it('refuses an unknown tool and non-object arguments as JSON-RPC errors', async () => {
    expect((await ask(call('delete_everything'), ctx)).error.code).toBe(-32602);
    expect((await ask(call('get_paper', [1, 2]), ctx)).error.code).toBe(-32602);
  });

  it('gives notifications and responses no reply, and bad JSON a parse error', async () => {
    expect(await ask(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), ctx)).toBeNull();
    expect(await ask(JSON.stringify({ jsonrpc: '2.0', id: 3, result: {} }), ctx)).toBeNull();
    expect((await ask('{nope', ctx)).error.code).toBe(-32700);
    expect((await ask('[1]', ctx)).error.code).toBe(-32600);
    expect((await ask(JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'resources/list' }), ctx)).error.code).toBe(-32601);
  });

  it('says to open a paper when the editor shows the start screen', async () => {
    const closed = { ...ctx, editorOpen: () => false };
    const reply = await ask(call('get_paper'), closed);
    expect(reply.result.isError).toBe(true);
    expect(reply.result.content[0].text).toMatch(/No paper is open.*試卷/);
  });

  it('turns a throwing tool into an isError result, never a dropped call', async () => {
    const broken: McpTool = {
      ...MCP_TOOLS[0]!,
      name: 'broken',
      run: () => {
        throw new Error('boom');
      },
    };
    const reply = await ask(call('broken'), ctx, [broken]);
    expect(reply.result.isError).toBe(true);
    expect(reply.result.content[0].text).toContain('boom');
  });
});
