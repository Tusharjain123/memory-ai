"use client";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/* Shared engine for the use-case hero visuals. Each visual is a short loop of
   numbered steps; elements appear once `step` reaches theirs. The loop pauses
   off screen and in hidden tabs. Reduced motion: the last step, still. */

const REDUCED = "(prefers-reduced-motion: reduce)";
function subscribeReduced(onChange: () => void) {
  const media = window.matchMedia(REDUCED);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** `holds[i]` = milliseconds step i stays before the next; after the last, it restarts. */
export function useStepLoop(holds: number[]) {
  const still = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED).matches, () => false);
  const [step, setStep] = useState(0);
  const [loop, setLoop] = useState(0);
  const root = useRef<HTMLElement>(null);
  const visible = useRef(true);
  const last = holds.length - 1;

  useEffect(() => {
    if (!root.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      visible.current = Boolean(entry?.isIntersecting);
    });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (still) return undefined;
    let timer = 0;
    const advance = () => {
      if (!visible.current || document.hidden) {
        timer = window.setTimeout(advance, 400);
        return;
      }
      if (step >= last) {
        setStep(0);
        setLoop((n) => n + 1);
      } else setStep(step + 1);
    };
    // The very first step waits a little longer so the page can settle.
    timer = window.setTimeout(advance, (holds[step] ?? 1500) + (loop === 0 && step === 0 ? 700 : 0));
    return () => window.clearTimeout(timer);
  }, [step, loop, still, last, holds]);

  return { step: still ? last : step, loop, still, root };
}

/** Classes for something that appears at step `at` (fade + rise). */
export function appear(step: number, at: number, extra?: string) {
  return cn(
    "transition-[opacity,transform] duration-500 ease-out",
    step >= at ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0",
    extra,
  );
}

export function VisualFrame({
  rootRef,
  step,
  labels,
  caption,
  className,
  children,
}: {
  rootRef: React.RefObject<HTMLElement | null>;
  step: number;
  /** One line per step, shown above the stage (repeat a label to hold it). */
  labels: string[];
  /** What the animation shows, for screen readers. */
  caption: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <figure ref={rootRef as React.RefObject<HTMLElement>} className={cn("relative mx-auto w-full max-w-[560px]", className)}>
      <figcaption className="sr-only">{caption}</figcaption>
      <div aria-hidden="true" className="mb-4 grid text-center text-sm font-medium text-faint">
        {labels.map((label, i) => (
          <span
            key={i}
            className={cn(
              "col-start-1 row-start-1 transition-opacity duration-500",
              i === Math.min(step, labels.length - 1) ? "opacity-100" : "opacity-0",
              i === labels.length - 1 && "text-accent-ink",
            )}
          >
            {label}
          </span>
        ))}
      </div>
      <div aria-hidden="true" className="relative min-h-[440px] sm:min-h-[500px]">
        {children}
      </div>
    </figure>
  );
}

/** Small uppercase tag, like the knots on the home hero. */
export function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-block shrink-0 rounded-full border border-accent/50 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-accent-ink",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Animated audio bars. */
export function Wave({ bars = 18, className, live = true }: { bars?: number; className?: string; live?: boolean }) {
  return (
    <span className={cn("flex h-5 items-center gap-[3px]", className)}>
      {Array.from({ length: bars }, (_, i) => (
        <span
          key={i}
          className={cn("h-full w-[3px] origin-center rounded-full bg-accent/70", live && "[animation:film-wave_1.1s_ease-in-out_infinite]")}
          style={{ animationDelay: `${(i * 0.13) % 1.1}s`, transform: live ? undefined : `scaleY(${0.3 + ((i * 37) % 70) / 100})` }}
        />
      ))}
    </span>
  );
}

export const card = "rounded-2xl border border-line bg-surface shadow-card";
