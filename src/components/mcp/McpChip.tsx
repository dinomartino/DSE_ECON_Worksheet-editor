'use client';

import { CloseIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import { clientLabel } from '@/mcp/clientNames';
import { MCP_ENABLED } from '@/mcp/flag';
import { useMcpStatus, type McpStatus } from '@/mcp/status';
import { MCP_SETTINGS } from '@/settings/mcp';
import { appSettings } from '@/settings/store';
import { useAppDialogs } from '@/store/appDialogs';
import { MCP_MESSAGES } from './messages';

/**
 * "Claude connected" on the editor's bar while the teacher's AI app is connected (k-0759).
 * The name opens Settings → Your AI app; ✕ is Disconnect: the switch goes off, every
 * connection closes and the token is dropped. Absent otherwise; never printed. Only from
 * 1440 px: below that the bar is full (Export would be pushed off), and the notice on
 * connecting (`desktopHost.ts`) says it instead, with its own Disconnect.
 */
export function McpChip() {
  const { running, clients } = useMcpStatus();
  return <McpChipView running={running} clients={clients} />;
}

export function McpChipView({ running, clients }: Pick<McpStatus, 'running' | 'clients'>) {
  const m = useMessages(MCP_MESSAGES);
  if (!MCP_ENABLED || !running || !clients.length) return null;
  const names = [...new Set(clients.map((c) => clientLabel(c.name)))].join(', ');
  return (
    <span
      data-print-hide
      data-mcp-chip
      className="hidden shrink-0 items-center gap-1 rounded-full border border-ok-line bg-ok-soft py-0.5 pl-2 pr-0.5 text-[11px] text-ink min-[1440px]:flex"
    >
      <span aria-hidden className="size-1.5 rounded-full bg-ok" />
      <button
        type="button"
        onClick={() => useAppDialogs.getState().openSettings({ section: 'mcp' })}
        className="cursor-pointer rounded px-0.5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {m.chip(names)}
      </button>
      <button
        type="button"
        aria-label={m.disconnect}
        title={m.disconnect}
        onClick={() => appSettings.write(MCP_SETTINGS, { enabled: false })}
        className="grid size-4 cursor-pointer place-items-center rounded-full text-ink-muted hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <CloseIcon size={10} />
      </button>
    </span>
  );
}
