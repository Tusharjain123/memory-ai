import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { memoryIdFromDigest, memoryIdSeed, storedEntityId } from "./storageIds";

describe("storedEntityId", () => {
  it("namespaces repeated AI IDs by conversation and entity type", () => {
    expect(storedEntityId("conversation-a", "segment", "1"))
      .not.toBe(storedEntityId("conversation-b", "segment", "1"));
    expect(storedEntityId("conversation-a", "decision", "1"))
      .not.toBe(storedEntityId("conversation-a", "action", "1"));
  });
});

describe("memoryIdFromDigest", () => {
  const idFor = (externalId: string) =>
    memoryIdFromDigest(createHash("sha256").update(memoryIdSeed(externalId)).digest("hex"));

  it("gives every device the same UUID for the same delivered meeting", () => {
    const external = "meeting_recording:76654dfa-e928-4079-84b6-4b341676b4e4:c67507ad-21be-4afa-b4c4-a9f49d9e8a2e";
    expect(idFor(external)).toBe(idFor(external));
    expect(idFor(external)).not.toBe(idFor(`${external}x`));
    expect(idFor(external)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
