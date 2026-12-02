"use client";
import type { UseCaseVisualKind } from "@/lib/use-cases";
import { DealPathVisual, LedgerVisual, ThemesVisual } from "./business";
import { DesktopSyncVisual, SendBotVisual, TranscriptVisual } from "./capture";
import { IdeaBoardVisual, PrepBriefVisual, WhoIsThisVisual } from "./people";

/* Each use case gets a hero visual built around the feature that matters most
   to that audience. Picked by key so server pages can choose one. */
const VISUALS: Record<UseCaseVisualKind, (props: { caption: string }) => React.ReactNode> = {
  themes: ThemesVisual,
  ledger: LedgerVisual,
  "deal-path": DealPathVisual,
  transcript: TranscriptVisual,
  "desktop-sync": DesktopSyncVisual,
  "prep-brief": PrepBriefVisual,
  "who-is-this": WhoIsThisVisual,
  "idea-board": IdeaBoardVisual,
  "send-bot": SendBotVisual,
};

export function UseCaseVisual({ kind, caption }: { kind: UseCaseVisualKind; caption: string }) {
  const Visual = VISUALS[kind];
  return <Visual caption={caption} />;
}
