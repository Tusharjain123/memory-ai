"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarClock, Check, CircleDot, ListChecks, Mic, Search } from "lucide-react";
import { withBrand } from "./brand";
import { channels, weaveConversations } from "@/lib/site-copy";
import { cn } from "@/lib/utils";

/* How it works, told while you scroll. Desktop: the three steps scroll past
   on the left while one sticky panel on the right switches to that step's
   picture. Phones/tablets: each step shows its picture inline. A step's
   picture replays (remounts via `key`) each time the step becomes active.
   Under reduced motion the pictures simply show their finished state. */

const steps = [
  {
    title: "Capture",
    icon: Mic,
    body: "Record in person on your phone or computer, or import a Google Meet transcript. No bot joins unless you choose one.",
  },
  {
    title: "Review",
    icon: ListChecks,
    body: "AI picks out the promises, decisions and details in each conversation. You approve what’s kept.",
  },
  {
    title: "Revisit",
    icon: Search,
    body: "Ask in plain words and get answers drawn from across your conversations, or open a brief before you meet someone again.",
  },
];

const delay = (s: number) => ({ animationDelay: `${s}s` });

function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-[28px] border border-line bg-surface p-4 text-left shadow-float sm:p-5", className)}>
      {children}
    </div>
  );
}

/* Step 1: a conversation being recorded, transcript arriving line by line. */
function CaptureVisual() {
  const lines = [weaveConversations[4]!, weaveConversations[2]!];
  return (
    <Panel>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="relative grid size-3 place-items-center">
            <span className="absolute inset-0 rounded-full bg-accent/50 [animation:ask-ping_1.6s_ease-out_infinite]" />
            <span className="size-2 rounded-full bg-accent" />
          </span>
          <span className="text-sm font-semibold text-ink">Recording</span>
        </div>
        <span className="text-xs tabular-nums text-faint">Client meeting · 12:41</span>
      </div>
      <div className="mt-5 flex h-14 items-center gap-[3px]" aria-hidden="true">
        {Array.from({ length: 44 }, (_, i) => (
          <span
            key={i}
            className="flex-1 origin-center rounded-full bg-accent/70 [animation:film-wave_1.2s_ease-in-out_infinite]"
            style={{ height: `${30 + ((i * 37) % 70)}%`, animationDelay: `${-((i * 0.17) % 1.2)}s` }}
          />
        ))}
      </div>
      <ul className="mt-5 space-y-2.5">
        {lines.map((c, i) => (
          <li
            key={c.id}
            className="rounded-2xl border border-line bg-bg px-3.5 py-2.5 [animation:ask-in_0.5s_ease-out_both]"
            style={delay(0.4 + i * 0.7)}
          >
            <p className="text-xs font-semibold text-ink">
              {c.who} <span className="font-normal text-faint">· {c.where}</span>
            </p>
            <p className="mt-1 text-sm leading-snug text-muted">“{c.quote}”</p>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-wrap gap-2">
        {[channels.inPerson, channels.online].map((ch) => (
          <span key={ch.label} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs text-muted">
            <ch.icon size={13} aria-hidden="true" className="text-accent-ink" />
            {ch.label} · {ch.meta}
          </span>
        ))}
      </div>
    </Panel>
  );
}

/* Step 2: what Reweave found, each one ticked off as kept. */
function ReviewVisual() {
  const found = weaveConversations.filter((c) => c.knot !== "Date").slice(0, 4);
  return (
    <Panel>
      <p className="text-sm font-semibold text-ink">{withBrand("Reweave found 4 things worth keeping")}</p>
      <ul className="mt-4 space-y-2.5">
        {found.map((c, i) => (
          <li
            key={c.id}
            className="flex items-start gap-3 rounded-2xl border border-line bg-bg px-3.5 py-3 [animation:ask-in_0.5s_ease-out_both]"
            style={delay(0.2 + i * 0.35)}
          >
            <span className="mt-0.5 shrink-0 rounded-full border border-accent/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-accent-ink">
              {c.knot}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm leading-snug text-ink">{c.highlight}</p>
              <p className="mt-0.5 text-xs text-faint">
                {c.who} · {c.where} · {c.when}
              </p>
            </div>
            {/* Ends "kept": the resting state is the finished one. */}
            <span
              className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-on-ink [animation:ask-in_0.35s_ease-out_both]"
              style={delay(1.2 + i * 0.35)}
            >
              <Check size={14} strokeWidth={3} aria-hidden="true" />
              <span className="sr-only">Kept</span>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/* Step 3: the brief the app opens before you meet someone again. */
function BriefVisual() {
  // weaveConversations: Priya (promise), Arjun (date), Team sync (decision), You (follow-up), Client.
  const [promise, , decision, followUp] = weaveConversations;
  const rows = [
    { label: "You promised", icon: CircleDot, text: "Send the revised deck", meta: `${promise!.where} · ${promise!.when}` },
    { label: "Decided since", icon: Check, text: "Open with the new pricing", meta: `${decision!.who} · ${decision!.when}` },
    { label: "Before you go", icon: CircleDot, text: "Get the final numbers from Arjun", meta: `${followUp!.where} · ${followUp!.when}` },
  ];
  return (
    <Panel>
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-accent-soft text-sm font-semibold text-accent-ink">P</span>
        <div>
          <p className="text-sm font-semibold text-ink">Before you meet Priya</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-faint">
            <CalendarClock size={13} aria-hidden="true" /> Board meeting · Thu, 10 am
          </p>
        </div>
      </div>
      <ul className="mt-5 space-y-2.5">
        {rows.map((row, i) => (
          <li
            key={row.label}
            className="rounded-2xl border border-line bg-bg px-3.5 py-3 [animation:ask-in_0.5s_ease-out_both]"
            style={delay(0.2 + i * 0.3)}
          >
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-olive">{row.label}</p>
            <p className="mt-1 flex items-center gap-2 text-sm text-ink">
              <row.icon size={14} aria-hidden="true" className="shrink-0 text-accent-ink" />
              {row.text}
            </p>
            <p className="mt-0.5 pl-[22px] text-xs text-faint">{row.meta}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Visual({ index }: { index: number }) {
  if (index === 0) return <CaptureVisual />;
  if (index === 1) return <ReviewVisual />;
  return <BriefVisual />;
}

export function HowItWorks({ head }: { head?: ReactNode }) {
  const [active, setActive] = useState(0);
  // How many times each step has become active; used as `key` to replay its picture.
  const [visits, setVisits] = useState([0, 0, 0]);
  const blocks = useRef<(HTMLLIElement | null)[]>([]);
  const activeRef = useRef(0);

  useEffect(() => {
    // The step crossing the middle of the screen is the active one.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const index = blocks.current.indexOf(entry.target as HTMLLIElement);
          if (index < 0) continue;
          if (activeRef.current === index) continue;
          activeRef.current = index;
          setActive(index);
          setVisits((v) => v.map((n, i) => (i === index ? n + 1 : n)));
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    blocks.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
      <div>
        {head}
        {/* Bottom room on desktop so the sticky picture can stay level with the last step. */}
        <ol className="mt-10 lg:mt-4 lg:pb-[22vh]">
          {steps.map((step, index) => (
            <li
              key={step.title}
              ref={(el) => {
                blocks.current[index] = el;
              }}
              data-active={active === index}
              className="group border-l-2 border-line py-8 pl-6 transition-colors duration-500 data-[active=true]:border-accent lg:flex lg:min-h-[52vh] lg:flex-col lg:justify-center"
            >
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full border border-line bg-bg text-faint transition-colors duration-500 group-data-[active=true]:border-accent/60 group-data-[active=true]:text-accent-ink">
                  <step.icon size={18} aria-hidden="true" />
                </span>
                <span className="text-sm font-medium text-faint">0{index + 1}</span>
              </div>
              <h3 className="mt-4 text-2xl font-semibold text-ink lg:text-3xl">{step.title}</h3>
              <p className="mt-2 max-w-md leading-relaxed text-muted transition-opacity duration-500 lg:opacity-60 lg:group-data-[active=true]:opacity-100">
                {withBrand(step.body)}
              </p>
              {/* Phones and tablets: the picture sits right under its step. */}
              <div className="mt-6 lg:hidden">
                <Visual key={visits[index]} index={index} />
              </div>
            </li>
          ))}
        </ol>
      </div>

      {/* Desktop: one sticky panel that switches with the active step. */}
      <div className="relative hidden lg:block">
        {/* Centred in the screen, level with the active step's text. */}
        <div className="sticky top-20 grid h-[calc(100svh-5rem)] content-center">
          {steps.map((step, index) => (
            <div
              key={step.title}
              aria-hidden={active !== index}
              data-active={active === index}
              className="pointer-events-none col-start-1 row-start-1 translate-y-4 self-start opacity-0 transition duration-500 data-[active=true]:pointer-events-auto data-[active=true]:translate-y-0 data-[active=true]:opacity-100"
            >
              <Visual key={visits[index]} index={index} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
