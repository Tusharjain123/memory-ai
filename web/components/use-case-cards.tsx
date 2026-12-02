import {
  ArrowRight,
  Bot,
  Briefcase,
  Coffee,
  Handshake,
  Languages,
  Laptop,
  Lightbulb,
  Rocket,
  Users,
  type LucideIcon,
} from "lucide-react";
import { listUseCases, type UseCase, type UseCaseIcon } from "@/lib/use-cases";
import { revealChild } from "@/lib/ui";
import { cn } from "@/lib/utils";

export const useCaseIcons: Record<UseCaseIcon, LucideIcon> = {
  rocket: Rocket,
  briefcase: Briefcase,
  handshake: Handshake,
  languages: Languages,
  laptop: Laptop,
  users: Users,
  coffee: Coffee,
  lightbulb: Lightbulb,
  bot: Bot,
};

/* The first conversation's quote, with its key phrase marked. On hover-capable
   screens the mark draws in when the card is hovered or focused; on touch it's
   always drawn (see .uc-mark in globals.css). */
function SampleQuote({ useCase }: { useCase: UseCase }) {
  const moment = useCase.moments[0]!;
  const at = moment.quote.indexOf(moment.highlight);
  return (
    <div className="mt-5 rounded-2xl border border-line bg-bg/60 p-3.5">
      <p className="flex items-center justify-between gap-3 text-[11px] text-faint">
        <span className="font-semibold text-ink">{moment.who}</span>
        <span>
          {moment.where} · {moment.when}
        </span>
      </p>
      <p className="mt-1.5 text-[13px] leading-snug text-muted">
        “
        {at < 0 ? (
          moment.quote
        ) : (
          <>
            {moment.quote.slice(0, at)}
            <mark className="uc-mark rounded-sm bg-transparent px-0.5 text-ink">{moment.highlight}</mark>
            {moment.quote.slice(at + moment.highlight.length)}
          </>
        )}
        ”
      </p>
      <span className="uc-knot mt-2 inline-block rounded-full border border-accent/50 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-accent-ink">
        {moment.knot}
      </span>
    </div>
  );
}

export function UseCaseCard({
  useCase,
  headingLevel = "h2",
}: {
  useCase: UseCase;
  headingLevel?: "h2" | "h3";
}) {
  const Icon = useCaseIcons[useCase.icon];
  const Heading = headingLevel;
  return (
    <a
      href={`/use-cases/${useCase.slug}`}
      className="group flex h-full flex-col rounded-[24px] border border-line bg-surface p-5 shadow-card transition duration-300 hover:-translate-y-1 hover:border-line-strong hover:shadow-lift focus-visible:-translate-y-1 sm:p-6"
    >
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-tint text-accent-ink transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105">
          <Icon size={19} aria-hidden="true" />
        </span>
        <p className="text-xs font-medium text-faint">{useCase.audience}</p>
      </div>
      <Heading className="mt-5 font-display text-xl font-semibold tracking-[-0.02em] text-ink">{useCase.name}</Heading>
      <p className="mt-2 leading-relaxed text-muted">{useCase.hook}</p>
      <SampleQuote useCase={useCase} />
      <span className="mt-auto inline-flex items-center gap-2 pt-5 text-sm font-semibold text-accent-ink">
        See how it works
        <ArrowRight size={16} aria-hidden="true" className="transition-transform group-hover:translate-x-1" />
      </span>
    </a>
  );
}

export function UseCaseGrid({
  useCases = listUseCases(),
  headingLevel = "h2",
  className,
  children,
}: {
  useCases?: UseCase[];
  headingLevel?: "h2" | "h3";
  className?: string;
  /** Extra last cell, e.g. a call to action filling the grid's final row. */
  children?: React.ReactNode;
}) {
  return (
    <ul
      data-reveal
      data-reveal-stagger
      className={cn("group/reveal grid gap-5 sm:grid-cols-2 lg:grid-cols-3", className)}
    >
      {useCases.map((useCase) => (
        <li key={useCase.slug} className={revealChild}>
          <UseCaseCard useCase={useCase} headingLevel={headingLevel} />
        </li>
      ))}
      {children && <li className={revealChild}>{children}</li>}
    </ul>
  );
}

/* Compact links for the home page: every use case, one line each. */
export function UseCaseStrip({ className }: { className?: string }) {
  return (
    <ul
      data-reveal
      data-reveal-stagger
      className={cn("group/reveal mx-auto grid max-w-5xl gap-3 sm:grid-cols-2 lg:grid-cols-3", className)}
    >
      {listUseCases().map((useCase) => {
        const Icon = useCaseIcons[useCase.icon];
        return (
          <li key={useCase.slug} className={revealChild}>
            <a
              href={`/use-cases/${useCase.slug}`}
              className="group flex h-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5 transition duration-300 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift"
            >
              <Icon size={18} aria-hidden="true" className="shrink-0 text-accent-ink" />
              <span className="min-w-0 flex-1 text-[0.9375rem] font-medium leading-snug text-ink">{useCase.name}</span>
              <ArrowRight size={15} aria-hidden="true" className="shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent-ink" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
