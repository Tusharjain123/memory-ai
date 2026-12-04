import { ArrowUpRight, Download } from "lucide-react";
import { playStoreUrl, playTestingUrl, testersGroupUrl } from "@/lib/access";
import { buttonGhost, buttonPrimary } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { UpdatesForm } from "./updates-form";

/* Early access is open to anyone: join the public testers group, then install
   from Google Play. Rendered in the hero and again in closing sections, so the
   anchor id is prefixed per instance; the header links to the hero one. */
export function EarlyAccess({
  instance = "hero",
  align = "start",
  withUpdates = false,
  className,
}: {
  instance?: "hero" | "closing";
  /** "responsive" centres on small screens and aligns left from lg up (home hero). */
  align?: "start" | "responsive";
  /** Also offer the "Let’s talk" email form (once per page). */
  withUpdates?: boolean;
  className?: string;
}) {
  const id = instance === "hero" ? "early-access" : `${instance}-early-access`;
  return (
    <div id={id} className={cn("mx-auto w-full max-w-[520px] scroll-mt-28", className)}>
      <div className={cn("relative flex flex-wrap items-center gap-3", align === "responsive" && "justify-center lg:justify-start")}>
        {instance === "hero" && <ScribbleArrow />}
        <a
          href={testersGroupUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonPrimary, "px-6 py-3.5")}
        >
          Join early access <ArrowUpRight size={17} aria-hidden="true" />
        </a>
        <a
          href={playStoreUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonGhost, "px-6 py-3.5")}
        >
          <Download size={17} aria-hidden="true" /> Install from Google Play
        </a>
      </div>
      <ol className="mt-4 space-y-1 text-[0.8125rem] leading-relaxed text-muted">
        <li>
          <span className="font-semibold text-ink">1.</span> Join early access with your Google account. It takes one click.
        </li>
        <li>
          <span className="font-semibold text-ink">2.</span> Install Reweave from Google Play with the same account.
        </li>
      </ol>
      <p className="mt-2 text-[0.8125rem] leading-relaxed text-muted">
        Play says the app isn&rsquo;t available?{" "}
        <a
          href={playTestingUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-ink underline underline-offset-2"
        >
          Open the tester page
        </a>{" "}
        in Chrome, tap &ldquo;Become a tester&rdquo;, then install.
      </p>
      <p className="mt-2 text-[0.8125rem] text-faint">Free on Android · 5,000 free tokens to start</p>
      {withUpdates && <UpdatesForm className="mt-6 border-t border-line pt-6" />}
    </div>
  );
}

/* Hand-drawn arrow that leaves the Play button, loops once above the row and
   lands on "Join early access": joining has to happen before installing.
   Pixel-placed against the side-by-side, left-aligned button row, so it only
   shows from xl up, where the buttons always sit on one row. */
function ScribbleArrow() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 260 56"
      className="pointer-events-none absolute bottom-[calc(100%-6px)] left-[160px] hidden h-[56px] w-[260px] overflow-visible xl:block"
    >
      <path
        d="M175 52 C180 32 170 14 148 14 C124 14 122 42 138 40 C156 38 148 6 110 6 C68 6 40 22 28 46"
        pathLength={1}
        fill="none"
        strokeDasharray="1"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-accent-ink [animation:loom-draw_1.1s_cubic-bezier(0.65,0,0.35,1)_1.2s_both]"
      />
      <path
        d="M20 35 L28 47 L40 41"
        fill="none"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-accent-ink [animation:ask-in_0.3s_ease-out_2.2s_both]"
      />
    </svg>
  );
}
