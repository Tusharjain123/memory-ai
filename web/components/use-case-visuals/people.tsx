"use client";
import { Check, Lightbulb, Link2, Mic, Search, Video } from "lucide-react";
import { cn } from "@/lib/utils";
import { Tag, VisualFrame, Wave, appear, card, useStepLoop } from "./frame";

/* ── 1:1s: a person's prep brief builds, and a promise gets closed. ── */
const BRIEF_HOLDS = [1500, 1400, 1700, 1400, 1400, 6500];

export function PrepBriefVisual({ caption }: { caption: string }) {
  const { step, root } = useStepLoop(BRIEF_HOLDS);
  const closed = step >= 3;
  return (
    <VisualFrame
      rootRef={root}
      step={step}
      caption={caption}
      labels={["Everything Aisha has said, in one place", "Promises tracked both ways", "Closed when it's actually done", "What's on her mind", "What's on her mind", "…a brief before your next 1:1"]}
    >
      <div className={cn(card, "flex items-center gap-3 p-4")}>
        <span className="grid size-11 place-items-center rounded-full bg-accent text-[15px] font-semibold text-on-ink">A</span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-ink">Aisha</p>
          <p className="text-[11px] text-faint">8 conversations · 1:1s, Meet, hallway</p>
        </div>
        <span className="hidden rounded-full border border-line px-2.5 py-1 text-[10.5px] text-muted sm:inline">Next 1:1 · Mon</span>
      </div>

      <div className={cn(card, "mt-4 p-4 sm:p-5")}>
        <p className="text-[13px] font-semibold text-ink">Before you meet Aisha</p>

        <p className={appear(step, 1, "mt-4 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint")}>Open promises</p>
        <div className={appear(step, 1, "mt-2 flex items-start gap-3")}>
          <span
            className={cn(
              "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border transition-colors duration-500",
              closed ? "border-accent bg-accent text-on-ink" : "border-line-strong text-transparent",
            )}
          >
            <Check size={12} />
          </span>
          <div className="text-[12.5px] leading-snug">
            <p className={cn("transition-colors duration-500", closed ? "text-faint line-through decoration-accent/60" : "text-ink")}>
              You: talk to Vikram about moving the billing work
            </p>
            <p className={appear(step, 3, "mt-1 text-accent-ink")}>Done: billing moves to Vikram&apos;s team next sprint</p>
          </div>
        </div>
        <div className={appear(step, 2, "mt-3 flex items-start gap-3")}>
          <span className="mt-0.5 size-5 shrink-0 rounded-full border border-line-strong" />
          <p className="text-[12.5px] leading-snug text-ink">Aisha: share the workshop outline</p>
        </div>

        <p className={appear(step, 4, "mt-5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint")}>On her mind</p>
        <ul className="mt-2 space-y-2 text-[12.5px] leading-snug">
          <li className={appear(step, 4, "flex items-center gap-2.5 text-ink")}>
            <Tag>Concern</Tag> Stretched across two projects
          </li>
          <li className={appear(step, 4, "flex items-center gap-2.5 text-ink")} style={{ transitionDelay: step >= 4 ? "150ms" : "0ms" }}>
            <Tag>Wants</Tag> To lead the March customer workshop
          </li>
        </ul>

        <div className={appear(step, 5, "mt-5 rounded-xl bg-tint p-3 text-[12px] leading-relaxed text-ink")}>
          Start with the good news on billing, then check with Neha about March before you promise the workshop.
        </div>
      </div>
    </VisualFrame>
  );
}

/* ── Networking: an unknown speaker becomes a person you'll remember. ── */
const WHO_HOLDS = [1700, 1600, 1400, 1500, 6500];

export function WhoIsThisVisual({ caption }: { caption: string }) {
  const { step, loop, root } = useStepLoop(WHO_HOLDS);
  const named = step >= 2;
  return (
    <VisualFrame
      rootRef={root}
      step={step}
      caption={caption}
      labels={["Recorded at a meetup", "Who is Speaker 1?", "Named once", "…remembered from then on", "…remembered from then on"]}
    >
      <div className={cn(card, "p-4")}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] font-semibold text-ink">Founder meetup</p>
          <p className="text-[11px] text-faint">Sat · 0:42</p>
        </div>
        <Wave bars={30} live={step === 0} className="mt-3" />
        <ol className="mt-4 space-y-2.5 text-[12.5px] leading-snug">
          <li>
            <span className={cn("font-semibold transition-colors duration-500", named ? "text-accent-ink" : "text-ink")}>
              {named ? "Karan" : "Speaker 1"}
            </span>
            <span className="text-muted">: We&apos;re hiring our first designer in January.</span>
          </li>
          <li>
            <span className="font-semibold text-ink">You</span>
            <span className="text-muted">: I&apos;ll introduce you to Tara, she&apos;s looking for exactly that.</span>
          </li>
          <li>
            <span className={cn("font-semibold transition-colors duration-500", named ? "text-accent-ink" : "text-ink")}>
              {named ? "Karan" : "Speaker 1"}
            </span>
            <span className="text-muted">: Our seed round closes end of February.</span>
          </li>
        </ol>
      </div>

      {/* The question, answered once. */}
      <div className={cn(appear(step, 1), step >= 3 && "max-sm:pointer-events-none max-sm:-translate-y-2 max-sm:opacity-0", card, "mx-auto mt-4 max-w-[340px] p-4 shadow-float")}>
        <p className="text-[13px] font-semibold text-ink">Who is Speaker 1?</p>
        <div className="mt-3 flex items-center gap-2 rounded-full border border-line bg-bg px-3.5 py-2">
          <Search size={14} className="text-faint" />
          {step >= 1 && (
            <span key={loop} className="inline-block text-[13px] text-ink [animation:ask-type_0.6s_steps(5,end)_0.4s_both]">
              Karan
            </span>
          )}
        </div>
        <p className="mt-2 text-[11px] text-faint">Name them once. Every mention links to Karan.</p>
      </div>

      {/* The person card it builds. */}
      <div className={appear(step, 3, "absolute inset-x-0 bottom-0 rounded-[22px] border border-line-strong bg-surface p-4 shadow-float")}>
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-full bg-accent text-[14px] font-semibold text-on-ink">K</span>
          <div>
            <p className="text-[14px] font-semibold text-ink">Karan</p>
            <p className="text-[11px] text-faint">Met at founder meetup · coffee on Tue</p>
          </div>
        </div>
        <ul className="mt-3 space-y-2 text-[12.5px] leading-snug text-ink">
          <li className={appear(step, 4, "flex items-center gap-2.5")}>
            <Tag>Insight</Tag> Hiring first designer, January
          </li>
          <li className={appear(step, 4, "flex items-center gap-2.5")} style={{ transitionDelay: step >= 4 ? "120ms" : "0ms" }}>
            <Tag>Date</Tag> Seed round closes end of February
          </li>
          <li className={appear(step, 4, "flex items-center gap-2.5")} style={{ transitionDelay: step >= 4 ? "240ms" : "0ms" }}>
            <Tag>You owe</Tag> Intro to Tara
          </li>
        </ul>
      </div>
    </VisualFrame>
  );
}

/* ── Voice notes: quick recordings become one idea, linked to the meeting behind it. ── */
const NOTES = [
  { when: "Mon · walk", length: "0:18", text: "What if onboarding started with one question, not a form?" },
  { when: "Wed · drive", length: "0:09", text: "Remind Leela to pull the signup funnel numbers." },
  { when: "Thu · night", length: "0:12", text: "Prototype the one-question onboarding this weekend." },
];
const IDEA_HOLDS = [1700, 1900, 1500, 1500, 6500];

export function IdeaBoardVisual({ caption }: { caption: string }) {
  const { step, root } = useStepLoop(IDEA_HOLDS);
  const transcribed = step >= 1;
  const merged = step >= 2;
  return (
    <VisualFrame
      rootRef={root}
      step={step}
      caption={caption}
      labels={["Three voice notes, three different days", "Transcribed", "Woven into one idea", "…connected to the meeting behind it", "…connected to the meeting behind it"]}
    >
      <ol className="space-y-2.5">
        {NOTES.map((note, i) => (
          <li
            key={note.when}
            className={cn(
              card,
              "ml-auto w-[88%] rounded-[18px] rounded-br-md p-3 transition-[opacity,transform] duration-700 ease-out",
              merged ? "translate-y-3 scale-[0.97] opacity-40" : "opacity-100",
            )}
            style={{ transitionDelay: merged ? `${i * 80}ms` : "0ms" }}
          >
            <div className="flex items-center gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-on-ink">
                <Mic size={13} />
              </span>
              <Wave bars={16} live={!transcribed} className="h-4" />
              <span className="ml-auto shrink-0 text-[10.5px] tabular-nums text-faint">
                {note.when} · {note.length}
              </span>
            </div>
            <p className={appear(step, 1, "mt-2 text-[12px] leading-snug text-muted")} style={{ transitionDelay: transcribed && !merged ? `${i * 200}ms` : "0ms" }}>
              “{note.text}”
            </p>
          </li>
        ))}
      </ol>

      <div className={appear(step, 2, "absolute inset-x-0 bottom-0 rounded-[22px] border border-line-strong bg-surface p-4 shadow-float")}>
        <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          <Lightbulb size={15} className="text-accent-ink" /> One-question onboarding
        </p>
        <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
          Start onboarding with one question instead of a form.
        </p>
        <div className={appear(step, 3, "mt-3 flex items-start gap-2 rounded-xl bg-tint p-2.5 text-[11.5px] leading-snug text-ink")}>
          <Link2 size={13} className="mt-0.5 shrink-0 text-accent-ink" />
          <span>
            <span className="inline-flex items-center gap-1 text-faint">
              <Video size={11} /> Team sync · Tue:
            </span>{" "}
            “Half of new users drop off at the signup form.”
          </span>
        </div>
        <ul className="mt-3 space-y-1.5 text-[12px] text-ink">
          <li className={appear(step, 4, "flex items-center gap-2")}>
            <Tag>They promised</Tag> Leela: funnel numbers by Monday
          </li>
          <li className={appear(step, 4, "flex items-center gap-2")} style={{ transitionDelay: step >= 4 ? "150ms" : "0ms" }}>
            <Tag>You promised</Tag> Prototype this weekend
          </li>
        </ul>
      </div>
    </VisualFrame>
  );
}
