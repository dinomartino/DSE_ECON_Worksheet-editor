import { describe, expect, it } from 'vitest';
import { CLIENT_IDS, connectStep, osOf, SERVER_NAME } from './connect';

const MAC = '/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet';
const WIN = 'C:\\Program Files\\Econ Studio\\econ-worksheet.exe';

describe('Connect steps', () => {
  it('Claude Desktop and Antigravity get a JSON mcpServers entry launching the app with --mcp', () => {
    for (const client of ['claudeDesktop', 'antigravity'] as const) {
      const step = connectStep(client, WIN, 'windows');
      expect(JSON.parse(step.snippet)).toEqual({ mcpServers: { [SERVER_NAME]: { command: WIN, args: ['--mcp'] } } });
    }
    expect(connectStep('claudeDesktop', MAC, 'mac').file).toBe('~/Library/Application Support/Claude/claude_desktop_config.json');
    expect(connectStep('claudeDesktop', WIN, 'windows').file).toBe('%APPDATA%\\Claude\\claude_desktop_config.json');
    expect(connectStep('antigravity', MAC, 'mac').file).toBe('~/.gemini/config/mcp_config.json');
  });

  it('Codex gets a TOML table; a Windows path stays unescaped in a literal string', () => {
    expect(connectStep('codex', WIN, 'windows').snippet).toBe(
      `[mcp_servers.${SERVER_NAME}]\ncommand = 'C:\\Program Files\\Econ Studio\\econ-worksheet.exe'\nargs = ["--mcp"]`,
    );
    expect(connectStep('codex', "/Users/o'neil/econ", 'mac').snippet).toContain(`command = "/Users/o'neil/econ"`);
    expect(connectStep('codex', MAC, 'mac').file).toBe('~/.codex/config.toml');
  });

  it('Claude Code gets one command with the path quoted', () => {
    expect(connectStep('claudeCode', MAC, 'mac').snippet).toBe(`claude mcp add --scope user ${SERVER_NAME} -- "${MAC}" --mcp`);
    expect(connectStep('claudeCode', MAC, 'mac').file).toBeUndefined();
  });

  it('every client has a step', () => {
    for (const client of CLIENT_IDS) expect(connectStep(client, MAC, 'mac').snippet).toContain('--mcp');
  });

  it('reads the OS, Mac before Windows ("Darwin" contains "win")', () => {
    expect(osOf('MacIntel Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('mac');
    expect(osOf('Darwin')).toBe('mac');
    expect(osOf('Win32 Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
    expect(osOf('Linux x86_64')).toBe('linux');
  });
});
