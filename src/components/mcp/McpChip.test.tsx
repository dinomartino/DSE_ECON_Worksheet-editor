import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OFF, type McpStatus } from '@/mcp/status';
import { McpSectionView, type OneClickProps } from '@/components/settings/sections/mcpSection/McpSection';
import type { McpClientStatus } from '@/platform/mcp';
import { McpChipView } from './McpChip';

const chip = (s: Pick<McpStatus, 'running' | 'clients'>) => renderToStaticMarkup(<McpChipView {...s} />);
const pane = (desktop: boolean, status: McpStatus) =>
  renderToStaticMarkup(<McpSectionView desktop={desktop} enabled={status.running} onEnabled={() => {}} status={status} />);

describe('McpChip', () => {
  it('is absent until an AI app connects', () => {
    expect(chip(OFF)).toBe('');
    expect(chip({ running: true, clients: [] })).toBe('');
  });

  it('names the connected apps, never prints, and offers Disconnect', () => {
    const html = chip({ running: true, clients: [{ conn: 1, name: 'claude-ai', version: '1' }, { conn: 2, name: 'codex-mcp-client', version: '0' }] });
    expect(html).toContain('Claude, Codex connected');
    expect(html).toContain('min-[1440px]:flex');
    expect(html).toContain('data-print-hide');
    expect(html).toContain('aria-label="Disconnect"');
  });
});

describe('Settings → Your AI app', () => {
  it('in a browser says it is desktop only, with no switch', () => {
    const html = pane(false, OFF);
    expect(html).toContain('desktop app');
    expect(html).not.toContain('checkbox');
  });

  it('on desktop: the switch, then the Connect steps once the relay has started', () => {
    expect(pane(true, OFF)).toContain('Turn this on to connect Claude, Antigravity (Gemini) or Codex (ChatGPT).');
    const html = pane(true, { running: true, binary: '/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet', clients: [] });
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('Claude Desktop');
    expect(html).toContain('claude mcp add --scope user econ-studio');
    expect(html).toContain('On · no AI app connected yet');
  });

  const BIN = '/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet';
  const onePane = (props: OneClickProps) =>
    renderToStaticMarkup(
      <McpSectionView desktop enabled onEnabled={() => {}} status={{ running: true, binary: BIN, clients: [] }} {...props} />,
    );
  const rowHtml = (html: string, client: string) => {
    const start = html.indexOf(`data-mcp-client="${client}"`);
    return html.slice(start, html.indexOf('</li>', start));
  };

  it('one-click rows: Connect, Disconnect, Update, refusals, and the steps by hand', () => {
    const clients: McpClientStatus[] = [
      { client: 'claudeDesktop', file: '/Users/t/Library/Application Support/Claude/claude_desktop_config.json', state: 'absent' },
      { client: 'antigravity', file: '/Users/t/.gemini/config/mcp_config.json', state: 'other', command: '/gone', exists: false },
      { client: 'codex', file: '/Users/t/.codex/config.toml', state: 'connected' },
    ];
    const html = onePane({ clients, refusals: { claudeDesktop: { code: 'appLocation' } } });
    const claude = rowHtml(html, 'claudeDesktop');
    expect(claude).toContain('>Connect<');
    expect(claude).toContain('Move Econ Studio to your Applications folder');
    expect(claude).toContain('claude_desktop_config.json.econ-studio.bak');
    expect(claude).toContain('Add it by hand');
    expect(claude).toContain('&quot;--mcp&quot;');
    const agy = rowHtml(html, 'antigravity');
    expect(agy).toContain('>Update<');
    expect(agy).toContain('>Disconnect<');
    expect(agy).toContain('old copy of Econ Studio that is gone');
    const codex = rowHtml(html, 'codex');
    expect(codex).toContain('Connected. Restart the app if it is open.');
    expect(codex).toContain('>Disconnect<');
    expect(codex).not.toContain('>Connect<');
    // Claude Code stays a command to copy.
    expect(html).not.toContain('data-mcp-client="claudeCode"');
    expect(html).toContain('claude mcp add --scope user econ-studio');
    // What to say next, and that the AI app may ask first.
    expect(html).toContain('Then ask your AI app');
    expect(html).toContain('may ask you to allow each Econ Studio tool');
  });

  it('a busy row says so; an unreadable or missing app offers no write', () => {
    const html = onePane({
      clients: [
        { client: 'claudeDesktop', file: '/c.json', state: 'unreadable', reason: 'x' },
        { client: 'antigravity', file: '/a.json', state: 'notInstalled' },
        { client: 'codex', file: '/x.toml', state: 'absent' },
      ],
      busy: 'codex',
    });
    expect(rowHtml(html, 'claudeDesktop')).toContain('left it alone');
    expect(rowHtml(html, 'claudeDesktop')).not.toMatch(/>(Connect|Update|Disconnect)</);
    expect(rowHtml(html, 'antigravity')).toContain('Not found on this computer');
    expect(rowHtml(html, 'antigravity')).not.toContain('econ-studio.bak');
    expect(rowHtml(html, 'codex')).toContain('Working…');
  });
});

describe('Settings → Your AI app: the status line never reads as the switch off (u-fs32)', () => {
  const view = (enabled: boolean, status: McpStatus) =>
    renderToStaticMarkup(<McpSectionView desktop enabled={enabled} onEnabled={() => {}} status={status} />);

  it('on while the relay is still starting says starting, not Off', () => {
    const html = view(true, OFF);
    expect(html).toContain('checked=""');
    expect(html).toContain('On · starting…');
    expect(html).not.toContain('>Off<');
  });

  it('Off only when the switch is off', () => {
    const html = view(false, OFF);
    expect(html).not.toContain('checked=""');
    expect(html).toContain('>Off<');
  });

  it('a failed start keeps the switch on and shows the reason', () => {
    const html = view(true, { ...OFF, problem: 'failed', detail: 'socket path too long' });
    expect(html).toContain('checked=""');
    expect(html).toContain('On, but could not start');
    expect(html).toContain('Reason: socket path too long');
  });
});
