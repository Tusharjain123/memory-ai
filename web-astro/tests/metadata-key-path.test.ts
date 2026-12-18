import { test } from "node:test";
import assert from "node:assert/strict";
import { metadataKeyTarget } from "../src/lib/metadata-key-path.ts";

test("maps vinext metadata keys back to the page", () => {
  assert.equal(metadataKeyTarget("/use-cases/one-on-one-meetings:wu7iyk"), "/use-cases/one-on-one-meetings");
  assert.equal(metadataKeyTarget("/use-cases/one-on-one-meetings:wu7iyk:4"), "/use-cases/one-on-one-meetings");
  assert.equal(metadataKeyTarget("/:1hcnwc9:2"), "/");
});

test("leaves normal paths alone", () => {
  assert.equal(metadataKeyTarget("/use-cases/one-on-one-meetings"), null);
  assert.equal(metadataKeyTarget("/"), null);
  assert.equal(metadataKeyTarget("/fonts/ibm-plex-mono-latin-400-normal.woff2"), null);
});
