import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, ChevronRight, Plus, X } from "lucide-react";
import { withBrand } from "@/components/brand";
import { UseCaseVisual } from "@/components/use-case-visuals";
import { RevealInit } from "@/components/reveal-init";
import { SectionHead } from "@/components/section-head";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { UseCaseGrid, useCaseIcons } from "@/components/use-case-cards";
import { WaitlistForm } from "@/components/waitlist-form";
import { publicSiteSettings } from "@/lib/server-settings";
import { JsonLd, jsonLdForUseCase } from "@/lib/seo";
import { heroProof } from "@/lib/site-copy";
import { displayTitle, lede, reveal, revealChild, sectionTitle, shell } from "@/lib/ui";
import { audienceInSentence, getUseCase, pageTitle, shareImageFor, type UseCase } from "@/lib/use-cases";
import { cn } from "@/lib/utils";
import { hinglishHindi } from "@/lib/use-cases-hi";
import { siteUrl } from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const useCase = getUseCase((await params).slug);
  if (!useCase) return { title: "Use case not found", robots: { index: false } };
  const url = `/use-cases/${useCase.slug}`;
  const title = pageTitle(useCase);
  return {
    title: { absolute: title },
    description: useCase.metaDescription,
    keywords: [useCase.keyword, "Reweave", "AI memory", "meeting notes"],
    alternates: {
      canonical: url,
      ...(useCase.slug === hinglishHindi.slug && {
        languages: { en: `${siteUrl}${url}`, hi: `${siteUrl}${hinglishHindi.path}`, "x-default": `${siteUrl}${url}` },
      }),
    },
    openGraph: { type: "website", url, title, description: useCase.metaDescription, images: [shareImageFor(useCase)] },
    twitter: { card: "summary_large_image", title, description: useCase.metaDescription, images: [shareImageFor(useCase).url] },
  };
}

export default async function UseCasePage({ params }: Props) {
  const useCase = getUseCase((await params).slug);
  if (!useCase) notFound();
  const { signupAvailable } = publicSiteSettings();
  const Icon = useCaseIcons[useCase.icon];
  const related = useCase.related.map(getUseCase).filter((item): item is UseCase => Boolean(item));

  return (
    <>
      <JsonLd data={jsonLdForUseCase(useCase)} />
      <RevealInit />
      <SiteHeader current="use-cases" />
      <main id="main" className="relative overflow-x-clip">
        {/* ── Hero: who it's for and the promise on the left; their week, woven, on the right ── */}
        <section
          aria-labelledby="use-case-title"
          className={cn(
            shell,
            "grid grid-cols-[minmax(0,1fr)] items-center gap-12 pb-12 pt-8 sm:pt-10 lg:min-h-[calc(100svh-5rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-10 lg:py-10",
          )}
        >
          <div>
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center justify-between gap-3 [animation:ask-in_0.5s_ease-out_both]">
              <ol className="flex flex-wrap items-center gap-1.5 text-sm text-faint">
                <li>
                  <a href="/" className="transition hover:text-ink">
                    Home
                  </a>
                </li>
                <li aria-hidden="true">
                  <ChevronRight size={14} />
                </li>
                <li>
                  <a href="/use-cases" className="transition hover:text-ink">
                    Use cases
                  </a>
                </li>
                <li aria-hidden="true">
                  <ChevronRight size={14} />
                </li>
                <li aria-current="page" className="text-muted">
                  {useCase.name}
                </li>
              </ol>
              {useCase.slug === hinglishHindi.slug && (
                <a
                  href={hinglishHindi.path}
                  hrefLang="hi"
                  lang="hi"
                  className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs font-medium text-muted transition hover:border-accent hover:text-accent-ink"
                >
                  हिंदी में पढ़ें
                </a>
              )}
            </nav>
            <p className="mt-8 inline-flex items-center gap-2.5 text-sm font-medium text-accent-ink [animation:ask-in_0.6s_ease-out_0.1s_both]">
              <span className="grid size-8 place-items-center rounded-lg bg-tint">
                <Icon size={16} aria-hidden="true" />
              </span>
              For {audienceInSentence(useCase)}
            </p>
            <h1
              id="use-case-title"
              className={cn(
                displayTitle,
                "mt-5 max-w-[20ch] text-balance text-[clamp(2.1rem,4.2vw,3.4rem)] leading-[1.05] tracking-[-0.04em] [animation:hero-word_0.9s_cubic-bezier(0.2,0.7,0.2,1)_0.15s_both]",
              )}
            >
              {useCase.title}
            </h1>
            <p className={cn(lede, "mt-6 max-w-xl [animation:ask-in_0.7s_ease-out_0.5s_both]")}>
              {withBrand(useCase.lede)}
            </p>
            <div className="mt-8 [animation:ask-in_0.7s_ease-out_0.65s_both]">
              <WaitlistForm available={signupAvailable} className="mx-0" />
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted [animation:ask-in_0.7s_ease-out_0.8s_both]">
              {heroProof.map((item) => (
                <li key={item.label} className="inline-flex items-center gap-2">
                  <item.icon size={15} aria-hidden="true" className="text-accent-ink" />
                  {item.label}
                </li>
              ))}
            </ul>
          </div>
          <UseCaseVisual
            kind={useCase.visual}
            caption={`An example week for ${audienceInSentence(useCase)}. Asked “${useCase.question}”, Reweave answers: ${useCase.answer}`}
          />
        </section>

        {/* ── Before / after ── */}
        <section className={cn(shell, "py-16 sm:py-20")}>
          <SectionHead label="The problem" title="The important part was said out loud" />
          <div
            data-reveal
            data-reveal-stagger
            className="group/reveal mx-auto mt-12 grid max-w-5xl gap-5 md:grid-cols-2"
          >
            <div className={cn(revealChild, "rounded-3xl border border-line bg-surface p-6 sm:p-8")}>
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-faint">
                <span className="grid size-6 place-items-center rounded-full border border-line">
                  <X size={13} aria-hidden="true" />
                </span>
                {withBrand("Without Reweave")}
              </p>
              <p className="mt-4 leading-relaxed text-muted">{useCase.before}</p>
            </div>
            <div className={cn(revealChild, "relative overflow-hidden rounded-3xl border border-accent/40 bg-surface p-6 shadow-card sm:p-8")}>
              <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 origin-left bg-accent group-data-[reveal=shown]/reveal:[animation:ask-draw_1s_cubic-bezier(0.65,0,0.35,1)_0.4s_both]" />
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-accent-ink">
                <span className="grid size-6 place-items-center rounded-full bg-accent text-on-ink">
                  <Check size={13} aria-hidden="true" />
                </span>
                {withBrand("With Reweave")}
              </p>
              <p className="mt-4 leading-relaxed text-ink">{withBrand(useCase.after)}</p>
            </div>
          </div>
        </section>

        {/* ── What it does for them ── */}
        <section className={cn(shell, "py-16 sm:py-20")}>
          <SectionHead
            label="How it helps"
            title={`Made for ${audienceInSentence(useCase)}`}
          />
          <ul
            data-reveal
            data-reveal-stagger
            className="group/reveal mx-auto mt-12 grid max-w-5xl gap-px overflow-hidden rounded-3xl border border-line bg-line sm:grid-cols-2"
          >
            {useCase.features.map((feature, i) => (
              <li key={feature.title} className={cn(revealChild, "bg-surface p-6 sm:p-8")}>
                <span className="font-display text-sm font-semibold tabular-nums text-accent-ink">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="mt-3 text-lg font-semibold text-ink">{feature.title}</h3>
                <p className="mt-2 leading-relaxed text-muted">{withBrand(feature.body)}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* ── FAQ ── */}
        <section id="faq" className={cn(shell, "scroll-mt-24 py-16 sm:py-20")}>
          <SectionHead label="FAQ" title="Fair questions" />
          <div
            data-reveal
            className={cn(reveal, "mx-auto mt-10 max-w-3xl divide-y divide-line rounded-3xl border border-line bg-surface px-6 sm:px-8")}
          >
            {useCase.faqs.map((item) => (
              <details key={item.q} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-lg font-medium text-ink [&::-webkit-details-marker]:hidden">
                  <h3 className="font-medium">{item.q}</h3>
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

        {/* ── Related ── */}
        {related.length > 0 && (
          <section className={cn(shell, "py-16 sm:py-20")}>
            <div data-reveal className={cn(reveal, "flex flex-wrap items-end justify-between gap-4")}>
              <h2 className={cn(sectionTitle, "text-balance")}>Also used for</h2>
              <a
                href="/use-cases"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted transition hover:text-accent-ink"
              >
                <ArrowLeft size={16} aria-hidden="true" /> All use cases
              </a>
            </div>
            <UseCaseGrid useCases={related} headingLevel="h3" className="mt-10" />
          </section>
        )}

        {/* ── Closing ── */}
        <section className={cn(shell, "pb-12 sm:pb-16")}>
          <div
            data-reveal
            className={cn(
              reveal,
              "grid grid-cols-[minmax(0,1fr)] items-center gap-6 rounded-2xl border border-line bg-tint px-5 py-8 sm:px-8 sm:py-10 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] md:gap-14 lg:px-12",
            )}
          >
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
