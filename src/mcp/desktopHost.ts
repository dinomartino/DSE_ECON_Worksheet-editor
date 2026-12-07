import { bankRowsNow } from '@/library/useBank';
import { savedCoverageReports } from '@/model/coverageReports';
import { listedTopics, usePastPaperBank } from '@/pastpapers/bank';
import { deleteCoverageReport, keepCoverageReport } from '@/store/coverageReports';
import { mcpClients, mcpConnect, mcpReply, mcpStart, mcpStop, mcpSwitch, onMcpCall, onMcpClients } from '@/platform/mcp';
import { CLIENT_NAMES } from './connect';
import { repairMoved } from './oneClick';
import { useMcpStatus } from './status';
import { MCP_SETTINGS } from '@/settings/mcp';
import { appSettings } from '@/settings/store';
import { useWorksheetStore } from '@/store/worksheetStore';
import { disconnectAiApp } from '@/components/mcp/disconnect';
import { MCP_MESSAGES } from '@/components/mcp/messages';
import { changeNotice } from '@/components/mcp/notices';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { useAppDialogs } from '@/store/appDialogs';
import { startMcpHost } from './host';
import type { LibraryAccess } from './types';

/** The host on the real relay, settings and editor store. Loaded by `EditorHost` on desktop only. */
/** Econ Studio moved since Connect: point the old entries at this copy, once per start. */
async function repairLinks(): Promise<void> {
  const fixed = await repairMoved(await mcpClients(), mcpConnect);
  if (!fixed.length) return;
  const m = resolveMessages(MCP_MESSAGES, uiLanguage());
  useAppDialogs.getState().notify(m.movedNotice(fixed.map((c) => CLIENT_NAMES[c]).join(', ')));
}

export function startDesktopMcpHost({ isEditorOpen, library }: { isEditorOpen: () => boolean; library: LibraryAccess }): () => void {
  const unwatch = useMcpStatus.subscribe((now, before) => {
    if (now.running && !before.running) void repairLinks().catch(() => undefined);
  });
  const stop = startMcpHost({
    platform: { start: mcpStart, reply: mcpReply, stop: mcpStop, onCall: onMcpCall, onClients: onMcpClients, saved: mcpSwitch },
    enabled: {
      enabled: () => appSettings.read(MCP_SETTINGS).enabled,
      subscribe: (listener) => appSettings.subscribe(MCP_SETTINGS, listener),
      set: (on) => appSettings.write(MCP_SETTINGS, { enabled: on }),
    },
    context: {
      state: () => useWorksheetStore.getState(),
      editorOpen: isEditorOpen,
      library,
      // Each write says what it did, with Undo while it is still the last change (u-ql9k).
      coverage: { keep: keepCoverageReport },
      bank: {
        mine: bankRowsNow,
        past: async () => {
          const bank = usePastPaperBank.getState();
          await bank.open().catch(() => undefined);
          const manifest = usePastPaperBank.getState().manifest;
          return manifest?.search ? { rows: manifest.search, topics: listedTopics(manifest) } : undefined;
        },
      },
      onChange: (change, committed, name) => {
        const m = resolveMessages(MCP_MESSAGES, uiLanguage());
        if (change.kind === 'coverage') {
          // A kept check is not an edit of the paper: Undo deletes it, as the report list does.
          const { record } = change;
          const kept = () => savedCoverageReports(useWorksheetStore.getState().worksheet).some((r) => r.id === record.id);
          useAppDialogs.getState().notify(changeNotice(change, name, m), {
            label: m.undo,
            run: () => {
              if (kept()) void deleteCoverageReport(record);
            },
            live: kept,
          });
          return;
        }
        // Opening or making a paper is not an edit: nothing to undo (the paper left is saved).
        if (change.kind === 'opened' || change.kind === 'created') {
          useAppDialogs.getState().notify(changeNotice(change, name, m));
          return;
        }
        const onTop = () => useWorksheetStore.getState().worksheet === committed;
        useAppDialogs.getState().notify(changeNotice(change, name, m), {
          label: m.undo,
          run: () => {
            if (onTop()) useWorksheetStore.getState().undo();
          },
          live: onTop,
        });
      },
    },
    onConnected: (label) => {
      const m = resolveMessages(MCP_MESSAGES, uiLanguage());
      useAppDialogs.getState().notify(m.connectedNotice(label), {
        label: m.disconnect,
        run: disconnectAiApp,
        live: () => appSettings.read(MCP_SETTINGS).enabled,
      });
    },
  });
  return () => {
    unwatch();
    stop();
  };
}
