"use client";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Coffee, Mic, Phone, Search, Users, Video, type LucideIcon } from "lucide-react";
import { BrandName } from "./brand";
import { weaveAnswer, weaveConversations, type WeaveConversation } from "@/lib/site-copy";
import { cn } from "@/lib/utils";

/* Hero "before → after": a week of scattered conversations on the right.
   Reweave marks what matters in each, the conversations collapse into a neat
   stack, and one answer rises in front of them, naming where it came from.
   Then they scatter again and it repeats. Pauses off screen / in hidden
   tabs. Reduced motion: the finished state (stack + answer), still. */

type Phase = "scatter" | "mark" | "gather" | "answer";
const ORDER: Phase[] = ["scatter", "mark", "gather", "answer"];
/** Milliseconds each phase lasts before the next. */
const HOLD: Record<Phase, number> = { scatter: 2200, mark: 1800, gather: 900, answer: 8000 };
const FIRST_LEAD = 700;

const ICONS: Record<string, LucideIcon> = { priya: Phone, arjun: Coffee, sync: Video, note: Mic, client: Users };

/* Where each conversation sits, scattered (a messy week) and gathered (a
   tidy stack peeking out behind the answer). Percentages of the stage. */
const SCATTER = [
  { x: 0, y: 3, r: -5 },
  { x: 50, y: 0, r: 4 },
  { x: 6, y: 35, r: 3 },
  { x: 49, y: 31, r: -4 },
  { x: 25, y: 63, r: 5 },
];
const gatherAt = (i: number) => ({ x: 25 + (i - 2) * 1.2, y: 1.5 + i * 2.2, r: (i - 2) * 1.6 });

const REDUCED = "(prefers-reduced-motion: reduce)";
function subscribeReduced(onChange: () => void) {
  const media = window.matchMedia(REDUCED);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function Quote({ c, marked }: { c: WeaveConversation; marked: boolean }) {
  const at = c.quote.indexOf(c.highlight);
  if (at < 0) return <>{c.quote}</>;
  return (
    <>
      {c.quote.slice(0, at)}
      <mark
        className={cn(
          "rounded-sm bg-transparent bg-[linear-gradient(var(--accent-soft),var(--accent-soft))] bg-no-repeat px-0.5 text-ink transition-[background-size] duration-700 ease-out",
          marked ? "[background-size:100%_100%]" : "[background-size:0%_100%]",
        )}
      >
        {c.highlight}
      </mark>
      {c.quote.slice(at + c.highlight.length)}
    </>
  );
}

export function HeroGather({ className }: { className?: string }) {
  const still = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED).matches, () => false);
  const [phase, setPhase] = useState<Phase>("scatter");
  const [loop, setLoop] = useState(0);
  const shown: Phase = still ? "answer" : phase;
  const step = ORDER.indexOf(shown);
  const marked = step >= 1;
  const gathered = step >= 2;
  const answered = step >= 3;

  const root = useRef<HTMLDivElement>(null);
  const visible = useRef(true);
  useEffect(() => {
    if (!root.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      visible.current = Boolean(entry?.isIntersecting);
    });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (still) return undefined;
    let timer = 0;
    const wait = loop === 0 && phase === "scatter" ? HOLD.scatter + FIRST_LEAD : HOLD[phase];
    const advance = () => {
      if (!visible.current || document.hidden) {
        timer = window.setTimeout(advance, 400);
        return;
      }
      if (phase === "answer") {
        setPhase("scatter");
        setLoop((n) => n + 1);
      } else {
        setPhase(ORDER[ORDER.indexOf(phase) + 1]!);
      }
    };
    timer = window.setTimeout(advance, wait);
    return () => window.clearTimeout(timer);
  }, [phase, loop, still]);

  const words = weaveAnswer.answer.split(" ");

  return (
    <figure ref={root} className={cn("relative mx-auto w-full max-w-[560px]", className)}>
      <figcaption className="sr-only">
        Five conversations from one week, and the single answer Reweave gives from them. Asked “{weaveAnswer.question}”,
        Reweave answers: {weaveAnswer.answer}
      </figcaption>

      {/* What's happening, in one line. */}
      <div aria-hidden="true" className="mb-4 grid text-center text-sm font-medium text-faint">
        {[
          "Tue → Thu · five conversations",
          "Reweave catches what matters",
          "Reweave catches what matters",
          "…and answers from all of them",
        ].map((label, i) => (
          <span
            key={i}
            className={cn("col-start-1 row-start-1 transition-opacity duration-500", i === step ? "opacity-100" : "opacity-0", i === 3 && "text-accent-ink")}
          >
            {label}
          </span>
        ))}
      </div>

      <div aria-hidden="true" className="relative h-[440px] sm:h-[520px]">
        {/* The conversations. */}
        {weaveConversations.map((c, i) => {
          const pos = gathered ? gatherAt(i) : SCATTER[i]!;
          const Icon = ICONS[c.id] ?? Mic;
          return (
            <div
              key={c.id}
              className="absolute w-[54%] transition-[left,top,transform,opacity] duration-[900ms] ease-[cubic-bezier(0.65,0,0.35,1)] sm:w-[48%]"
              style={
                {
                  left: `${pos.x}%`,
                  top: `${pos.y}%`,
                  transform: `rotate(${pos.r}deg) scale(${gathered ? 0.94 : 1})`,
                  transitionDelay: `${(gathered ? i : 4 - i) * 60}ms`,
                  zIndex: gathered ? i : 10 + i,
                } as CSSProperties
              }
            >
              <div
                key={loop}
                className="rounded-2xl border border-line bg-surface p-3 shadow-card [animation:ask-in_0.5s_ease-out_both] sm:p-3.5"
                style={{ animationDelay: `${(loop === 0 ? 0.5 : 0.05) + i * 0.12}s` }}
              >
                {/* Stacked, only the front card keeps its words: the rest become clean edges. */}
                <div
                  className={cn("transition-opacity duration-500", gathered && i < weaveConversations.length - 1 ? "opacity-0" : "opacity-100")}
                >
                <div className="flex items-center gap-2">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-tint text-faint">
                    <Icon size={12} />
                  </span>
                  <span className="truncate text-[12px] font-semibold text-ink">{c.who}</span>
                  {/* Narrow cards: just the day, so the name never truncates. */}
                  <span className="ml-auto shrink-0 text-[10.5px] text-faint">
                    <span className="hidden sm:inline">{c.where} · </span>
                    {c.when}
                  </span>
                </div>
                <p className="mt-2 text-[11.5px] leading-snug text-muted sm:text-[12.5px]">
                  “<Quote c={c} marked={marked} />”
                </p>
                {/* What Reweave keeps from it. */}
                <span
                  className={cn(
                    "mt-2 inline-block rounded-full border border-accent/50 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-accent-ink transition-[opacity,transform] duration-500",
                    marked ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
                  )}
                  style={{ transitionDelay: marked && !gathered ? `${300 + i * 120}ms` : "0ms" }}
                >
                  {c.knot}
                </span>
                </div>
              </div>
            </div>
          );
        })}

        {/* The answer, in front of the stack. */}
        <div
          className={cn(
            "absolute inset-x-0 top-[24%] z-30 mx-auto w-full max-w-[520px] transition-[opacity,transform] duration-700 ease-out",
            answered ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0",
          )}
        >
          {answered && (
            <div key={loop} className="rounded-[24px] border border-line-strong bg-surface p-4 text-left shadow-float sm:p-5">
              <div className="flex items-center gap-2.5 rounded-full border border-line bg-bg px-3.5 py-2">
                <Search size={15} className="shrink-0 text-faint" />
                <span
                  className="inline-block text-[13px] font-medium text-ink [animation:ask-type_1s_steps(32,end)_both]"
                  style={{ animationDelay: still ? "0s" : "0.2s" }}
                >
                  {weaveAnswer.question}
                </span>
              </div>
              <p className="mt-4 text-[13px]">
                <BrandName />
              </p>
              <p className="mt-1 text-[13.5px] leading-relaxed text-ink">
                {words.map((word, i) => (
                  <span key={i} className="[animation:ask-word_0.4s_ease-out_both]" style={{ animationDelay: `${1.3 + i * 0.04}s` }}>
                    {word}{" "}
                  </span>
                ))}
              </p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {weaveConversations.map((c, i) => (
                  <span
                    key={c.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-bg px-2.5 py-1 text-[10.5px] text-muted [animation:ask-in_0.4s_ease-out_both]"
                    style={{ animationDelay: `${2.4 + i * 0.12}s` }}
                  >
                    <span className="size-1.5 rounded-full bg-accent" />
                    {c.who} · {c.where}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </figure>
  );
}
