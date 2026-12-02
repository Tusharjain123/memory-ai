"use client";
import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight, Menu, X } from "lucide-react";
import { ThemeToggle } from "./theme-toggle";
import { BrandName, Wordmark } from "./brand";
import { buttonPrimary, shell } from "@/lib/ui";
import { cn } from "@/lib/utils";

const navItems = [
  ["How it works", "#how"],
  ["Privacy", "#privacy"],
  ["Pricing", "#pricing"],
  ["FAQ", "#faq"],
] as const;

function Brand({ small = false }: { small?: boolean }) {
  return (
    <a href="/" aria-label="Reweave home" className="inline-flex shrink-0 rounded-lg">
      <Wordmark small={small} />
    </a>
  );
}

/* Shared header. On the home page the section links are in-page anchors and
   "Join early access" focuses the hero email; elsewhere they lead back home. */
export function SiteHeader({
  onHome = false,
  current,
}: {
  onHome?: boolean;
  current?: "blog" | "use-cases";
}) {
  const [open, setOpen] = useState(false);
  /* The bar is see-through at the top so the dots and glow run under it, and
     only frosts once content scrolls beneath it. */
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  const base = onHome ? "" : "/";
  const focusSignup = () => {
    setOpen(false);
    if (!onHome) return;
    window.setTimeout(
      () =>
        document
          .getElementById("waitlist-email")
          ?.focus({ preventScroll: true }),
      100,
    );
  };
  const links = [
    ...navItems.map(([label, hash]) => [label, `${base}${hash}`] as const),
    ["Use cases", "/use-cases"] as const,
    ["Blog", "/blog"] as const,
  ];
  return (
    <>
      <a
        href="#main"
        className="fixed -top-20 left-6 z-[100] rounded-lg bg-ink p-4 text-on-ink focus:top-3"
      >
        Skip to content
      </a>
      <header
        className={cn(
          "sticky top-0 z-40 border-b transition-[background-color,border-color,backdrop-filter] duration-300",
          scrolled || open
            ? "border-line/70 bg-bg/70 backdrop-blur-xl"
            : "border-transparent bg-transparent",
        )}
      >
        <div className={cn(shell, "flex min-h-[76px] items-center justify-between gap-6")}>
          <Brand />
          <nav
            aria-label="Main navigation"
            className="hidden items-center gap-6 whitespace-nowrap text-[0.9375rem] md:flex lg:gap-8"
          >
            {links.map(([label, href]) => (
              <a
                key={href}
                href={href}
                aria-current={current && href === `/${current}` ? "page" : undefined}
                className="text-muted transition hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink"
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2 sm:gap-3">
            <ThemeToggle />
            <a
              href={`${base}#early-access`}
              onClick={focusSignup}
              className={cn(buttonPrimary, "hidden px-4 py-2.5 sm:inline-flex")}
            >
              Join early access <ArrowRight size={16} />
            </a>
            <button
              type="button"
              aria-label={open ? "Close navigation" : "Open navigation"}
              aria-expanded={open}
              aria-controls="mobile-navigation"
              onClick={() => setOpen(!open)}
              className="grid size-10 place-items-center rounded-full border border-line text-ink md:hidden"
            >
              {open ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
        {open && (
          <nav
            id="mobile-navigation"
            aria-label="Mobile navigation"
            onKeyDown={(event) => {
              if (event.key === "Escape") setOpen(false);
            }}
            className={cn(shell, "flex flex-col pb-4 md:hidden")}
          >
            {[...links, ["Join early access", `${base}#early-access`] as const].map(
              ([label, href]) => (
                <a
                  key={href}
                  href={href}
                  onClick={href.endsWith("#early-access") ? focusSignup : () => setOpen(false)}
                  className="flex items-center justify-between border-b border-line py-4 text-lg text-ink"
                >
                  {label}
                  <ArrowUpRight size={18} className="text-faint" />
                </a>
              ),
            )}
          </nav>
        )}
      </header>
    </>
  );
}

export function SiteFooter({ deckUrl }: { deckUrl?: string }) {
  return (
    <footer className="border-t border-line">
      <div
        className={cn(
          shell,
          "flex flex-col items-start gap-6 py-10 text-sm text-muted sm:flex-row sm:items-center sm:justify-between",
        )}
      >
        <Brand small />
        <p>© {new Date().getFullYear()} <BrandName /> · The stories woven through your conversations.</p>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <a href="/use-cases" className="transition hover:text-ink">
            Use cases
          </a>
          <a href="/how-it-compares" className="transition hover:text-ink">
            How it compares
          </a>
          <a href="/blog" className="transition hover:text-ink">
            Blog
          </a>
          <a href="/privacy" className="transition hover:text-ink">
            Privacy
          </a>
          {deckUrl && (
            <a
              href={deckUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 transition hover:text-ink"
            >
              Product deck <ArrowUpRight size={14} />
            </a>
          )}
        </div>
      </div>
    </footer>
  );
}
