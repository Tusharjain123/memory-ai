"use client";
/* eslint-disable @next/next/no-img-element */
import { useState, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, Check, ChevronDown, Copy, Download, X } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { playStoreUrl, playTestingUrl, testersGroupUrl } from "@/lib/access";
import { buttonGhost, buttonPrimary, textLink } from "@/lib/ui";
import { cn } from "@/lib/utils";

/* The app is in a Play closed test, so "install" is really two steps: join the
   testers group, then opt in on the tester page ("Become a tester"), which links
   on to the Play listing. Skipping the opt-in is what makes Play say "Item not
   found", so the dialog walks through both instead of linking straight to Play. */
export function InstallDialog({
  variant = "button",
  label,
  className,
}: {
  /** "link": inline text that opens the same steps, for "Also on Android". */
  variant?: "button" | "link";
  /** Link text (variant "link" only). */
  label?: ReactNode;
  className?: string;
}) {
  const [joined, setJoined] = useState(false);

  return (
    <Dialog onOpenChange={(open) => !open && setJoined(false)}>
      {variant === "link" ? (
        <DialogTrigger className={cn(textLink, className)}>{label ?? "Android"}</DialogTrigger>
      ) : (
        <DialogTrigger className={cn(buttonPrimary, "cursor-pointer px-6 py-3.5", className)}>
          <Download size={17} aria-hidden="true" /> Install from Google Play
        </DialogTrigger>
      )}
      <DialogContent
        showCloseButton={false}
        className={cn(
          "max-h-[calc(100svh-2rem)] gap-0 overflow-y-auto rounded-3xl border-line bg-surface p-0 text-left text-ink shadow-lift sm:max-w-[680px]",
          // Phones: a bottom sheet the thumb can reach, instead of a centred card.
          "max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:max-h-[92svh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0",
        )}
      >
        <span aria-hidden="true" className="mx-auto mt-2.5 block h-1 w-10 rounded-full bg-line-strong sm:hidden" />
        <DialogClose className="absolute right-4 top-4 cursor-pointer rounded-full p-1.5 text-muted transition hover:bg-tint hover:text-ink sm:right-5 sm:top-5">
          <X size={18} aria-hidden="true" />
          <span className="sr-only">Close</span>
        </DialogClose>

        <header className="flex items-center gap-3.5 px-6 pb-5 pt-5 sm:px-7 sm:pt-6">
          <img src="/icon-192.png" alt="" width={44} height={44} className="size-11 shrink-0 rounded-[24%]" />
          <div className="min-w-0 pr-8">
            <DialogTitle className="font-display text-lg font-semibold leading-tight tracking-[-0.02em]">
              Get Reweave on Android
            </DialogTitle>
            <DialogDescription className="mt-1 text-[0.8125rem] text-muted">
              2 quick steps · same Google account
            </DialogDescription>
          </div>
        </header>

        {/* Side by side from sm up, so the dialog grows in width rather than height. */}
        <ol className="grid gap-3 px-6 sm:grid-cols-2 sm:px-7">
          <StepCard
            n={1}
            state={joined ? "done" : "active"}
            title={joined ? "Joined the group" : "Join the testers group"}
          >
            <p className="text-[0.8125rem] leading-relaxed text-muted">One click with your Google account.</p>
            <div className="mt-auto pt-4">
              <a
                href={testersGroupUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setJoined(true)}
                className={cn(joined ? buttonGhost : buttonPrimary, "w-full")}
              >
                {joined ? "Open again" : "Join the group"} <ArrowUpRight size={16} aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={() => setJoined(true)}
                className={cn(
                  "mt-1.5 w-full cursor-pointer py-1 text-xs text-faint transition hover:text-ink",
                  joined && "invisible",
                )}
              >
                Already joined? Skip
              </button>
            </div>
          </StepCard>

          <StepCard n={2} state={joined ? "active" : "next"} title="Become a tester &amp; install">
            <div className="space-y-2 text-[0.8125rem] text-muted">
              <p className="flex items-center gap-2">
                Tap <Chip>Become a tester</Chip>
              </p>
              <p className="flex items-center gap-2">
                <ArrowRight size={13} aria-hidden="true" className="shrink-0 text-faint" />
                then <Chip>Download on Google Play</Chip>
              </p>
            </div>
            <div className="mt-auto pt-4">
              <a
                href={playTestingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(joined ? buttonPrimary : buttonGhost, "w-full")}
              >
                Open the tester page <ArrowUpRight size={16} aria-hidden="true" />
              </a>
              {/* Matches step 1's skip row so both buttons line up. */}
              <span aria-hidden="true" className="mt-1.5 block py-1 text-xs max-sm:hidden">&nbsp;</span>
            </div>
          </StepCard>
        </ol>

        <Troubleshoot />

        <footer className="mt-5 flex items-center justify-between gap-3 border-t border-line bg-tint/40 px-6 py-4 text-[0.8125rem] sm:px-7">
          <span className="text-muted">Already a tester?</span>
          <a
            href={playStoreUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-ink underline-offset-4 hover:underline"
          >
            Open Google Play <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

function StepCard({
  n,
  state,
  title,
  children,
}: {
  n: number;
  /** "next" is shown dimmed but still usable, since people who joined earlier can start here. */
  state: "active" | "next" | "done";
  title: string;
  children: React.ReactNode;
}) {
  const done = state === "done";
  return (
    <li
      aria-current={state === "active" ? "step" : undefined}
      className={cn(
        "flex flex-col rounded-2xl border p-4 transition-colors",
        state === "active" && "border-accent-ink/50 bg-bg",
        state !== "active" && "border-line bg-bg/40",
      )}
    >
      <div className="mb-2.5 flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className={cn(
            "grid size-6 shrink-0 place-items-center rounded-full text-[0.6875rem] font-semibold",
            done && "bg-accent text-on-ink",
            state === "active" && "bg-ink text-on-ink",
            state === "next" && "border border-line-strong text-muted",
          )}
        >
          {done ? <Check size={13} strokeWidth={3} /> : n}
        </span>
        <h3 className={cn("text-sm font-semibold", state === "active" ? "text-ink" : "text-muted")}>{title}</h3>
      </div>
      <div className={cn("flex flex-1 flex-col", state !== "active" && "opacity-75")}>{children}</div>
    </li>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-md border border-line-strong bg-surface px-2 py-0.5 text-xs font-semibold text-ink">
      {children}
    </span>
  );
}

function Troubleshoot() {
  const [copied, setCopied] = useState(false);

  async function copyTesterLink() {
    try {
      await navigator.clipboard.writeText(playTestingUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked; the steps still work by opening the page.
    }
  }

  return (
    <details className="group mx-6 mt-4 text-[0.8125rem] sm:mx-7">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-muted transition hover:text-ink [&::-webkit-details-marker]:hidden">
        Trouble installing?
        <ChevronDown size={14} aria-hidden="true" className="transition group-open:rotate-180" />
      </summary>
      <ul className="mt-3 space-y-2 leading-relaxed text-muted">
        <li>
          <span className="font-semibold text-ink">Blank Play screen?</span> Paste the tester link into
          Chrome&rsquo;s address bar.{" "}
          <button
            type="button"
            onClick={copyTesterLink}
            className="inline-flex cursor-pointer items-center gap-1 font-semibold text-ink underline underline-offset-2"
          >
            {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
            {copied ? "Copied" : "Copy link"}
          </button>
        </li>
        <li>
          <span className="font-semibold text-ink">&ldquo;Item not found&rdquo;?</span> Check Play is signed in
          with the account you joined with, then give it a few minutes.
        </li>
      </ul>
    </details>
  );
}
