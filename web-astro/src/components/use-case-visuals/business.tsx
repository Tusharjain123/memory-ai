"use client";
import { ArrowRight, Check, CircleDot, Coffee, Mic, Phone, Search, User, Video } from "lucide-react";
import { BrandName } from "../brand";
import { cn } from "@/lib/utils";
import { Tag, VisualFrame, appear, card, useStepLoop } from "./frame";

/* ── Founders: five interviews, one question, patterns counted across them. ── */
const INTERVIEWS = [
  { who: "Riya", icon: User },
  { who: "Dev", icon: Phone },
  { who: "Kabir", icon: Coffee },
  { who: "Meera", icon: Video },
  { who: "You", icon: Mic },
];
const THEMES = [
  { text: "Per-seat pricing is a blocker", of: [1, 3, 4], quote: "“Pricing per seat would kill it.” Dev, call" },
  { text: "Would pay to skip manual work", of: [0, 3], quote: "“…saved me the Monday reconciliation.” Riya" },
  { text: "Tried spreadsheets, gave up", of: [2, 3], quote: "“Nobody kept it up.” Meera, Meet" },
];
const THEME_HOLDS = [1800, 1500, 1300, 1300, 1300, 6500];

export function ThemesVisual({ caption }: { caption: string }) {
  const { step, loop, root } = useStepLoop(THEME_HOLDS);
  return (
    <VisualFrame
      rootRef={root}
      step={step}
      caption={caption}
      labels={["Five interviews, one week", "Ask across all of them", "Reweave finds the patterns", "Reweave finds the patterns", "Reweave finds the patterns", "…with the quotes to back them"]}
    >
      <div className="flex flex-wrap justify-center gap-2">
        {INTERVIEWS.map((item, i) => (
          <span
            key={item.who}
            className={cn(card, "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[12px] font-medium text-ink [animation:ask-in_0.5s_ease-out_both]")}
            style={{ animationDelay: `${0.2 + i * 0.12}s` }}
          >
            <item.icon size={13} className="text-faint" />
            {item.who}
          </span>
        ))}
      </div>

      <div className={appear(step, 1, cn(card, "mx-auto mt-6 flex max-w-[440px] items-center gap-2.5 rounded-full bg-bg px-4 py-2.5"))}>
        <Search size={15} className="shrink-0 text-faint" />
        {step >= 1 && (
          <span key={loop} className="inline-block text-[13px] font-medium text-ink [animation:ask-type_0.9s_steps(34,end)_both]">
            What did people say about pricing?
          </span>
        )}
      </div>

      <div className={cn(card, "mt-5 p-4 sm:p-5", appear(step, 2))}>
        <p className="text-[13px]">
          <BrandName /> <span className="text-faint">· from 5 interviews</span>
        </p>
        <ul className="mt-3 space-y-3.5">
          {THEMES.map((theme, i) => {
            const on = step >= 2 + i;
            return (
              <li key={theme.text}>
                <div className="flex items-center justify-between gap-3 text-[12.5px]">
                  <span className={cn("font-medium transition-colors duration-500", on ? "text-ink" : "text-faint")}>{theme.text}</span>
                  <span className="shrink-0 tabular-nums text-faint">
                    {on ? theme.of.length : 0} of 5
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-tint">
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-700 ease-out"
                    style={{ width: on ? `${(theme.of.length / 5) * 100}%` : "0%" }}
                  />
                </div>
                <p className={appear(step, 5, "mt-1.5 text-[11px] italic leading-snug text-muted")} style={{ transitionDelay: `${i * 120}ms` }}>
                  {theme.quote}
                </p>
              </li>
            );
          })}
        </ul>
        <div className={appear(step, 5, "mt-4 flex items-center gap-2 border-t border-line pt-3 text-[12px] text-ink")}>
          <Tag>Promise</Tag> You owe Kabir a beta link
        </div>
      </div>
    </VisualFrame>
  );
}

/* ── Consultants: what you owe, what they owe, what moved. ── */
const DAYS = [
  { day: "Mon", what: "Call", icon: Phone },
  { day: "Tue", what: "Lunch", icon: Coffee },
  { day: "Wed", what: "Meet", icon: Video },
  { day: "Thu", what: "In person", icon: User },
];
const LEDGER_HOLDS = [1500, 1500, 1500, 1500, 1500, 6500];

export function LedgerVisual({ caption }: { caption: string }) {
  const { step, root } = useStepLoop(LEDGER_HOLDS);
  const reached = Math.min(step, 4);
  return (
    <VisualFrame
      rootRef={root}
      step={step}
      caption={caption}
      labels={["One client, four conversations", "Reweave keeps score", "Reweave keeps score", "Reweave keeps score", "Reweave keeps score", "…and briefs you before the next one"]}
    >
      {/* The week, with progress drawn across it. */}
      <div className={cn(card, "relative px-4 pb-3 pt-4")}>
        <div className="absolute inset-x-8 top-[30px] h-0.5 bg-tint" />
        <div
          className="absolute left-8 top-[30px] h-0.5 bg-accent transition-[width] duration-700 ease-out"
          style={{ width: `calc((100% - 4rem) * ${Math.max(0, reached - 1) / 3})` }}
        />
        <ol className="relative grid grid-cols-4">
          {DAYS.map((d, i) => (
            <li key={d.day} className="flex flex-col items-center gap-1.5 text-center">
              <span
                className={cn(
                  "grid size-7 place-items-center rounded-full border transition-colors duration-500",
                  i < reached ? "border-accent bg-accent text-on-ink" : "border-line bg-surface text-faint",
                )}
              >
                <d.icon size={13} />
              </span>
              <span className="text-[10.5px] text-faint">
                {d.day} · {d.what}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className={cn(card, "p-3.5")}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-ink">You promised</p>
          <ul className="mt-2.5 space-y-2 text-[12px] leading-snug text-ink">
            <li className={appear(step, 1)}>Hindi version of the landing page</li>
            <li className={appear(step, 4)}>Quote it as extra scope first</li>
          </ul>
        </div>
        <div className={cn(card, "p-3.5")}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">They promised</p>
          <ul className="mt-2.5 space-y-2 text-[12px] leading-snug text-ink">
            <li className={appear(step, 4)}>Rahul: brand assets by Friday</li>
          </ul>
        </div>
      </div>

      <div className={cn(card, "mt-3 flex items-center gap-3 p-3.5 text-[12px]", appear(step, 2))}>
        <Tag>Deadline moved</Tag>
        <span className="text-ink">
          Legal copy due <span className="text-faint line-through decoration-accent/70">25th</span>{" "}
          <span className="font-semibold">18th</span>
        </span>
      </div>
      <div className={cn(card, "mt-3 flex items-center gap-3 p-3.5 text-[12px]", appear(step, 3))}>
        <Tag>Decision</Tag>
        <span className="text-ink">Hindi page ships after English, same sprint</span>
      </div>

      <div className={appear(step, 5, "mt-3 rounded-[22px] border border-line-strong bg-surface p-4 shadow-float")}>
        <p className="text-[13px] font-semibold text-ink">Before Thursday with Anita</p>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
          2 things you owe · 1 owed to you · the legal deadline moved to the 18th.
        </p>
      </div>
    </VisualFrame>
  );
}

/* ── Sales: one account's touchpoints, drawn as a path to the next step. ── */
const STOPS = [
  { who: "Mr. Sharma", where: "Site visit · Mon", text: "400 units if delivery is under two weeks", tag: "Buying signal", icon: User },
  { who: "Procurement", where: "Call · Tue", text: "Needs a GST invoice sample before the PO", tag: "Paperwork", icon: Phone },
  { who: "Neha (ops)", where: "Chai · Wed", text: "Last vendor's support was the real problem", tag: "Objection", icon: Coffee },
  { who: "Your manager", where: "Meet · Wed", text: "Cleared to offer 8% if they sign this month", tag: "Approval", icon: Video },
];
const PATH_HOLDS = [1300, 1300, 1300, 1300, 1300, 6500];

export function DealPathVisual({ caption }: { caption: string }) {
  const { step, root } = useStepLoop(PATH_HOLDS);
  return (
    <VisualFrame
      rootRef={root}
      step={step}
      caption={caption}
      labels={["One account, four touchpoints", "One account, four touchpoints", "One account, four touchpoints", "One account, four touchpoints", "One account, four touchpoints", "…and the next step, ready"]}
    >
      <div className="relative pl-9">
        <div className="absolute bottom-[86px] left-[13px] top-3 w-0.5 bg-tint" />
        <div
          className="absolute left-[13px] top-3 w-0.5 origin-top bg-accent transition-[height] duration-700 ease-out"
          style={{ height: `calc((100% - 98px) * ${Math.min(step, 4) / 4})` }}
        />
        <ol className="space-y-3">
          {STOPS.map((stop, i) => (
            <li key={stop.who} className="relative">
              <span
                className={cn(
                  "absolute -left-9 top-2.5 grid size-7 place-items-center rounded-full border transition-colors duration-500",
                  step > i ? "border-accent bg-accent text-on-ink" : "border-line bg-surface text-faint",
                )}
              >
                <stop.icon size={13} />
              </span>
              <div className={appear(step, i + 1, cn(card, "p-3"))}>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-ink">{stop.who}</span>
                  <span className="text-faint">{stop.where}</span>
                </div>
                <div className="mt-1.5 flex items-start justify-between gap-2">
                  <p className="text-[12px] leading-snug text-muted">{stop.text}</p>
                  <Tag className="hidden sm:inline-block">{stop.tag}</Tag>
                </div>
              </div>
            </li>
          ))}
          <li className="relative">
            <span
              className={cn(
                "absolute -left-9 top-3 grid size-7 place-items-center rounded-full border transition-colors duration-500",
                step >= 5 ? "border-accent bg-accent text-on-ink" : "border-line bg-surface text-faint",
              )}
            >
              <CircleDot size={13} />
            </span>
            <div className={appear(step, 5, "rounded-[20px] border border-line-strong bg-surface p-3.5 shadow-float")}>
              <p className="flex items-center gap-2 text-[12px] font-semibold text-accent-ink">
                Next step <ArrowRight size={13} />
              </p>
              <p className="mt-1 text-[12.5px] leading-snug text-ink">
                Send Mr. Sharma a delivery timeline by Monday, with the GST sample. Lead with support; 8% is approved.
              </p>
              <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-faint">
                <Check size={12} className="text-accent-ink" /> You promised this in a voice note, Thu
              </p>
            </div>
          </li>
        </ol>
      </div>
    </VisualFrame>
  );
}
