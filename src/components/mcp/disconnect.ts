import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { MCP_SETTINGS } from '@/settings/mcp';
import { appSettings } from '@/settings/store';
import { useAppDialogs } from '@/store/appDialogs';
import { MCP_MESSAGES } from './messages';

/**
 * Disconnect (the chip's ✕, the connected notice's button): the Settings switch goes off, so
 * every connection closes. Said in a notice with Turn on again, because a ✕ that quietly turns
 * a setting off reads later as the setting having turned itself off (u-fs32).
 */
export function disconnectAiApp(): void {
  if (!appSettings.read(MCP_SETTINGS).enabled) return;
  appSettings.write(MCP_SETTINGS, { enabled: false });
  const m = resolveMessages(MCP_MESSAGES, uiLanguage());
  useAppDialogs.getState().notify(m.disconnectedNotice, {
    label: m.turnOnAgain,
    run: () => appSettings.write(MCP_SETTINGS, { enabled: true }),
    live: () => !appSettings.read(MCP_SETTINGS).enabled,
  });
}
