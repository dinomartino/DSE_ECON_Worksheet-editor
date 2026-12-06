/**
 * The Connect steps for each AI app (k-0759): where its config lives and the exact entry
 * that launches this app's binary with `--mcp`. Pure, so the snippets are tested; the
 * pane shows them with Copy. Paths and formats checked 2026-12-06 against each vendor's docs
 * (`docs/design/local-mcp.md` § Clients).
 */

export type ClientId = 'claudeDesktop' | 'claudeCode' | 'antigravity' | 'codex';
export type Os = 'mac' | 'windows' | 'linux';

export const SERVER_NAME = 'econ-studio';
export const CLIENT_IDS: readonly ClientId[] = ['claudeDesktop', 'claudeCode', 'antigravity', 'codex'];

/** Product names stay English in both languages. */
export const CLIENT_NAMES: Record<ClientId, string> = {
  claudeDesktop: 'Claude Desktop',
  claudeCode: 'Claude Code',
  antigravity: 'Antigravity',
  codex: 'Codex / ChatGPT desktop',
};

export interface ConnectStep {
  client: ClientId;
  /** The file to edit, as the teacher would find it; absent for a command. */
  file?: string;
  /** What to paste: the file entry, or the command to run. */
  snippet: string;
  kind: 'json' | 'toml' | 'command';
}

const jsonEntry = (binary: string) =>
  JSON.stringify({ mcpServers: { [SERVER_NAME]: { command: binary, args: ['--mcp'] } } }, null, 2);

/** TOML literal string: no escapes, so a Windows path stays as it is. Falls back to a basic string with a quote in it. */
function tomlString(text: string): string {
  if (!text.includes("'") && !/[\n\r]/.test(text)) return `'${text}'`;
  return JSON.stringify(text);
}

const quoted = (path: string) => `"${path.replace(/"/g, '\\"')}"`;

export function claudeDesktopFile(os: Os): string {
  if (os === 'windows') return '%APPDATA%\\Claude\\claude_desktop_config.json';
  if (os === 'mac') return '~/Library/Application Support/Claude/claude_desktop_config.json';
  return '~/.config/Claude/claude_desktop_config.json';
}

export function antigravityFile(os: Os): string {
  return os === 'windows' ? '%USERPROFILE%\\.gemini\\config\\mcp_config.json' : '~/.gemini/config/mcp_config.json';
}

export function codexFile(os: Os): string {
  return os === 'windows' ? '%USERPROFILE%\\.codex\\config.toml' : '~/.codex/config.toml';
}

export function connectStep(client: ClientId, binary: string, os: Os): ConnectStep {
  switch (client) {
    case 'claudeDesktop':
      return { client, file: claudeDesktopFile(os), snippet: jsonEntry(binary), kind: 'json' };
    case 'antigravity':
      return { client, file: antigravityFile(os), snippet: jsonEntry(binary), kind: 'json' };
    case 'codex':
      return {
        client,
        file: codexFile(os),
        snippet: `[mcp_servers.${SERVER_NAME}]\ncommand = ${tomlString(binary)}\nargs = ["--mcp"]`,
        kind: 'toml',
      };
    case 'claudeCode':
      return { client, snippet: `claude mcp add --scope user ${SERVER_NAME} -- ${quoted(binary)} --mcp`, kind: 'command' };
  }
}

/** From `navigator.platform` + `userAgent`. Mac first: /win/i would match "Darwin". */
export function osOf(platform: string): Os {
  if (/Mac|Darwin/i.test(platform)) return 'mac';
  if (/Windows|Win32|Win64/.test(platform)) return 'windows';
  return 'linux';
}
