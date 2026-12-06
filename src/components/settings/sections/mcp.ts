import { registerSettingsSection } from '@/settings/sections';
import { MCP_ENABLED } from '@/mcp/flag';
import { MCP_MESSAGES as m } from '@/components/mcp/messages';

/**
 * Settings → Your AI app (k-0759): the switch and the Connect steps. Desktop and develop builds
 * only: a browser lists no such section (the browser section list is pinned by the language
 * and terms tests); the pane's own browser line is there should one be wanted later.
 */
registerSettingsSection({
  id: 'mcp',
  label: m.label,
  hint: m.hint,
  description: m.description,
  order: 36,
  available: (env) => env.desktop && MCP_ENABLED,
  load: () => import('./mcpSection/McpSection'),
});
