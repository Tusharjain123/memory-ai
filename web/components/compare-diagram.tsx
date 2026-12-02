import { cn } from "@/lib/utils";

/* Two ways to remember a week. Left: a notetaker keeps a separate summary per
   online meeting and misses what happened in person. Right: Reweave runs one
   thread through every conversation and answers from all of them. The thread
   draws in once the figure is revealed (useReveal); the resting state is the
   finished drawing, so reduced motion and no-JS show everything. */

const WEEK = [
  { day: "Mon", label: "Client call", online: true },
  { day: "Tue", label: "Coffee", online: false },
  { day: "Wed", label: "Team Meet", online: true },
  { day: "Thu", label: "Site visit", online: false },
];

const ROW_Y = [70, 150, 230, 310];
const THREAD = "M 710 70 C 762 70, 762 150, 710 150 C 762 150, 762 230, 710 230 C 762 230, 762 310, 710 310 C 762 310, 770 368, 800 368";

const drawn = (delay: number) =>
  `group-data-[reveal=shown]/reveal:[animation:loom-draw_1.6s_cubic-bezier(0.65,0,0.35,1)_${delay}s_both]`;
const popped = (delay: number) =>
  `group-data-[reveal=shown]/reveal:[animation:ask-in_0.5s_ease-out_${delay}s_both]`;

export function CompareDiagram({ className }: { className?: string }) {
  return (
    <figure data-reveal className={cn("group/reveal", className)}>
      <figcaption className="sr-only">
        A week of four conversations: two online meetings and two in person. A meeting notetaker keeps a separate summary
        for each online meeting and misses the in-person ones. Reweave captures all four, runs one thread through them,
        and answers a question from the whole week.
      </figcaption>
      {/* One drawing, shown as two crops: side by side on wide screens, stacked on phones. */}
      <div className="grid gap-4 md:grid-cols-[46fr_52fr] md:gap-0">
        <svg aria-hidden="true" viewBox="0 0 460 420" className="h-auto w-full overflow-hidden font-display">
          <Drawing />
        </svg>
        <svg aria-hidden="true" viewBox="480 0 520 420" className="h-auto w-full overflow-hidden font-display">
          <Drawing />
        </svg>
      </div>
    </figure>
  );
}

function Drawing() {
  return (
    <>
        {/* Panels */}
        <rect x="10" y="10" width="440" height="400" rx="28" className="fill-surface stroke-line" />
        <rect x="490" y="10" width="500" height="400" rx="28" className="fill-surface stroke-accent/40" />
        <text x="40" y="44" className="fill-faint text-[15px] font-semibold">A meeting notetaker</text>
        <text x="520" y="44" className="fill-accent-ink text-[15px] font-semibold">Reweave</text>

        {/* Left: separate boxes, nothing connects them */}
        {WEEK.map((item, i) => {
          const y = ROW_Y[i]!;
          return (
            <g key={item.day} className={popped(0.1 + i * 0.12)}>
              <rect
                x="40"
                y={y - 24}
                width="190"
                height="48"
                rx="14"
                className={item.online ? "fill-bg stroke-line-strong" : "fill-transparent stroke-line [stroke-dasharray:5_5]"}
              />
              <text x="58" y={y + 5} className={cn("text-[14px]", item.online ? "fill-ink" : "fill-faint")}>
                {item.day} · {item.label}
              </text>
              {item.online ? (
                <>
                  <line x1="230" y1={y} x2="268" y2={y} className="stroke-line-strong" strokeWidth="1.5" />
                  <rect x="268" y={y - 20} width="150" height="40" rx="10" className="fill-tint stroke-line" />
                  <text x="284" y={y + 5} className="fill-muted text-[13px]">Summary #{i === 0 ? 1 : 2}</text>
                </>
              ) : (
                <text x="268" y={y + 5} className="fill-faint text-[13px] italic">not captured</text>
              )}
            </g>
          );
        })}
        <text x="40" y="380" className="fill-faint text-[13px]">Two summaries. Two conversations lost.</text>

        {/* Right: every conversation, one thread */}
        {WEEK.map((item, i) => {
          const y = ROW_Y[i]!;
          return (
            <g key={item.day} className={popped(0.2 + i * 0.12)}>
              <rect x="520" y={y - 24} width="190" height="48" rx="14" className="fill-bg stroke-line-strong" />
              <text x="538" y={y + 5} className="fill-ink text-[14px]">
                {item.day} · {item.label}
              </text>
            </g>
          );
        })}
        <path
          d={THREAD}
          pathLength={1}
          fill="none"
          strokeDasharray="1"
          strokeWidth="3"
          strokeLinecap="round"
          className={cn("stroke-accent", drawn(0.7))}
        />
        {ROW_Y.map((y, i) => (
          <circle key={y} cx={710} cy={y} r="5.5" className={cn("fill-accent", popped(0.9 + i * 0.25))} />
        ))}
        <g className={popped(2.2)}>
          <rect x="800" y="340" width="170" height="56" rx="16" className="fill-bg stroke-accent" strokeWidth="1.5" />
          <text x="816" y="364" className="fill-ink text-[12px] font-semibold">What do I owe Priya?</text>
          <text x="816" y="384" className="fill-muted text-[12px]">From all four</text>
        </g>
        <g className={popped(1.9)}>
          <rect x="800" y="56" width="170" height="104" rx="16" className="fill-tint" />
          {["Promises", "Decisions", "Dates", "People"].map((label, i) => (
            <text key={label} x="818" y={84 + i * 21} className="fill-ink text-[13px]">
              <tspan className="fill-accent">● </tspan>
              {label}
            </text>
          ))}
        </g>
    </>
  );
}
