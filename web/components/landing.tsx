"use client";
import { withBrand } from "./brand";
import { CircleCheck, ListChecks, Mic, Plus, Search, Smartphone, Trash2 } from "lucide-react";
import { WaitlistForm } from "./waitlist-form";
import { AskPreview } from "./story-weave";
import { faqs, tagline } from "@/lib/site-copy";
import { SiteFooter, SiteHeader } from "./site-chrome";
import { useReveal } from "@/lib/use-reveal";
import {
  displayTitle,
  lede,
  reveal,
  sectionTitle,
  shell,
} from "@/lib/ui";
import { cn } from "@/lib/utils";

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

const privacy = [
  { icon: Smartphone, title: "Stored on your device", body: "Cloud sync is off until you turn it on." },
  { icon: Trash2, title: "Temporary audio processing", body: "We delete audio from our servers after transcription." },
  { icon: CircleCheck, title: "You choose what to keep", body: "Review the promises and facts Reweave finds before approving them." },
];


function SectionHead({
  label,
  title,
  body,
}: {
  label: string;
  title: React.ReactNode;
  body?: string;
}) {
  return (
    <div data-reveal className={cn(reveal, "mx-auto max-w-3xl text-center")}>
      <p className="text-sm font-medium text-accent-ink">{label}</p>
      <h2 className={cn(sectionTitle, "mt-3 text-balance")}>{title}</h2>
      {body && <p className={cn(lede, "mx-auto mt-4 max-w-xl")}>{withBrand(body)}</p>}
    </div>
  );
}

export function Landing({
  signupAvailable,
}: {
  signupAvailable: boolean;
}) {
  useReveal();

  return (
    <>
      <SiteHeader onHome />
      <main id="main" className="relative overflow-x-clip">
        {/* ── Hero: headline and signup centred, the product answering below ── */}
        <section
          aria-labelledby="hero-title"
          className={cn(shell, "pb-8 pt-12 text-center sm:pb-20 sm:pt-16 lg:pt-20")}
        >
          <h1
            id="hero-title"
            className={cn(
              displayTitle,
              "mx-auto max-w-[20ch] text-balance text-[clamp(2.25rem,5.2vw,4.25rem)] leading-[1.02] tracking-[-0.04em]",
            )}
          >
            The stories <em className="text-accent-ink">woven</em> through your conversations
          </h1>
          <p className={cn(lede, "mx-auto mt-6 max-w-2xl")}>{withBrand(tagline.lede)}</p>
          <div className="mt-8">
            <WaitlistForm available={signupAvailable} />
          </div>
          <AskPreview className="mt-12 sm:mt-14" />
        </section>

        {/* ── How it works: three steps as cards, stitched together by a thread ── */}
        <section id="how" className={cn(shell, "relative scroll-mt-24 py-16 sm:py-24")}>
          {/* Older media links land on the product explanation during the redesign. */}
          <span id="film" aria-hidden="true" className="absolute top-0 scroll-mt-24" />
          <span id="insights" aria-hidden="true" className="absolute top-0 scroll-mt-24" />
          <span id="demo" aria-hidden="true" className="absolute top-0 scroll-mt-24" />
          <SectionHead
            label="How it works"
            title={
              <>
                <span className="sm:whitespace-nowrap">Capture the conversation.</span>{" "}
                <br className="hidden sm:block" />
                Follow the thread.
              </>
            }
            body="No note-taking and no tagging. Reweave captures the conversation, picks out what matters, and lets you follow it later."
          />
          <ol data-reveal className={cn(reveal, "relative mt-12 grid gap-4 md:grid-cols-3 md:gap-6")}>
            {/* The thread runs behind the cards and shows in the gaps between them. */}
            <span
              aria-hidden="true"
              className="absolute left-8 right-8 top-[3.25rem] hidden border-t-2 border-dashed border-accent/50 md:block"
            />
            {steps.map((step, index) => (
              <li
                key={step.title}
                className="relative rounded-2xl border border-line bg-surface p-6 transition duration-300 hover:-translate-y-1 hover:border-accent/50 hover:shadow-float"
              >
                <div className="flex items-center justify-between">
                  <span className="grid size-11 place-items-center rounded-full border border-line bg-bg text-accent-ink">
                    <step.icon size={20} aria-hidden="true" />
                  </span>
                  <span className="text-sm font-medium text-faint">0{index + 1}</span>
                </div>
                <h3 className="mt-6 text-xl font-semibold text-ink">{step.title}</h3>
                <p className="mt-2 leading-relaxed text-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ── Privacy: one panel, three promises ── */}
        <section id="privacy" className={cn(shell, "scroll-mt-24 py-16 sm:py-20")}>
          <SectionHead label="Privacy" title="Your conversations stay yours" />
          <ul
            data-reveal
            className={cn(
              reveal,
              "mt-12 grid divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface md:grid-cols-3 md:divide-x md:divide-y-0",
            )}
          >
            {privacy.map((item) => (
              <li key={item.title} className="p-6 sm:p-8">
                <item.icon size={22} aria-hidden="true" className="text-accent-ink" />
                <h3 className="mt-5 font-semibold text-ink">{item.title}</h3>
                <p className="mt-2 leading-relaxed text-muted">{withBrand(item.body)}</p>
              </li>
            ))}
          </ul>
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
            <WaitlistForm available={signupAvailable} instance="closing" className="mx-0" />
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
