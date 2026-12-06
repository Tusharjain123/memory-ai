/** Setup text the user pastes into their agent after connecting it to Reweave. */

export type AgentSetup = { label: string; text: string };

export function agentSetupSnippets(mcpUrl: string, token: string): AgentSetup[] {
  const json = JSON.stringify(
    { mcpServers: { reweave: { url: mcpUrl, headers: { Authorization: `Bearer ${token}` } } } },
    null,
    2,
  );
  return [
    {
      label: "Claude Code",
      text: `claude mcp add --transport http reweave ${mcpUrl} --header "Authorization: Bearer ${token}"`,
    },
    { label: "Cursor and other MCP clients (JSON)", text: json },
  ];
}

/** "3 meetings", "All synced meetings", "No meetings yet". */
export function sharingSummary(shareAll: boolean, count: number): string {
  if (shareAll) return "All synced meetings";
  if (count === 0) return "No meetings shared yet";
  return count === 1 ? "1 meeting" : `${count} meetings`;
}

/** Shown on each connection card. */
export function lastUsedLabel(lastUsedAt: string | null, relative: (iso: string) => string): string {
  return lastUsedAt ? `Last used ${relative(lastUsedAt)}` : "Not used yet";
}
