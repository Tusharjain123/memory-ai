import { describe, expect, it } from "vitest";
import { agentSetupSnippets, lastUsedLabel, sharingSummary } from "./agentSetup";

describe("agentSetupSnippets", () => {
  it("builds a Claude Code command and a JSON config with the bearer token", () => {
    const [claude, json] = agentSetupSnippets("https://api.example.com/mcp", "rwv_agent_abc");
    expect(claude!.text).toBe(
      'claude mcp add --transport http reweave https://api.example.com/mcp --header "Authorization: Bearer rwv_agent_abc"',
    );
    expect(JSON.parse(json!.text)).toEqual({
      mcpServers: { reweave: { url: "https://api.example.com/mcp", headers: { Authorization: "Bearer rwv_agent_abc" } } },
    });
  });
});

describe("sharingSummary", () => {
  it("describes what a connection can see", () => {
    expect(sharingSummary(true, 0)).toBe("All synced meetings");
    expect(sharingSummary(false, 0)).toBe("No meetings shared yet");
    expect(sharingSummary(false, 1)).toBe("1 meeting");
    expect(sharingSummary(false, 4)).toBe("4 meetings");
  });
});

describe("lastUsedLabel", () => {
  it("says when an agent last read Reweave", () => {
    expect(lastUsedLabel(null, () => "x")).toBe("Not used yet");
    expect(lastUsedLabel("2026-12-01T00:00:00Z", () => "2 days ago")).toBe("Last used 2 days ago");
  });
});
