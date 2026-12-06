import { registerSettingsSection } from '@/settings/sections';
import { MCP_ENABLED } from '@/mcp/flag';
import { MCP_MESSAGES as m } from '@/components/mcp/messages';

/** Settings → Your AI app (k-0759): the switch and the Connect steps. Desktop, develop builds only. */
registerSettingsSection({
  id: 'mcp',
  label: m.label,
  hint: m.hint,
  description: m.description,
  order: 36,
  available: (env) => env.desktop && MCP_ENABLED,
  load: () => import('./mcpSection/McpSection'),
});
