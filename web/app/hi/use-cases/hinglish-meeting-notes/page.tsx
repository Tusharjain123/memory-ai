import type { Metadata } from "next";
import { Check, ChevronRight, Languages, Plus, X } from "lucide-react";
import { withBrand } from "@/components/brand";
import { RevealInit } from "@/components/reveal-init";
import { SectionHead } from "@/components/section-head";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { TranscriptVisual } from "@/components/use-case-visuals/capture";
import { WaitlistForm } from "@/components/waitlist-form";
import { publicSiteSettings } from "@/lib/server-settings";
import { JsonLd, jsonLdForHindiPage, siteUrl } from "@/lib/seo";
import { displayTitle, lede, reveal, revealChild, sectionTitle, shell } from "@/lib/ui";
import { hinglishHindi as page } from "@/lib/use-cases-hi";
import { getUseCase, shareImageFor } from "@/lib/use-cases";
import { cn } from "@/lib/utils";

const english = getUseCase(page.slug)!;
const image = shareImageFor(english);

export const metadata: Metadata = {
  title: { absolute: `${page.metaTitle} | Reweave` },
  description: page.metaDescription,
  alternates: {
    canonical: page.path,
    languages: { en: `${siteUrl}${page.englishPath}`, hi: `${siteUrl}${page.path}`, "x-default": `${siteUrl}${page.englishPath}` },
  },
  openGraph: { type: "website", url: page.path, locale: "hi_IN", title: page.metaTitle, description: page.metaDescription, images: [image] },
  twitter: { card: "summary_large_image", title: page.metaTitle, description: page.metaDescription, images: [image.url] },
};
export const dynamic = "force-dynamic";

export default function HinglishHindiPage() {
  const { signupAvailable } = publicSiteSettings();
  return (
    <>
      <JsonLd data={jsonLdForHindiPage(page)} />
      <RevealInit />
      <SiteHeader current="use-cases" />
      <main id="main" lang="hi" className="relative overflow-x-clip">
        <section
          aria-labelledby="hi-title"
          className={cn(
            shell,
            "grid grid-cols-[minmax(0,1fr)] items-center gap-12 pb-12 pt-8 sm:pt-10 lg:min-h-[calc(100svh-5rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-10 lg:py-10",
          )}
        >
          <div>
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center justify-between gap-3 [animation:ask-in_0.5s_ease-out_both]">
              <ol className="flex flex-wrap items-center gap-1.5 text-sm text-faint">
                <li>
                  <a href="/" className="transition hover:text-ink">होम</a>
                </li>
                <li aria-hidden="true"><ChevronRight size={14} /></li>
                <li>
                  <a href="/use-cases" className="transition hover:text-ink">Use cases</a>
                </li>
                <li aria-hidden="true"><ChevronRight size={14} /></li>
                <li aria-current="page" className="text-muted">{page.name}</li>
              </ol>
              <a
                href={page.englishPath}
                hrefLang="en"
                lang="en"
                className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs font-medium text-muted transition hover:border-accent hover:text-accent-ink"
              >
                <Languages size={13} aria-hidden="true" /> Read in English
              </a>
            </nav>
            <p className="mt-8 text-sm font-medium text-accent-ink [animation:ask-in_0.6s_ease-out_0.1s_both]">{page.audience}</p>
            <h1
              id="hi-title"
              className={cn(
                displayTitle,
                "mt-5 max-w-[20ch] text-balance text-[clamp(2rem,4vw,3.2rem)] leading-[1.2] tracking-[-0.02em] [animation:hero-word_0.9s_cubic-bezier(0.2,0.7,0.2,1)_0.15s_both]",
              )}
            >
              {page.title}
            </h1>
            <p className={cn(lede, "mt-6 max-w-xl leading-[1.8] [animation:ask-in_0.7s_ease-out_0.5s_both]")}>{withBrand(page.lede)}</p>
            <div className="mt-8 [animation:ask-in_0.7s_ease-out_0.65s_both]" lang="en">
              <WaitlistForm available={signupAvailable} className="mx-0" />
            </div>
          </div>
          <TranscriptVisual
            labels={page.labels}
            text={page.visualText}
            caption={`सवाल: “${page.question}” जवाब: ${page.answer}`}
          />
        </section>

        <section className={cn(shell, "py-16 sm:py-20")}>
          <SectionHead label="समस्या" title="ज़रूरी बात तो बोलकर कही गई थी" />
          <div data-reveal data-reveal-stagger className="group/reveal mx-auto mt-12 grid max-w-5xl gap-5 md:grid-cols-2">
            <div className={cn(revealChild, "rounded-3xl border border-line bg-surface p-6 sm:p-8")}>
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-faint">
                <span className="grid size-6 place-items-center rounded-full border border-line"><X size={13} aria-hidden="true" /></span>
                {withBrand("Reweave के बिना")}
              </p>
              <p className="mt-4 leading-[1.8] text-muted">{page.before}</p>
            </div>
            <div className={cn(revealChild, "rounded-3xl border border-accent/40 bg-surface p-6 shadow-card sm:p-8")}>
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-accent-ink">
                <span className="grid size-6 place-items-center rounded-full bg-accent text-on-ink"><Check size={13} aria-hidden="true" /></span>
                {withBrand("Reweave के साथ")}
              </p>
              <p className="mt-4 leading-[1.8] text-ink">{withBrand(page.after)}</p>
            </div>
          </div>
        </section>

        <section className={cn(shell, "py-16 sm:py-20")}>
          <SectionHead label="कैसे मदद करता है" title="हिंदी-इंग्लिश बातचीत के लिए बना" />
          <ul data-reveal data-reveal-stagger className="group/reveal mx-auto mt-12 grid max-w-5xl gap-px overflow-hidden rounded-3xl border border-line bg-line sm:grid-cols-2">
            {page.features.map((feature, i) => (
              <li key={feature.title} className={cn(revealChild, "bg-surface p-6 sm:p-8")}>
                <span className="font-display text-sm font-semibold tabular-nums text-accent-ink">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="mt-3 text-lg font-semibold text-ink">{feature.title}</h3>
                <p className="mt-2 leading-[1.8] text-muted">{withBrand(feature.body)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="faq" className={cn(shell, "scroll-mt-24 py-16 sm:py-20")}>
          <SectionHead label="सवाल-जवाब" title="अक्सर पूछे जाने वाले सवाल" />
          <div data-reveal className={cn(reveal, "mx-auto mt-10 max-w-3xl divide-y divide-line rounded-3xl border border-line bg-surface px-6 sm:px-8")}>
            {page.faqs.map((item) => (
              <details key={item.q} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-lg font-medium text-ink [&::-webkit-details-marker]:hidden">
                  <h3 className="font-medium">{withBrand(item.q)}</h3>
                  <Plus size={20} aria-hidden="true" className="shrink-0 text-faint transition-transform duration-300 group-open:rotate-45" />
                </summary>
                <p className="pb-6 pr-10 leading-[1.8] text-muted">{withBrand(item.a)}</p>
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
            <h2 className={cn(sectionTitle, "text-balance leading-[1.25]")}>
              बातचीत का <em className="text-accent-ink">धागा</em> थामे रखें
            </h2>
            <div lang="en">
              <WaitlistForm available={signupAvailable} instance="closing" className="mx-0" />
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
