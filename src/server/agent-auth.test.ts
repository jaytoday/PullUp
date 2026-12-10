import { describe, expect, it } from "vitest";
import { migrateDb } from "@/lib/db/client";
import {
  authenticateApiKey,
  createAgentHandoff,
  exchangeHandoffToken,
  getAgentHandoffStatus,
  HandoffExchangeError,
  listApiKeysForUser,
  revokeApiKeyForUser,
} from "./agent-auth";
import { pullUpAgentGuide, pullUpSkillsIndex, readPullUpSkillMarkdown } from "./agent-docs";

describe("PullUp agent discovery and token handoff", () => {
  it("builds public discovery manifest, skill markdown, and per-agent install guides without secrets", () => {
    const index = pullUpSkillsIndex();
    expect(index.skills[0]?.name).toBe("pullup");
    expect(index.skills[0]?.files).toContain("SKILL.md");

    const skill = readPullUpSkillMarkdown();
    expect(skill).toContain("name: pullup");
    expect(skill).toContain("npx @pullup/cli");

    const guide = pullUpAgentGuide("claude-code", "https://pullup.ai");
    expect(guide).toContain("npx skills add https://docs.pullup.ai");
    expect(guide).toContain("claude mcp add pullup -- npx -y @pullup/cli mcp");
  });

  it("exchanges a single-use setup token once for a scoped API key and supports revocation", async () => {
    await migrateDb();
    const userId = `test-user-${Date.now()}`;
    const created = await createAgentHandoff(userId, "setup");
    expect(created.token.startsWith("pu_tok_")).toBe(true);

    const before = await getAgentHandoffStatus(created.id, userId);
    expect(before?.connected).toBe(false);
    expect(before?.expired).toBe(false);

    const exchanged = await exchangeHandoffToken(`Bearer ${created.token}`, { agent: "claude-code" });
    expect(exchanged.apiKey.startsWith("pullup_")).toBe(true);
    expect(exchanged.scopes).toEqual(["read", "config:write"]);

    // Second exchange of the same single-use token must fail with 409.
    await expect(exchangeHandoffToken(`Bearer ${created.token}`)).rejects.toThrow(HandoffExchangeError);

    const after = await getAgentHandoffStatus(created.id, userId);
    expect(after?.connected).toBe(true);
    expect(after?.connectedAgent).toBe("claude-code");

    const req = new Request("http://localhost:3500/api/v1/runs", {
      headers: { authorization: `Bearer ${exchanged.apiKey}` },
    });
    const authed = await authenticateApiKey(req, "read");
    expect(authed?.userId).toBe(userId);

    const keys = await listApiKeysForUser(userId);
    expect(keys.length).toBe(1);
    const revoked = await revokeApiKeyForUser(keys[0]!.id, userId);
    expect(revoked).toBe(true);

    const afterRevoke = await authenticateApiKey(req, "read");
    expect(afterRevoke).toBeNull();
  });
});
