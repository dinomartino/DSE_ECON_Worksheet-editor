import { mcpReply, mcpStart, mcpStop, onMcpCall, onMcpClients } from '@/platform/mcp';
import { MCP_SETTINGS } from '@/settings/mcp';
import { appSettings } from '@/settings/store';
import { useWorksheetStore } from '@/store/worksheetStore';
import { startMcpHost } from './host';

/** The host on the real relay, settings and editor store. Loaded by `EditorHost` on desktop only. */
export function startDesktopMcpHost({ isEditorOpen }: { isEditorOpen: () => boolean }): () => void {
  return startMcpHost({
    platform: { start: mcpStart, reply: mcpReply, stop: mcpStop, onCall: onMcpCall, onClients: onMcpClients },
    enabled: {
      enabled: () => appSettings.read(MCP_SETTINGS).enabled,
      subscribe: (listener) => appSettings.subscribe(MCP_SETTINGS, listener),
    },
    context: { state: () => useWorksheetStore.getState(), editorOpen: isEditorOpen },
  });
}
