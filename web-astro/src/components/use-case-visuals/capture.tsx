"use client";
import { Bot, BotOff, Check, Smartphone } from "lucide-react";
import { BrandName } from "../brand";
import { cn } from "@/lib/utils";
import { Tag, VisualFrame, Wave, appear, card, useStepLoop } from "./frame";

/* ── Hinglish: a mixed-language transcript writes itself, then the decisions lift out. ── */
const LINES = [
  { who: "Speaker 1", time: "2:31", text: "Jo package pe amount hai, woh final hai, GST extra." },
  { who: "Speaker 2", time: "2:38", text: "Okay, aur delivery? We need it by Friday." },
  { who: "Speaker 1", time: "2:44", text: "Delivery Friday tak ho jayegi, I'll confirm by evening." },
];
const TRANSCRIPT_HOLDS = [1400, 1900, 1900, 2000, 1200, 6500];

const TRANSCRIPT_LABELS = [
  "A vendor call in Hindi and English",
  "Transcribed as it was spoken",
  "Transcribed as it was spoken",
  "Transcribed as it was spoken",
  "…and what was agreed, pulled out",
  "…and what was agreed, pulled out",
];
const TRANSCRIPT_TEXT = {
  decision: "The package price is final; GST is extra.",
  promise: "Confirm Friday delivery by this evening.",
  decisionTag: "Decision",
  promiseTag: "They promised",
};

export function TranscriptVisual({
  caption,
  labels = TRANSCRIPT_LABELS,
  text = TRANSCRIPT_TEXT,
}: {
  caption: string;
  /** Six step labels; the Hindi page passes its own. */
  labels?: string[];
  text?: typeof TRANSCRIPT_TEXT;
}) {
  const { step, loop, root } = useStepLoop(TRANSCRIPT_HOLDS);
  return (
    <VisualFrame
      rootRef={root}
      step={step}
      caption={caption}
      labels={labels}
    >
      <div className={cn(card, "overflow-hidden")}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <p className="text-[13px] font-semibold text-ink">Vendor call</p>
            <p className="text-[11px] text-faint">Mon · 14 min</p>
          </div>
          <span className="rounded-full bg-tint px-2.5 py-1 text-[10.5px] font-semibold text-accent-ink">Hinglish</span>
        </div>
        <div className="flex items-center gap-3 border-b border-line px-4 py-2.5">
          <Wave bars={26} live={step < 4} />
        </div>
        <ol className="space-y-3 px-4 py-4">
          {LINES.map((line, i) => (
            <li key={i} className={appear(step, i + 1)}>
              <p className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-ink">{line.who}</span>
                <span className="tabular-nums text-faint">{line.time}</span>
              </p>
              {step >= i + 1 && (
                <p key={loop} className="mt-1 text-[13px] leading-snug text-muted">
                  {line.text.split(" ").map((word, w) => (
                    <span key={w} className="[animation:ask-word_0.35s_ease-out_both]" style={{ animationDelay: `${w * 0.07}s` }}>
                      {word}{" "}
                    </span>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ol>
      </div>

      <div className="mt-4 space-y-3">
        <div className={appear(step, 4, cn(card, "flex items-center gap-3 border-accent/40 p-3.5 shadow-float"))}>
          <Tag>{text.decisionTag}</Tag>
          <p className="text-[12.5px] text-ink">{text.decision}</p>
        </div>
        <div
          className={appear(step, 4, cn(card, "flex items-center gap-3 border-accent/40 p-3.5 shadow-float"))}
          style={{ transitionDelay: step >= 4 ? "180ms" : "0ms" }}
        >
          <Tag>{text.promiseTag}</Tag>
          <p className="text-[12.5px] text-ink">{text.promise}</p>
        </div>
      </div>
    </VisualFrame>
  );
}

/* ── Mac & Linux: a call with no bot, recorded from the laptop, landing on the phone. ── */
const PEOPLE = ["PM", "TL", "SA", "You"];
const DESKTOP_HOLDS = [1600, 2200, 1500, 1500, 6500];

export function DesktopSyncVisual({ caption }: { caption: string }) {
  const { step, root } = useStepLoop(DESKTOP_HOLDS);
  const recording = step >= 1 && step < 3;
  return (
    <VisualFrame
      rootRef={root}
      step={step}
      caption={caption}
      labels={["A normal call. No bot in the list.", "Reweave listens from your computer", "Call ends, memory is ready", "Sync on? It's on your phone too", "Sync on? It's on your phone too"]}
    >
      {/* Laptop window */}
      <div className={cn(card, "w-[88%] overflow-hidden")}>
        <div className="flex items-center gap-1.5 border-b border-line px-3 py-2.5">
          <span className="size-2.5 rounded-full bg-line-strong" />
          <span className="size-2.5 rounded-full bg-line-strong" />
          <span className="size-2.5 rounded-full bg-line-strong" />
          <span className="ml-3 text-[11px] text-faint">Standup · Meet</span>
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-3 p-3">
          <div className="grid grid-cols-2 gap-2">
            {PEOPLE.map((p, i) => (
              <div key={p} className="grid aspect-[4/3] place-items-center rounded-xl bg-tint">
                <span
                  className={cn(
                    "grid size-9 place-items-center rounded-full bg-bg text-[11px] font-semibold text-ink",
                    recording && i === 1 && "ring-2 ring-accent/60",
                  )}
                >
                  {p}
                </span>
              </div>
            ))}
          </div>
          <div className="w-[104px] text-[10.5px] sm:w-[124px]">
            <p className="font-semibold text-ink">People · 4</p>
            <ul className="mt-2 space-y-1.5 text-muted">
              {PEOPLE.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-1 text-faint">
              <BotOff size={11} /> No bot
            </p>
          </div>
        </div>
      </div>

      {/* Desktop recorder pill */}
      <div className={appear(step, 1, cn(card, "absolute left-[4%] top-[47%] flex items-center gap-3 rounded-full px-4 py-2.5 shadow-float"))}>
        <span className="relative grid size-2.5 place-items-center">
          {recording && <span className="absolute inset-0 rounded-full bg-accent [animation:ask-ping_1.4s_ease-out_infinite]" />}
          <span className={cn("size-2.5 rounded-full", recording ? "bg-accent" : "bg-faint")} />
        </span>
        <span className="text-[12px] font-medium text-ink">{step >= 2 ? "Saved · 18:42" : "Recording"}</span>
        <Wave bars={10} live={recording} className="hidden sm:flex" />
      </div>

      {/* Phone */}
      <div
        className={cn(
          "absolute bottom-0 right-0 w-[46%] max-w-[220px] rounded-[28px] border-[6px] border-tint bg-bg p-2.5 shadow-float ring-1 ring-line-strong transition-[opacity,transform] duration-700 ease-out sm:w-[42%]",
          step >= 3 ? "translate-y-0 opacity-100" : "translate-y-8 opacity-0",
        )}
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line-strong" />
        <p className="flex items-center gap-1.5 px-1 text-[10px] text-faint">
          <Smartphone size={10} /> Synced just now
        </p>
        <div className="mt-2 rounded-xl border border-line bg-surface p-2.5">
          <p className="text-[11px] font-semibold text-ink">Standup</p>
          <p className="text-[9.5px] text-faint">
            Today · <BrandName />
          </p>
          <ul className="mt-2 space-y-1.5 text-[10.5px] leading-snug text-muted">
            <li className={appear(step, 4)}>
              <Tag className="mb-0.5 px-1.5 text-[8px]">Decision</Tag>
              <br />
              Freeze the API until the migration lands
            </li>
            <li className={appear(step, 4)} style={{ transitionDelay: step >= 4 ? "150ms" : "0ms" }}>
              <Tag className="mb-0.5 px-1.5 text-[8px]">You promised</Tag>
              <br />
              Rollback plan by Wednesday
            </li>
          </ul>
        </div>
        <p className={appear(step, 4, "mt-2 flex items-center gap-1 px-1 text-[9.5px] text-faint")}>
          <Check size={10} className="text-accent-ink" /> Transcript synced · audio never does
        </p>
      </div>
    </VisualFrame>
  );
}

/* ── Meetings you can't attend: a double-booked slot, the bot goes instead, the memory comes back. ── */
const CAPTIONS = [
  { who: "Priya", text: "Let's go with the annual contract." },
  { who: "Arjun", text: "Can Tushar confirm the user count by Wednesday?" },
  { who: "Vendor", text: "We'll send the revised quote tomorrow." },
];
const BOT_HOLDS = [1800, 1700, 2600, 1500, 1500, 6500];

export function SendBotVisual({ caption }: { caption: string }) {
  const { step, loop, root } = useStepLoop(BOT_HOLDS);
  const inCall = step >= 2 && step < 4;
  return (
    <VisualFrame
      rootRef={root}
      step={step}
      caption={caption}
      labels={["Two meetings at 3 pm", "Reweave goes to the other one", "It listens while you're away", "Call ends, it leaves on its own", "…and you catch up in two minutes", "…and you catch up in two minutes"]}
    >
      {/* The clash. */}
      <div className={cn(card, "p-3.5")}>
        <p className="text-[11px] font-semibold text-faint">Today · 3:00 pm</p>
        <div className="mt-2 grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-line bg-bg p-2.5">
            <p className="text-[12px] font-semibold text-ink">Design review</p>
            <p className="mt-0.5 text-[10.5px] text-accent-ink">You&apos;re here</p>
          </div>
          <div
            className={cn(
              "rounded-xl border p-2.5 transition-colors duration-500",
              step >= 1 ? "border-accent/60 bg-tint" : "border-line bg-bg",
            )}
          >
            <p className="text-[12px] font-semibold text-ink">Vendor review · Meet</p>
            <p className="mt-0.5 text-[10.5px] text-faint">{step >= 1 ? "Reweave Notes is going" : "Can't make it"}</p>
          </div>
        </div>
      </div>

      {/* The meeting, without you. */}
      <div className={appear(step, 1, cn(card, "mt-3 overflow-hidden"))}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-3.5 py-2.5">
          <span className="text-[11px] text-faint">meet.google.com/vnd-rvw-301</span>
          {inCall ? (
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-accent-ink">
              <span className="relative size-2">
                <span className="absolute inset-0 rounded-full bg-accent [animation:ask-ping_1.4s_ease-out_infinite]" />
                <span className="absolute inset-0 rounded-full bg-accent" />
              </span>
              Recording
            </span>
          ) : step >= 4 ? (
            <span className="text-[10.5px] text-faint">Meeting ended · 41 min</span>
          ) : null}
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-3 p-3.5">
          <div className="min-h-[92px]">
            {step === 1 && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-bg px-3 py-2.5 [animation:ask-in_0.4s_ease-out_both]">
                <span className="text-[12px] text-ink">
                  <span className="font-semibold">Reweave Notes</span> wants to join
                </span>
                <span className="rounded-full bg-accent px-2.5 py-1 text-[10.5px] font-semibold text-on-ink">Admit</span>
              </div>
            )}
            {step >= 2 && (
              <ol key={loop} className="space-y-1.5 text-[11.5px] leading-snug">
                {CAPTIONS.map((line, i) => (
                  <li key={i} className="[animation:ask-in_0.4s_ease-out_both]" style={{ animationDelay: `${0.2 + i * 0.7}s` }}>
                    <span className="font-semibold text-ink">{line.who}:</span> <span className="text-muted">{line.text}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <ul className="w-[112px] space-y-1 text-[10.5px] text-muted">
            <li className="font-semibold text-ink">People</li>
            <li>Priya</li>
            <li>Arjun</li>
            <li>Vendor</li>
            <li
              className={cn(
                "inline-flex items-center gap-1 transition-opacity duration-500",
                inCall ? "font-semibold text-accent-ink opacity-100" : step >= 4 ? "line-through opacity-50" : "opacity-0",
              )}
            >
              <Bot size={11} /> Reweave Notes
            </li>
          </ul>
        </div>
      </div>

      {/* The memory, on your phone. */}
      <div className={appear(step, 4, "mt-3 rounded-[22px] border border-line-strong bg-surface p-4 shadow-float")}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] font-semibold text-ink">Vendor review</p>
          <span className="text-[10.5px] text-faint">While you were away</span>
        </div>
        <ul className="mt-2.5 space-y-2 text-[12px] leading-snug text-ink">
          <li className="flex items-center gap-2.5">
            <Tag>Decision</Tag> Annual contract, after the security review
          </li>
          <li className={appear(step, 5, "flex items-center gap-2.5")}>
            <Tag>Asked of you</Tag> Confirm the user count by Wednesday
          </li>
          <li className={appear(step, 5, "flex items-center gap-2.5")} style={{ transitionDelay: step >= 5 ? "150ms" : "0ms" }}>
            <Tag>They promised</Tag> Revised quote tomorrow
          </li>
        </ul>
      </div>
    </VisualFrame>
  );
}
