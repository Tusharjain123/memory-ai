/* Shared facts for the legal pages (privacy, terms, refunds, account deletion)
   and the footer. Change them here and every page follows. */

/** Where people write about support, billing, privacy and account deletion. */
export const contactEmail = "tushar@tryreweave.app";

/** Who sells Reweave. Must match the identity verified with the payment provider. */
export const operator = { name: "Tushar Jain", country: "India" } as const;

/** Shown as "Last updated" on the legal pages; bump it when the text changes. */
export const legalUpdated = "3 December 2026";
