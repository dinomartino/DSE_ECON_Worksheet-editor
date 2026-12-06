import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OFF, type McpStatus } from '@/mcp/status';
import { McpSectionView } from '@/components/settings/sections/mcpSection/McpSection';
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
    expect(pane(true, OFF)).toContain('Turn on the switch above');
    const html = pane(true, { running: true, binary: '/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet', clients: [] });
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('Claude Desktop');
    expect(html).toContain('claude mcp add --scope user econ-studio');
    expect(html).toContain('On · no AI app connected yet');
  });
});
