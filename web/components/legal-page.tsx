import type { ReactNode } from "react";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { legalUpdated } from "@/lib/legal";
import { displayTitle, eyebrow, shell } from "@/lib/ui";
import { cn } from "@/lib/utils";

/** Plain reading layout for policy pages: header, title, dated body, footer. */
export function LegalPage({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main id="main" className={cn(shell, "pb-24 pt-16 sm:pb-32 sm:pt-20")}>
        <article className="max-w-3xl">
          <p className={eyebrow}>
            <span className="h-0.5 w-7 bg-current" /> {label}
          </p>
          <h1 className={cn(displayTitle, "mt-6 text-[clamp(2.5rem,5vw,3.75rem)] leading-none")}>{title}</h1>
          <p className="mt-4 text-sm text-muted">Last updated {legalUpdated}</p>
          <div
            className={cn(
              "mt-10 space-y-5 text-base leading-relaxed text-ink",
              "[&_h2]:mt-12 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-semibold [&_h2]:tracking-tight",
              "[&_h3]:mt-6 [&_h3]:font-semibold",
              "[&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6 [&_p]:text-ink/90",
              "[&_a]:text-accent-ink [&_a]:underline [&_a]:underline-offset-4",
            )}
          >
            {children}
          </div>
        </article>
      </main>
      <SiteFooter />
    </>
  );
}
