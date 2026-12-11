import { bool } from './validators';
import type { SettingsSchema } from './types';

/**
 * Settings → Your AI app (k-0759): "Let my AI app use Econ Studio". Off by default; while
 * off, the app listens for nothing. Desktop only, develop builds only (`mcp/flag.ts`).
 */
export interface McpSettings {
  enabled: boolean;
}

export const MCP_SETTINGS: SettingsSchema<McpSettings> = {
  section: 'mcp',
  version: 1,
  storageKey: 'econgen.settings.mcp',
  defaults: () => ({ enabled: false }),
  fields: { enabled: bool },
};
