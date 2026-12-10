import { ArrowRight, Bot, Check, Coins, FolderOpen, Plug, RefreshCw } from "lucide-react";
import { withBrand } from "./brand";
import { freeTokenHours, freeTrial, proPrices, tokenPacks, tokensPerMeetingHour } from "@/lib/pricing";
import { buttonPrimary, reveal, revealChild } from "@/lib/ui";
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

/** "1 MCP connection", "3 bot meetings". */
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/* The no-card Pro trial, above the two plans so it reads as the easy first
   step rather than small print inside the Pro card. */
function TrialBanner({ trial }: { trial: NonNullable<typeof freeTrial> }) {
  const includes = [
    { icon: RefreshCw, label: "Cloud sync" },
    { icon: Bot, label: count(trial.botMeetings, "bot meeting", "bot meetings") },
    { icon: FolderOpen, label: count(trial.folders, "folder", "folders") },
    { icon: Plug, label: count(trial.mcpConnections, "MCP connection", "MCP connections") },
  ];
  return (
    <div
      data-reveal
      className={cn(
        reveal,
        "relative mx-auto mb-5 grid max-w-5xl gap-6 overflow-hidden rounded-3xl border border-accent/40 bg-tint p-6 sm:p-8 md:grid-cols-[auto_minmax(0,1fr)] md:gap-8",
      )}
    >
      <div aria-hidden="true" className="pointer-events-none absolute -left-20 -top-24 size-64 rounded-full bg-accent/15 blur-3xl" />
      {/* Top-aligned with the heading, not centred against the whole block. */}
      <div className="relative grid size-20 shrink-0 place-items-center rounded-3xl bg-accent text-on-ink shadow-card sm:size-24">
        <span className="text-center leading-none">
          <span className="block font-display text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">{trial.days}</span>
          <span className="mt-1 block text-xs font-semibold uppercase tracking-[0.14em]">days</span>
        </span>
      </div>
      <div className="relative min-w-0">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between lg:gap-8">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-ink">Free Pro trial</p>
            <h3 className="mt-2 text-balance font-display text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
              Try every Pro feature free for <span className="whitespace-nowrap">{trial.days} days</span>
            </h3>
            <p className="mt-2 leading-relaxed text-muted">
              No card, and nothing renews by itself. When it ends, pick a plan or stay on Free. Everything you recorded stays yours.
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-2 lg:items-end lg:pt-7">
            <a href="#devices-title" className={buttonPrimary}>
              Get the app <ArrowRight size={16} aria-hidden="true" />
            </a>
            <span className="text-xs text-faint">Start it in the app</span>
          </div>
        </div>
        <ul className="mt-5 flex flex-wrap gap-2" aria-label="The trial includes">
          {includes.map((item) => (
            <li key={item.label} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-sm text-ink">
              <item.icon size={14} aria-hidden="true" className="text-accent-ink" />
              {item.label}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function Plans({ className }: { className?: string }) {
  return (
    <div className={className}>
      {freeTrial && <TrialBanner trial={freeTrial} />}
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
          {freeTrial && (
            <p className="mt-2 inline-flex w-fit items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-on-ink">
              Try free for {freeTrial.days} days · no card
            </p>
          )}
          <p className="mt-2 leading-relaxed text-muted">For more than one device, and for meetings you can’t attend.</p>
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
