import { Bot, Check, Coins, FolderOpen, Gift, Plug, RefreshCw } from "lucide-react";
import { withBrand } from "./brand";
import { freeTokenHours, freeTrial, proPrices, tokenPacks, tokensPerMeetingHour } from "@/lib/pricing";
import { reveal, revealChild } from "@/lib/ui";
import { cn } from "@/lib/utils";

/* Free vs Pro, as the backend enforces it (backend/src/plan, pricing.ts):
   Pro adds cloud sync, the Google Meet bot, MCP connections and unlimited folders; everything
   else is on Free. Tokens are separate from both plans. The live prices are
   in the pricing table; the copies shown here come from lib/pricing.ts. */

const FREE = [
  "Unlimited recording, in person and on calls",
  "Record calls on Mac and Linux, with no bot in the call",
  "Memories, people, promises and Ask",
  "Prep briefs before you meet someone",
  "Up to 3 folders",
  "Everything stays on the device you record on",
];

const PRO = [
  { icon: RefreshCw, title: "Cloud sync on every device", body: "Your phone and computer share one memory. Transcripts and summaries sync; audio never does." },
  { icon: Bot, title: "Send the meeting bot", body: "Can't make a Google Meet? Send Reweave Notes to record it and read what was decided later." },
  { icon: Plug, title: "MCP connections", body: "Connect Claude, ChatGPT or another AI agent over MCP to read the meetings you choose to share." },
  { icon: FolderOpen, title: "Unlimited folders", body: "A folder for every client, team or project." },
];

export function Plans({ className }: { className?: string }) {
  return (
    <div className={className}>
      <div data-reveal data-reveal-stagger className="group/reveal mx-auto grid max-w-5xl gap-5 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <article className={cn(revealChild, "flex flex-col rounded-3xl border border-line bg-surface p-6 sm:p-8")}>
          <h3 className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink">Free</h3>
          <p className="mt-3 font-display text-3xl font-semibold tracking-[-0.03em] text-ink">
            ₹0 <span className="text-base font-normal text-muted">forever</span>
          </p>
          <p className="mt-2 leading-relaxed text-muted">{withBrand("The whole of Reweave on one device. Starts with 5,000 free tokens.")}</p>
          <ul className="mt-6 space-y-3 leading-relaxed text-ink">
            {FREE.map((item) => (
              <li key={item} className="flex gap-3">
                <Check size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-accent-ink" />
                {item}
              </li>
            ))}
          </ul>
        </article>

        <article className={cn(revealChild, "relative flex flex-col overflow-hidden rounded-3xl border border-accent/50 bg-surface p-6 shadow-card sm:p-8")}>
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-accent/10 blur-2xl" />
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink">Pro</h3>
            <p className="rounded-full bg-tint px-3 py-1 text-xs font-medium text-accent-ink">Everything in Free, plus</p>
          </div>
          {proPrices.length > 0 && (
            <ul className="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-1" aria-label="Pro prices">
              {proPrices.map((item) => (
                <li key={item.label} className="font-display text-3xl font-semibold tracking-[-0.03em] text-ink">
                  {item.price}
                  <span className="text-base font-normal text-muted">
                    {item.period}
                    {item.note && <> · {item.note}</>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 leading-relaxed text-muted">For more than one device, and for meetings you can’t attend.</p>
          {freeTrial && (
            <div className="mt-5 flex gap-3 rounded-2xl border border-accent/30 bg-tint px-4 py-3 text-sm leading-relaxed">
              <Gift size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-accent-ink" />
              <p className="text-muted">
                <span className="font-semibold text-ink">Try Pro free for {freeTrial.days} days. No card needed.</span>{" "}
                The trial includes {freeTrial.botMeetings} bot meetings, {freeTrial.folders} folders and{" "}
                {freeTrial.mcpConnections === 1 ? "1 MCP connection" : `${freeTrial.mcpConnections} MCP connections`}.
                Afterwards, pick a plan or stay on Free; nothing you recorded is lost.
              </p>
            </div>
          )}
          <ul className="mt-6 space-y-5">
            {PRO.map((item) => (
              <li key={item.title} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent text-on-ink">
                  <item.icon size={18} aria-hidden="true" />
                </span>
                <span>
                  <span className="block font-semibold text-ink">{item.title}</span>
                  <span className="mt-1 block leading-relaxed text-muted">{item.body}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-sm text-faint">
            {freeTrial ? "Start the trial or upgrade in the app." : "Upgrade in the app."} Cancel anytime; see the <a href="/refund-policy" className="underline underline-offset-4 hover:text-ink">refund policy</a>.
          </p>
        </article>
      </div>

      <p
        data-reveal
        className={cn(reveal, "mx-auto mt-6 flex max-w-5xl items-start gap-3 rounded-2xl border border-line bg-tint px-5 py-4 text-sm leading-relaxed text-muted")}
      >
        <Coins size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-accent-ink" />
        <span>
          <span className="font-semibold text-ink">Tokens are separate from your plan.</span> They pay for transcription and AI on Free and
          Pro alike. An hour-long meeting uses {tokensPerMeetingHour} tokens, so the 5,000 every account starts with cover
          {" "}{freeTokenHours} hours of conversation. Top up with a prepaid pack whenever you need more.
          {tokenPacks.length > 0 && (
            <>
              {" "}Packs: {tokenPacks.map((pack) => `${pack.tokens} tokens for ${pack.price}`).join(" · ")}.
            </>
          )}
        </span>
      </p>
    </div>
  );
}
