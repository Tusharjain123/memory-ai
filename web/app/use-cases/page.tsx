import type { Metadata } from "next";
import { BotOff, Languages, MonitorSmartphone } from "lucide-react";
import { BrandName } from "@/components/brand";
import { RevealInit } from "@/components/reveal-init";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { UseCaseGrid } from "@/components/use-case-cards";
import { WaitlistForm } from "@/components/waitlist-form";
import { publicSiteSettings } from "@/lib/server-settings";
import { JsonLd, ogImage, jsonLdForUseCaseIndex } from "@/lib/seo";
import { displayTitle, lede, reveal, sectionTitle, shell } from "@/lib/ui";
import { listUseCases } from "@/lib/use-cases";
import { cn } from "@/lib/utils";

const title = "Reweave use cases: who it’s for";
const description =
  "How founders, consultants, sales teams, managers and Hinglish speakers use Reweave to remember what was promised and decided, online and in person.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/use-cases" },
  openGraph: { type: "website", url: "/use-cases", title, description, images: [ogImage] },
  twitter: { card: "summary_large_image", title, description, images: [ogImage.url] },
};
export const dynamic = "force-dynamic";

const HEADLINE = ["For", "people", "whose", "work", "happens", "in", "conversations"];

const proof = [
  { icon: MonitorSmartphone, label: "In person and online" },
  { icon: BotOff, label: "No bot joins" },
  { icon: Languages, label: "Hindi, English, or both" },
];

export default function UseCasesIndex() {
  const { signupAvailable } = publicSiteSettings();
  const useCases = listUseCases();
  return (
    <>
      <JsonLd data={jsonLdForUseCaseIndex(useCases)} />
      <RevealInit />
      <SiteHeader current="use-cases" />
      <main id="main" className="relative overflow-x-clip">
        <header className={cn(shell, "pb-12 pt-14 text-center sm:pb-16 sm:pt-20")}>
          <p className="text-sm font-medium text-accent-ink [animation:ask-in_0.6s_ease-out_both]">Use cases</p>
          <h1
            className={cn(
              displayTitle,
              "mx-auto mt-4 max-w-[20ch] text-balance text-[clamp(2.25rem,5vw,4rem)] leading-[1.04] tracking-[-0.04em]",
            )}
          >
            {HEADLINE.map((word, i) => (
              <span key={i}>
                <span
                  className={cn(
                    "inline-block [animation:hero-word_0.8s_cubic-bezier(0.2,0.7,0.2,1)_both]",
                    word === "conversations" && "italic text-accent-ink",
                  )}
                  style={{ animationDelay: `${0.08 + i * 0.08}s` }}
                >
                  {word}
                </span>{" "}
              </span>
            ))}
          </h1>
          <p className={cn(lede, "mx-auto mt-6 max-w-2xl [animation:ask-in_0.7s_ease-out_0.6s_both]")}>
            Promises, decisions and details get said out loud, on calls, over chai, in the hallway. Pick the situation
            that sounds like your week and see how <BrandName /> keeps the thread.
          </p>
          <ul className="mt-7 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted [animation:ask-in_0.7s_ease-out_0.8s_both]">
            {proof.map((item) => (
              <li key={item.label} className="inline-flex items-center gap-2">
                <item.icon size={15} aria-hidden="true" className="text-accent-ink" />
                {item.label}
              </li>
            ))}
          </ul>
        </header>

        <section aria-label="All use cases" className={cn(shell, "pb-16 sm:pb-24")}>
          <UseCaseGrid useCases={useCases} />
          <p className="mt-10 text-center text-muted">
            Wondering how this differs from a meeting notetaker?{" "}
            <a href="/how-it-compares" className="font-semibold text-accent-ink underline-offset-4 hover:underline">
              See how Reweave compares
            </a>
          </p>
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
              Sounds like your week? <em className="text-accent-ink">Join early</em>
            </h2>
            <WaitlistForm available={signupAvailable} className="mx-0" />
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
