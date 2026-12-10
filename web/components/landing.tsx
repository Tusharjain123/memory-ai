"use client";
import { freeTrial } from "@/lib/pricing";
import { withBrand } from "./brand";
import { ArrowRight, CircleCheck, Gift, Plus, Smartphone, Trash2 } from "lucide-react";
import { EarlyAccess } from "./early-access";
import { Devices } from "./devices";
import { HeroGather } from "./hero-gather";
import { HowItWorks } from "./how-it-works";
import { faqs, heroProof, tagline } from "@/lib/site-copy";
import { SiteFooter, SiteHeader } from "./site-chrome";
import { SectionHead } from "./section-head";
import { UseCaseStrip } from "./use-case-cards";
import { Plans } from "./plans";
import { useReveal } from "@/lib/use-reveal";
import {
  displayTitle,
  lede,
  reveal,
  sectionTitle,
  shell,
} from "@/lib/ui";
import { cn } from "@/lib/utils";

const privacy = [
  { icon: Smartphone, title: "Stored on your device", body: "Cloud sync is off until you turn it on." },
  { icon: Trash2, title: "Temporary audio processing", body: "We delete audio from our servers after transcription." },
  { icon: CircleCheck, title: "You choose what to keep", body: "Review the promises and facts Reweave finds before approving them." },
];


const HEADLINE = "The stories woven through your conversations".split(" ");

/* One loose thread under "woven", drawn in once, tied off with a small knot. */
const THREAD = "M3 11 C 28 4, 52 4, 76 9 S 120 15, 140 8";

function WovenWord() {
  return (
    <em className="relative text-accent-ink">
      woven
      <svg
        aria-hidden="true"
        viewBox="0 0 148 18"
        preserveAspectRatio="none"
        className="pointer-events-none absolute -bottom-[0.22em] left-0 h-[0.26em] w-full overflow-visible"
      >
        <path
          d={THREAD}
          pathLength={1}
          fill="none"
          strokeDasharray="1"
          strokeWidth={2.6}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          className="stroke-accent [animation:loom-draw_0.9s_cubic-bezier(0.65,0,0.35,1)_0.9s_both]"
        />
        <circle cx={140} cy={8} r={3} className="fill-accent [animation:ask-in_0.3s_ease-out_1.75s_both]" />
      </svg>
    </em>
  );
}

export function Landing() {
  useReveal();

  return (
    <>
      <SiteHeader onHome />
      <main id="main" className="relative overflow-x-clip">
        {/* ── Hero: the pitch on the left; scattered conversations become one answer on the right ── */}
        <section
          aria-labelledby="hero-title"
          className={cn(
            shell,
            "grid grid-cols-[minmax(0,1fr)] items-center gap-12 pb-12 pt-10 sm:pt-14 lg:min-h-[calc(100svh-5rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-10 lg:py-10",
          )}
        >
          <div className="text-center lg:text-left">
            <h1
              id="hero-title"
              className={cn(
                displayTitle,
                "mx-auto max-w-[18ch] text-balance text-[clamp(2.25rem,4.6vw,3.6rem)] leading-[1.04] tracking-[-0.04em] lg:mx-0",
              )}
            >
              {/* Words rise in one by one; "woven" gets its thread drawn underneath. */}
              {HEADLINE.map((word, i) => (
                <span key={i}>
                  <span
                    className="inline-block [animation:hero-word_0.8s_cubic-bezier(0.2,0.7,0.2,1)_both]"
                    style={{ animationDelay: `${0.08 + i * 0.09}s` }}
                  >
                    {word === "woven" ? <WovenWord /> : word}
                  </span>{" "}
                </span>
              ))}
            </h1>
            <p className={cn(lede, "mx-auto mt-6 max-w-xl [animation:ask-in_0.7s_ease-out_0.7s_both] lg:mx-0")}>
              {withBrand(tagline.lede)}
            </p>
            <div className="mt-8 [animation:ask-in_0.7s_ease-out_0.85s_both]">
              <EarlyAccess align="responsive" className="lg:mx-0" />
            </div>
            {freeTrial && (
              /* The trial is the easiest way in, so it gets its own highlight rather than a line in the list below. */
              <a
                href="#pricing"
                className="group mt-6 inline-flex items-center gap-2.5 rounded-full border border-accent/40 bg-tint py-1.5 pl-1.5 pr-4 text-sm text-ink transition hover:border-accent [animation:ask-in_0.7s_ease-out_0.95s_both]"
              >
                <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-on-ink">
                  <Gift size={13} aria-hidden="true" /> {freeTrial.days}-day Pro trial
                </span>
                <span className="whitespace-nowrap">
                  <span className="sm:hidden max-[359px]:hidden">Free, no card</span>
                  <span className="hidden sm:inline">Every Pro feature free, no card needed</span>
                </span>
                <ArrowRight size={14} aria-hidden="true" className="shrink-0 text-accent-ink transition group-hover:translate-x-0.5" />
              </a>
            )}
            <ul className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-muted [animation:ask-in_0.7s_ease-out_1s_both] lg:justify-start">
              {heroProof.map((item) => (
                <li key={item.label} className="inline-flex items-center gap-2">
                  <item.icon size={15} aria-hidden="true" className="text-accent-ink" />
                  {item.label}
                </li>
              ))}
            </ul>
          </div>
          <HeroGather />
        </section>

        {/* ── Devices: the Android app and the Mac app side by side ── */}
        <Devices />

        {/* ── How it works: steps scroll on the left, a sticky picture follows on the right ── */}
        <section id="how" className={cn(shell, "relative scroll-mt-24 py-16 sm:py-24")}>
          {/* Older media links land on the product explanation during the redesign. */}
          <span id="film" aria-hidden="true" className="absolute top-0 scroll-mt-24" />
          <span id="insights" aria-hidden="true" className="absolute top-0 scroll-mt-24" />
          <span id="demo" aria-hidden="true" className="absolute top-0 scroll-mt-24" />
          <HowItWorks
            head={
              <SectionHead
                align="start"
                label="How it works"
                title="Capture the conversation. Follow the thread."
                body="No note-taking and no tagging. Reweave captures the conversation, picks out what matters, and lets you follow it later."
              />
            }
          />
        </section>

        {/* ── Privacy ── */}
        <section id="privacy" className={cn(shell, "scroll-mt-24 py-16 sm:py-20")}>
          <SectionHead label="Privacy" title="Your conversations stay yours" />
          <div
            data-reveal
            className={cn(reveal, "mt-12 overflow-hidden rounded-3xl border border-line bg-surface")}
          >
            <ul className="grid divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0">
              {privacy.map((item) => (
                <li key={item.title} className="p-6 sm:p-8">
                  <item.icon size={22} aria-hidden="true" className="text-accent-ink" />
                  <h3 className="mt-5 font-semibold text-ink">{item.title}</h3>
                  <p className="mt-2 leading-relaxed text-muted">{withBrand(item.body)}</p>
                </li>
              ))}
            </ul>
            {/* Same three columns as the cards above: heading in the first, text across the other two,
                so the paragraph fills the card without running into overly long lines. */}
            <div className="grid border-t border-line md:grid-cols-3">
              <h3 className="px-6 pt-6 font-semibold text-ink sm:px-8 sm:pt-8 md:pb-8">How Reweave uses Google</h3>
              <p className="px-6 pb-6 pt-2 leading-relaxed text-muted sm:px-8 sm:pb-8 md:col-span-2 md:pt-8">
                {withBrand(
                  "Reweave turns meetings and conversations into searchable notes. We use Google Sign-In to identify your account. If you connect Google Calendar, Reweave reads upcoming events and Google Meet links so you can find your meetings. If you connect Google Meet, Reweave can import available meeting transcripts and turn them into notes.",
                )}
              </p>
            </div>
          </div>
        </section>

        {/* ── Who it's for: links into every use-case page ── */}
        <section id="use-cases" className={cn(shell, "scroll-mt-24 py-16 sm:py-20")}>
          <SectionHead
            label="Built for"
            title="Wherever the important things get said"
            body="Founders, consultants, sales teams, managers. See how Reweave fits the conversations you have every week."
          />
          <UseCaseStrip className="mt-10" />
        </section>

        {/* ── Plans: what Free covers and what Pro adds ── */}
        <section id="pricing" className={cn(shell, "scroll-mt-24 py-16 sm:py-20")}>
          <SectionHead
            label="Plans"
            title="Free to start. Pro when you need more."
            body={`Recording is unlimited and free, and so are memories and Ask. Pro adds sync across your devices, the meeting bot, MCP connections and unlimited folders.${freeTrial ? ` Try Pro free for ${freeTrial.days} days, no card needed.` : ""}`}
          />
          <Plans className="mt-12" />
        </section>

        {/* ── FAQ: centred single column ── */}
        <section id="faq" className={cn(shell, "scroll-mt-24 py-16 sm:py-20")}>
          <SectionHead label="FAQ" title="Fair questions" />
          <div
            data-reveal
            className={cn(reveal, "mx-auto mt-10 max-w-3xl divide-y divide-line rounded-3xl border border-line bg-surface px-6 sm:px-8")}
          >
            {faqs.map((item) => (
              <details key={item.q} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-lg font-medium text-ink [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <Plus
                    size={20}
                    aria-hidden="true"
                    className="shrink-0 text-faint transition-transform duration-300 group-open:rotate-45"
                  />
                </summary>
                <p className="pb-6 pr-10 leading-relaxed text-muted">{withBrand(item.a)}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ── Closing ── */}
        <section className={cn(shell, "pb-12 sm:pb-16")}>
          <div data-reveal className={cn(reveal, "grid grid-cols-[minmax(0,1fr)] items-center gap-6 rounded-2xl border border-line bg-tint px-5 py-8 sm:px-8 sm:py-10 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] md:gap-14 lg:px-12")}>
            <h2 className={cn(sectionTitle, "text-balance")}>
              Pick up the <em className="text-accent-ink">thread</em>
            </h2>
            <EarlyAccess instance="closing" withUpdates className="mx-0" />
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
