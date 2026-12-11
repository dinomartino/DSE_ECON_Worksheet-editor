import { describe, expect, it } from 'vitest';
import { clientLabel } from './clientNames';

describe('clientLabel', () => {
  it('names the known clients and keeps unknown names', () => {
    expect(clientLabel('claude-ai')).toBe('Claude');
    expect(clientLabel('claude-code')).toBe('Claude Code');
    expect(clientLabel('codex-mcp-client')).toBe('Codex');
    expect(clientLabel('antigravity')).toBe('Antigravity');
    expect(clientLabel('cursor-vscode')).toBe('cursor-vscode');
    expect(clientLabel('  ')).toBe('AI app');
  });
});
