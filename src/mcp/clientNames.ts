/**
 * A client's name for people, from the `clientInfo.name` it sends. Product names stay
 * English in both languages. Unknown names show as sent.
 */
const KNOWN: ReadonlyArray<[RegExp, string]> = [
  [/^claude-code/i, 'Claude Code'],
  [/claude/i, 'Claude'],
  [/codex|chatgpt|openai/i, 'Codex'],
  [/antigravity|gemini|agy/i, 'Antigravity'],
];

export function clientLabel(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'AI app';
  return KNOWN.find(([pattern]) => pattern.test(trimmed))?.[1] ?? trimmed;
}
