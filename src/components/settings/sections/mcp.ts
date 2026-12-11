import { registerSettingsSection } from '@/settings/sections';
import { MCP_ENABLED } from '@/mcp/flag';
import { MCP_MESSAGES as m } from '@/components/mcp/messages';

/**
 * Settings → AI → Your AI app (k-0759; a part of the AI tab since k-0765, `mcp` still
 * deep-links there): the switch and the Connect steps. Desktop and develop builds only: a
 * browser lists no such part; the pane's own browser line is there should one be wanted later.
 */
registerSettingsSection({
  id: 'mcp',
  label: m.label,
  description: m.description,
  order: 10,
  within: 'ai',
  available: (env) => env.desktop && MCP_ENABLED,
  load: () => import('./mcpSection/McpSection'),
});
