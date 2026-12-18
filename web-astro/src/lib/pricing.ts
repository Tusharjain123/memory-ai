/* Public prices shown on the site. The live prices are the pricing_items rows
   in Supabase (backend/supabase/pricing.sql) and their Dodo products; keep
   this list in step with them whenever a price changes or a plan (or the free
   trial) is added. What each plan includes is set per row in pricing_items
   (features, folder_limit, mcp_connection_limit, usage_limits). An empty list
   hides that row of prices. */

export type PlanPrice = { label: string; price: string; period: string; note?: string };
export type TokenPack = { tokens: string; price: string };

/** Reweave Pro subscription prices, e.g. { label: "Monthly", price: "₹799", period: "/month" }. */
export const proPrices: PlanPrice[] = [{ label: "Monthly", price: "₹799", period: "/month" }];

/** The no-card Pro trial, mirroring the kind = 'trial' row in pricing_items
    (pro_trial_7d). Set to null to hide it on the site. */
export const freeTrial: { days: number; botMeetings: number; folders: number; mcpConnections: number } | null = {
  days: 7,
  botMeetings: 3,
  folders: 5,
  mcpConnections: 1,
};

/** Prepaid token packs (charged in USD). Tokens follow backend/src/wallet/packs.ts:
    each cent buys 10 × ⅔ tokens, so $6 → 4,000. */
export const tokenPacks: TokenPack[] = [
  { tokens: "4,000", price: "$6" },
  { tokens: "10,000", price: "$15" },
  { tokens: "20,000", price: "$30" },
];

/** Rough token use per hour of recorded conversation, rounded up from
    backend/src/billing/estimate.ts at the default price card (~390 tokens/hour:
    transcription plus the AI passes). Asking questions later costs a little more. */
export const tokensPerMeetingHour = "about 400";
/** Hours of conversation the 5,000 starting tokens cover at that rate. */
export const freeTokenHours = "about 12";
