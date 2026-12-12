export type StoredEntityType = "segment" | "decision" | "action" | "commitment" | "memory";

export function storedEntityId(
  conversationId: string,
  entityType: StoredEntityType,
  providerId: string,
): string {
  return `${conversationId}:${entityType}:${providerId}`;
}

/**
 * A memory imported from elsewhere (a meeting recording delivered by the
 * server, a calendar import) gets the same id on every device that saves it,
 * so two devices saving the same delivery merge into one cloud memory instead
 * of two. `sha256Hex` is the SHA-256 of `memoryIdSeed(externalId)`; the first
 * 128 bits are shaped as a name-based (version 5 style) UUID.
 */
export function memoryIdSeed(externalId: string): string {
  return `reweave:memory:${externalId}`;
}

export function memoryIdFromDigest(sha256Hex: string): string {
  const hex = sha256Hex.toLowerCase();
  if (!/^[0-9a-f]{32,}$/.test(hex)) throw new Error("Expected a hex SHA-256 digest");
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
