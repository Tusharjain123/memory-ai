import { type CSSProperties } from "react";
import { Search } from "lucide-react";
import { BrandName } from "./brand";
import { weaveAnswer, weaveConversations, type WeaveConversation } from "@/lib/site-copy";
import { cn } from "@/lib/utils";

/* "The weave": one thread sews up and down through five conversations (over
   one card, under the next), lights up what was said, ties a knot on each
   thing that matters, and pulls the knots into a single answer. The whole
   picture is driven by one CSS variable, --p (0→1), set by whoever hosts the
   stage (components/hero-weave.tsx plays it on a clock); every element
   derives its own state from --p with calc(), so React never re-renders while
   it plays. --p: 1 is the finished weave. */

type Point = { x: number; y: number };
export type Layout = {
  w: number;
  h: number;
  card: { w: number; h: number };
  /** Card centres, in thread order. */
  cards: Point[];
  start: Point;
  end: Point;
  /** Where the answer appears and every knot is pulled to. */
  hub: Point;
  answerW: number;
  /** Thread runs left→right (desktop) or top→bottom (phone). */
  axis: "x" | "y";
};

export const PHONE: Layout = {
  w: 400,
  h: 820,
  card: { w: 258, h: 118 },
  cards: [
    { x: 141, y: 80 },
    { x: 259, y: 222 },
    { x: 141, y: 364 },
    { x: 259, y: 506 },
    { x: 141, y: 648 },
  ],
  start: { x: 210, y: -20 },
  end: { x: 230, y: 800 },
  // Phones: the answer lands in the middle, over the dimmed conversations, so it always fits the screen.
  hub: { x: 200, y: 420 },
  answerW: 380,
  axis: "y",
};

/* Hero column (desktop): the phone zigzag, wider, so cards stay readable
   beside the headline. Units are roughly px at the column's usual width. */
export const HERO: Layout = {
  w: 560,
  h: 700,
  card: { w: 292, h: 112 },
  cards: [
    { x: 166, y: 70 },
    { x: 394, y: 210 },
    { x: 166, y: 350 },
    { x: 394, y: 490 },
    { x: 166, y: 630 },
  ],
  start: { x: 300, y: -24 },
  end: { x: 300, y: 724 },
  hub: { x: 280, y: 350 },
  answerW: 480,
  axis: "y",
};

/* Over the first card, under the second, and so on: that's the weave. */
const isOver = (index: number) => index % 2 === 0;

/** A smooth wave through every card centre. */
function threadPath(l: Layout): string {
  const points = [l.start, ...l.cards, l.end];
  let d = `M ${points[0]!.x} ${points[0]!.y}`;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (l.axis === "x") {
      const dx = (b.x - a.x) * 0.55;
      d += ` C ${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`;
    } else {
      const dy = (b.y - a.y) * 0.55;
      d += ` C ${a.x} ${a.y + dy} ${b.x} ${b.y - dy} ${b.x} ${b.y}`;
    }
  }
  return d;
}

/** Where a conversation's knot sits: on the card edge facing the answer. */
function knotPoint(l: Layout, c: Point): Point {
  if (l.axis === "x") return { x: c.x, y: c.y < l.hub.y ? c.y + l.card.h / 2 : c.y - l.card.h / 2 };
  // Phones: on the bottom edge, clear of the words.
  return { x: c.x, y: c.y + l.card.h / 2 };
}

/** A gentle curve from a knot to the hub. */
function linkPath(from: Point, to: Point): string {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  return `M ${from.x} ${from.y} Q ${mx + (to.y - from.y) * 0.12} ${my - (to.x - from.x) * 0.12} ${to.x} ${to.y}`;
}

/** 0→1 as --p moves from a to b (a CSS expression). */
export const ramp = (a: number, b: number) => `clamp(0, calc((var(--p) - ${a}) / ${b - a}), 1)`;
/** 1 inside [a, b], fading in/out over `edge` at each end. */
export const between = (a: number, b: number, edge = 0.03) =>
  `min(${ramp(a - edge, a)}, calc(1 - ${ramp(b - edge, b)}))`;

const N = weaveConversations.length;
const DRAW = { from: 0.1, to: 0.62 };
/** When the thread reaches card i (the cards are evenly spaced along it). */
const reach = (i: number) => DRAW.from + (DRAW.to - DRAW.from) * ((i + 1) / (N + 1));
const LINKS = { from: 0.64, to: 0.8 };
const ANSWER = { from: 0.8, to: 0.9 };
/** Where each of the five beat captions (weaveBeats) takes over. */
export const BEATS = [0, 0.13, 0.4, 0.64, 0.82, 1.01];

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/** Position, entrance and highlight state shared by a card's back and its text. */
function cardBox(layout: Layout, i: number): CSSProperties {
  const at = layout.cards[i]!;
  const { card, w, h } = layout;
  const enter = ramp(0.02 + i * 0.022, 0.09 + i * 0.022);
  const r = reach(i);
  return {
    left: pct(at.x - card.w / 2, w),
    top: pct(at.y - card.h / 2, h),
    width: pct(card.w, w),
    height: pct(card.h, h),
    opacity: `calc(${enter} * (1 - 0.45 * ${ramp(ANSWER.from - 0.04, ANSWER.to)}))`,
    transform: `translateY(calc((1 - ${enter}) * 14px))`,
    "--k": ramp(r - 0.02, r + 0.05),
  } as CSSProperties;
}

function Quote({ c }: { c: WeaveConversation }) {
  const at = c.quote.indexOf(c.highlight);
  if (at < 0) return <>{c.quote}</>;
  return (
    <>
      {c.quote.slice(0, at)}
      <mark
        className="rounded-sm bg-transparent bg-[linear-gradient(var(--accent-soft),var(--accent-soft))] bg-no-repeat px-0.5 text-ink [background-size:calc(var(--k)*100%)_100%]"
      >
        {c.highlight}
      </mark>
      {c.quote.slice(at + c.highlight.length)}
    </>
  );
}

export function Stage({ layout, idPrefix, className }: { layout: Layout; idPrefix: string; className?: string }) {
  // useId() output can contain characters that break url(#…), so keep it to [a-z0-9-].
  const clipId = `weave-over-${idPrefix.replace(/[^a-zA-Z0-9-]/g, "")}`;
  const { w, h, card } = layout;
  const d = threadPath(layout);
  const knots = layout.cards.map((c) => knotPoint(layout, c));
  const thread = { strokeDasharray: 1, strokeDashoffset: `calc(1 - ${ramp(DRAW.from, DRAW.to)})` } as CSSProperties;
  return (
    <div className={cn("relative mx-auto", className)} style={{ aspectRatio: `${w} / ${h}` }}>
      {/* Back layer: the whole thread and the links, under every card. */}
      <svg viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
        <path d={d} pathLength={1} fill="none" className="stroke-accent/15" strokeWidth={10} strokeLinecap="round" style={thread} />
        <path d={d} pathLength={1} fill="none" className="stroke-accent" strokeWidth={3} strokeLinecap="round" style={thread} />
        {knots.map((k, i) => (
          <path
            key={i}
            d={linkPath(k, layout.hub)}
            pathLength={1}
            fill="none"
            className="stroke-olive"
            strokeWidth={1.5}
            strokeDasharray="1"
            style={{ strokeDashoffset: `calc(1 - ${ramp(LINKS.from + i * 0.02, LINKS.to)})`, opacity: 0.75 } as CSSProperties}
          />
        ))}
        <circle
          cx={layout.hub.x}
          cy={layout.hub.y}
          r={layout.axis === "x" ? 9 : 7}
          className="fill-accent"
          style={{ opacity: ramp(LINKS.to - 0.04, LINKS.to) } as CSSProperties}
        />
      </svg>

      {/* The conversations: card backs sit under the "over" thread... */}
      {weaveConversations.map((c, i) => (
        <div key={c.id} className="absolute z-10" style={cardBox(layout, i)}>
          <div
            className="h-full rounded-2xl border bg-surface shadow-float"
            style={{ borderColor: `color-mix(in oklab, var(--accent) calc(var(--k) * 55%), var(--line))` } as CSSProperties}
          />
        </div>
      ))}
      {/* Front layer: the thread again, shown only over the "over" cards. */}
      <svg viewBox={`0 0 ${w} ${h}`} className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible" aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            {layout.cards.map((c, i) =>
              isOver(i) ? <rect key={i} x={c.x - card.w / 2 - 6} y={c.y - card.h / 2 - 6} width={card.w + 12} height={card.h + 12} rx={20} /> : null,
            )}
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <path d={d} pathLength={1} fill="none" className="stroke-bg" strokeWidth={7} strokeLinecap="round" style={thread} />
          <path d={d} pathLength={1} fill="none" className="stroke-accent" strokeWidth={3} strokeLinecap="round" style={thread} />
        </g>
      </svg>

      {/* ...and their words sit above it, so the thread never hides what was said. */}
      {weaveConversations.map((c, i) => (
        <div key={c.id} className="absolute z-[25] px-3 py-2.5 sm:px-4 sm:py-3" style={cardBox(layout, i)}>
          <div className="flex items-baseline justify-between gap-2 [text-shadow:0_0_5px_var(--surface),0_0_2px_var(--surface)]">
            <span className="truncate text-[11px] font-semibold text-ink sm:text-[13px]">{c.who}</span>
            <span className="shrink-0 text-[9px] text-faint sm:text-[11px]">{c.where} · {c.when}</span>
          </div>
          <p className="mt-1.5 text-[10.5px] leading-snug text-muted [text-shadow:0_0_6px_var(--surface),0_0_3px_var(--surface),0_0_1px_var(--surface)] sm:text-[12.5px]">
            “<Quote c={c} />”
          </p>
        </div>
      ))}

      {/* Knots: what Reweave ties off from each conversation. */}
      {weaveConversations.map((c, i) => {
        const k = knots[i]!;
        const r = reach(i);
        return (
          <span
            key={c.id}
            className="absolute z-30 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-accent/60 bg-bg px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-accent-ink shadow-lift sm:text-[10.5px]"
            style={{
              left: pct(k.x, w),
              top: pct(k.y, h),
              opacity: ramp(r + 0.03, r + 0.08),
              scale: `calc(0.6 + 0.4 * ${ramp(r + 0.03, r + 0.08)})`,
            } as CSSProperties}
          >
            {c.knot}
          </span>
        );
      })}

      {/* The answer, woven from all of them. */}
      <div
        className="absolute z-40 -translate-x-1/2 -translate-y-1/2"
        style={{
          left: pct(layout.hub.x, w),
          top: pct(layout.hub.y, h),
          width: pct(layout.answerW, w),
          opacity: ramp(ANSWER.from, ANSWER.to),
          scale: `calc(0.94 + 0.06 * ${ramp(ANSWER.from, ANSWER.to)})`,
        } as CSSProperties}
      >
        <div className="rounded-2xl border border-line-strong bg-surface p-3 text-left shadow-float sm:p-4">
          <div className="flex items-center gap-2 rounded-full border border-line bg-bg px-3 py-1.5">
            <Search size={14} aria-hidden="true" className="shrink-0 text-faint" />
            <span className="text-[11px] font-medium leading-snug text-ink sm:text-[13px]">{weaveAnswer.question}</span>
          </div>
          <p className="mt-2.5 text-[11px] font-semibold text-accent-ink sm:text-[13px]">
            <BrandName />
          </p>
          <p className="mt-1 text-[11px] leading-snug text-ink sm:text-[13px]">{weaveAnswer.answer}</p>
          <p className="mt-2 text-[9.5px] text-faint sm:text-[11px]">
            Woven from {weaveConversations.map((c) => c.who).join(", ")}
          </p>
        </div>
      </div>
    </div>
  );
}
