import { NO_PAPER, failure } from './results';
import { MCP_TOOLS } from './tools';
import { ensureOpen } from './tools/library';
import { toolDefinition, type ImageContent, type McpTool, type TextContent, type ToolContext, type ToolResult } from './types';

/**
 * The MCP server's page half (k-0759). The `--mcp` bridge answers `initialize` and `ping`
 * itself and passes `tools/list` and `tools/call` here, one JSON-RPC line each; the reply
 * line goes back through `mcp_reply`. Notifications get no reply. A tool that throws becomes
 * an `isError` result, never a broken connection.
 */

type Id = string | number;
interface Request {
  id?: Id;
  method?: string;
  params?: { name?: unknown; arguments?: unknown };
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const reply = (id: Id, result: unknown) => JSON.stringify({ jsonrpc: '2.0', id, result });
const error = (id: Id | null, code: number, message: string) => JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } });

/** What a paper tool's schema gains: the paper to work on, opened first if need be. */
export const WORKSHEET_ID_SCHEMA = {
  type: 'string',
  description: 'Optional: the paper to work on (an id from list_worksheets). Opened in the editor first if it is not the open one.',
};

export function toolList(tools: readonly McpTool[] = MCP_TOOLS) {
  return tools.map((tool) => {
    const definition = toolDefinition(tool);
    if (!tool.needsPaper) return definition;
    const schema = definition.inputSchema as { properties?: Record<string, unknown> };
    return { ...definition, inputSchema: { ...definition.inputSchema, properties: { ...(schema.properties ?? {}), worksheet_id: WORKSHEET_ID_SCHEMA } } };
  });
}

export async function runTool(tool: McpTool, given: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const { worksheet_id: wanted, ...args } = given;
  try {
    // A paper tool may name its paper: opened first, the way open_worksheet does (u-i01z).
    if (tool.needsPaper && typeof wanted === 'string' && wanted.trim()) {
      const refused = await ensureOpen(wanted.trim(), ctx);
      if (refused) return refused;
    }
    if (tool.needsPaper && !ctx.editorOpen()) return NO_PAPER;
    return await tool.run(tool.needsPaper ? args : given, ctx);
  } catch (cause) {
    const why = cause instanceof Error ? cause.message : String(cause);
    return failure(`Econ Studio could not do that: ${why}`, `Econ Studio 未能完成：${why}`);
  }
}

/** A result as MCP sends it: its pictures after its text, in `content`. */
export function wire(result: ToolResult): Omit<ToolResult, 'images' | 'content'> & { content: Array<TextContent | ImageContent> } {
  const { images, ...rest } = result;
  if (!images?.length) return rest;
  return { ...rest, content: [...rest.content, ...images.flatMap(({ label, image }) => [{ type: 'text' as const, text: label }, image])] };
}

/** One line in, the reply line out (null for a notification or a response). */
export async function handleMcpMessage(line: string, ctx: ToolContext, tools: readonly McpTool[] = MCP_TOOLS): Promise<string | null> {
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return error(null, -32700, 'Parse error');
  }
  if (!isObject(message)) return error(null, -32600, 'Invalid Request');
  const request = message as Request;
  if (request.id === undefined || request.id === null || typeof request.method !== 'string') return null;
  const id = request.id;
  switch (request.method) {
    case 'tools/list':
      return reply(id, { tools: toolList(tools) });
    case 'tools/call': {
      const name = request.params?.name;
      const tool = tools.find((t) => t.name === name);
      if (!tool) return error(id, -32602, `Unknown tool: ${String(name)}`);
      const args = request.params?.arguments ?? {};
      if (!isObject(args)) return error(id, -32602, 'Tool arguments must be an object');
      return reply(id, wire(await runTool(tool, args, ctx)));
    }
    case 'ping':
      return reply(id, {});
    default:
      return error(id, -32601, 'Method not found');
  }
}
