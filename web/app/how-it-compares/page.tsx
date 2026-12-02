import type { Metadata } from "next";
import { Check, Minus, Plus, X } from "lucide-react";
import { BrandName, withBrand } from "@/components/brand";
import { CompareDiagram } from "@/components/compare-diagram";
import { RevealInit } from "@/components/reveal-init";
import { SectionHead } from "@/components/section-head";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { UseCaseGrid } from "@/components/use-case-cards";
import { WaitlistForm } from "@/components/waitlist-form";
import { publicSiteSettings } from "@/lib/server-settings";
import { JsonLd, jsonLdForComparePage, ogImage } from "@/lib/seo";
import { displayTitle, lede, reveal, revealChild, sectionTitle, shell } from "@/lib/ui";
import { getUseCase, type UseCase } from "@/lib/use-cases";
import { cn } from "@/lib/utils";

const title = "AI notetaker vs. AI memory: how Reweave compares";
const description =
  "Meeting notetakers summarise one online call at a time. Reweave records in person and online, then answers across every conversation. Here's the difference.";

export const metadata: Metadata = {
  title: { absolute: "AI Notetaker vs AI Memory: How Reweave Compares" },
  description,
  alternates: { canonical: "/how-it-compares" },
  openGraph: { type: "website", url: "/how-it-compares", title, description, images: [ogImage] },
  twitter: { card: "summary_large_image", title, description, images: [ogImage.url] },
};
export const dynamic = "force-dynamic";

type Mark = "yes" | "no" | "some" | string;
const COLUMNS = ["Bot notetakers", "Desktop notetakers", "Voice recorder apps", "Reweave"];
const ROWS: { label: string; marks: [Mark, Mark, Mark, Mark] }[] = [
  { label: "Online meetings", marks: ["yes", "yes", "some", "yes"] },
  { label: "In-person conversations", marks: ["no", "some", "yes", "yes"] },
  { label: "Nothing joins the call", marks: ["no", "yes", "yes", "yes"] },
  { label: "Answers across all your conversations", marks: ["some", "some", "no", "yes"] },
  { label: "Tracks what you and others promised", marks: ["some", "some", "no", "yes"] },
  { label: "Brief before you meet someone again", marks: ["no", "some", "no", "yes"] },
  { label: "Hindi and English in one sentence", marks: ["Varies", "Varies", "Varies", "yes"] },
  { label: "Linux desktop app", marks: ["n/a", "Rare", "Rare", "yes"] },
  { label: "Stored on your device by default", marks: ["no", "some", "yes", "yes"] },
];

const STEPS = [
  { title: "Capture", body: "Phone for in person, computer for calls, or a Meet bot you send." },
  { title: "Transcribe", body: "Hindi, English or both, with speakers named." },
  { title: "Pick out", body: "Promises, decisions, dates and follow-ups, from each conversation." },
  { title: "You approve", body: "Nothing joins your memory until you keep it." },
  { title: "Ask anytime", body: "One question, answered from every conversation it touched." },
];

const FAQS = [
  {
    q: "What's the difference between an AI notetaker and an AI memory?",
    a: "A notetaker produces a summary of one meeting. An AI memory connects many conversations, online and in person, so you can ask what was promised, decided or changed across all of them, and see where the answer came from.",
  },
  {
    q: "Can Reweave record in-person conversations?",
    a: "Yes. The Android app records conversations in the room, and the Mac and Linux app records calls from your computer. Always tell people when you're recording.",
  },
  {
    q: "Does Reweave need a bot in my meetings?",
    a: "No. Recording from your phone or computer adds nothing to the call. If you can’t attend a Google Meet, Reweave Pro lets you send a visible bot called Reweave Notes.",
  },
  {
    q: "When is a classic meeting notetaker a better fit?",
    a: "If your whole team needs shared notes in one workspace, or every meeting you have is online and one summary each is all you ever read, a team notetaker will do the job. Reweave is for when the important things are said across many conversations, online and in person, and you need to come back and ask what was promised, decided or said.",
  },
];

function Cell({ mark, highlight }: { mark: Mark; highlight: boolean }) {
  if (mark === "yes")
    return (
      <span className={cn("inline-grid size-7 place-items-center rounded-full", highlight ? "bg-accent text-on-ink" : "bg-tint text-ink")}>
        <Check size={15} aria-hidden="true" />
        <span className="sr-only">Yes</span>
      </span>
    );
  if (mark === "no")
    return (
      <span className="inline-grid size-7 place-items-center rounded-full text-faint">
        <X size={15} aria-hidden="true" />
        <span className="sr-only">No</span>
      </span>
    );
  if (mark === "some")
    return (
      <span className="inline-grid size-7 place-items-center rounded-full text-muted">
        <Minus size={15} aria-hidden="true" />
        <span className="sr-only">Some tools</span>
      </span>
    );
  return <span className="text-[13px] text-faint">{mark}</span>;
}

export default function HowItCompares() {
  const { signupAvailable } = publicSiteSettings();
  const featured = ["bot-free-meeting-notes-mac-linux", "send-notetaker-to-meetings", "hinglish-meeting-notes"]
    .map(getUseCase)
    .filter((item): item is UseCase => Boolean(item));

  return (
    <>
      <JsonLd data={jsonLdForComparePage({ title, description, faqs: FAQS })} />
      <RevealInit />
      <SiteHeader />
      <main id="main" className="relative overflow-x-clip">
        <header className={cn(shell, "pb-10 pt-14 text-center sm:pt-20")}>
          <p className="text-sm font-medium text-accent-ink [animation:ask-in_0.6s_ease-out_both]">How it compares</p>
          <h1
            className={cn(
              displayTitle,
              "mx-auto mt-4 max-w-[22ch] text-balance text-[clamp(2.1rem,4.6vw,3.6rem)] leading-[1.05] tracking-[-0.04em] [animation:hero-word_0.9s_cubic-bezier(0.2,0.7,0.2,1)_0.1s_both]",
            )}
          >
            Notetakers remember meetings. <em className="text-accent-ink">Reweave</em> remembers conversations.
          </h1>
          <p className={cn(lede, "mx-auto mt-6 max-w-2xl [animation:ask-in_0.7s_ease-out_0.5s_both]")}>
            A notetaker gives you a summary of one online call. But the promise was made over coffee, the date moved in
            a hallway, and the decision happened on a different call. <BrandName /> captures all of it and connects it.
          </p>
        </header>

        <section aria-label="A week, remembered two ways" className={cn(shell, "pb-16 sm:pb-24")}>
          <CompareDiagram className="mx-auto max-w-5xl" />
        </section>

        {/* ── The comparison ── */}
        <section className={cn(shell, "py-16 sm:py-20")}>
          <SectionHead
            label="Side by side"
            title="What each kind of tool remembers"
            body="Grouped by kind of tool, not brand. Features vary between products, so “some” means some tools in that group do it."
          />
          <div data-reveal className={cn(reveal, "mx-auto mt-12 max-w-5xl overflow-x-auto rounded-3xl border border-line bg-surface")}>
            <table className="w-full min-w-[720px] border-collapse text-left">
              <caption className="sr-only">Capabilities of meeting notetakers, desktop notetakers, voice recorder apps and Reweave</caption>
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className="sticky left-0 bg-surface px-5 py-4 text-sm font-medium text-faint">
                    What you get
                  </th>
                  {COLUMNS.map((column, i) => (
                    <th
                      key={column}
                      scope="col"
                      className={cn("px-4 py-4 text-center text-sm font-semibold", i === 3 ? "bg-tint text-accent-ink" : "text-ink")}
                    >
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map((row) => (
                  <tr key={row.label} className="border-b border-line last:border-0">
                    <th scope="row" className="sticky left-0 bg-surface px-5 py-3.5 text-[0.9375rem] font-medium text-ink">
                      {row.label}
                    </th>
                    {row.marks.map((mark, i) => (
                      <td key={i} className={cn("px-4 py-3.5 text-center", i === 3 && "bg-tint")}>
                        <Cell mark={mark} highlight={i === 3} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mx-auto mt-4 max-w-5xl text-sm text-faint">
            Based on how each kind of tool typically works in December 2026. Check a specific product before choosing.
          </p>
        </section>

        {/* ── How a conversation becomes memory ── */}
        <section className={cn(shell, "py-16 sm:py-20")}>
          <SectionHead label="The flow" title="How a conversation becomes memory" />
          <ol data-reveal data-reveal-stagger className="group/reveal relative mx-auto mt-14 grid max-w-5xl gap-4 md:grid-cols-5">
            {/* The thread running through every step (desktop). */}
            <svg aria-hidden="true" viewBox="0 0 1000 40" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-[10%] top-6 hidden h-10 w-[80%] md:block">
              <path
                d="M0 20 C 60 0, 140 40, 250 20 S 440 0, 500 20 S 690 40, 750 20 S 940 0, 1000 20"
                pathLength={1}
                fill="none"
                strokeDasharray="1"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
                className="stroke-accent/60 group-data-[reveal=shown]/reveal:[animation:loom-draw_1.8s_cubic-bezier(0.65,0,0.35,1)_0.3s_both]"
              />
            </svg>
            {STEPS.map((step, i) => (
              <li key={step.title} className={cn(revealChild, "relative text-center")}>
                <span className="relative mx-auto grid size-12 place-items-center rounded-full border border-accent/50 bg-surface font-display text-sm font-semibold text-accent-ink shadow-card">
                  {i + 1}
                </span>
                <h3 className="mt-4 font-semibold text-ink">{step.title}</h3>
                <p className="mx-auto mt-1.5 max-w-[22ch] text-sm leading-relaxed text-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ── Honest fit ── */}
        <section className={cn(shell, "py-16 sm:py-20")}>
          <div data-reveal data-reveal-stagger className="group/reveal mx-auto grid max-w-5xl gap-5 md:grid-cols-2">
            <div className={cn(revealChild, "rounded-3xl border border-accent/40 bg-surface p-6 shadow-card sm:p-8")}>
              <h2 className="text-lg font-semibold text-ink">{withBrand("Reweave fits if…")}</h2>
              <ul className="mt-4 space-y-3 leading-relaxed text-muted">
                {[
                  "Important things get said in person, not just on calls",
                  "You need to remember who promised what, across weeks",
                  "You want to ask one question and get the answer from every conversation",
                  "You'd like a quick brief before you meet someone again",
                  "You don't want a bot sitting in your calls",
                  "Your conversations switch between Hindi and English",
                  "You work on a Mac or Linux and want your phone to keep up",
                  "You'd rather keep your conversations on your own device",
                ].map((item) => (
                  <li key={item} className="flex gap-3">
                    <Check size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-accent-ink" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className={cn(revealChild, "rounded-3xl border border-line bg-surface p-6 sm:p-8")}>
              <h2 className="text-lg font-semibold text-ink">A team notetaker fits better if…</h2>
              <ul className="mt-4 space-y-3 leading-relaxed text-muted">
                {[
                  "Your whole team needs shared notes in one workspace",
                  "Every meeting is online, one summary each is enough, and you rarely look back",
                ].map((item) => (
                  <li key={item} className="flex gap-3">
                    <Minus size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-faint" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ── Where the difference shows ── */}
        <section className={cn(shell, "py-16 sm:py-20")}>
          <SectionHead label="See it in practice" title="Where the difference shows" />
          <UseCaseGrid useCases={featured} headingLevel="h3" className="mt-10" />
        </section>

        {/* ── FAQ ── */}
        <section id="faq" className={cn(shell, "scroll-mt-24 py-16 sm:py-20")}>
          <SectionHead label="FAQ" title="Fair questions" />
          <div data-reveal className={cn(reveal, "mx-auto mt-10 max-w-3xl divide-y divide-line rounded-3xl border border-line bg-surface px-6 sm:px-8")}>
            {FAQS.map((item) => (
              <details key={item.q} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-lg font-medium text-ink [&::-webkit-details-marker]:hidden">
                  <h3 className="font-medium">{item.q}</h3>
                  <Plus size={20} aria-hidden="true" className="shrink-0 text-faint transition-transform duration-300 group-open:rotate-45" />
                </summary>
                <p className="pb-6 pr-10 leading-relaxed text-muted">{withBrand(item.a)}</p>
              </details>
            ))}
          </div>
        </section>

        <section className={cn(shell, "pb-12 sm:pb-16")}>
          <div
            data-reveal
            className={cn(
              reveal,
              "grid grid-cols-[minmax(0,1fr)] items-center gap-6 rounded-2xl border border-line bg-tint px-5 py-8 sm:px-8 sm:py-10 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] md:gap-14 lg:px-12",
            )}
          >
            <h2 className={cn(sectionTitle, "text-balance")}>
              Remember the <em className="text-accent-ink">whole</em> conversation
            </h2>
            <WaitlistForm available={signupAvailable} className="mx-0" />
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
