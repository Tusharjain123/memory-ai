"use client";
import { useEffect, useRef } from "react";

/* A soft light that follows the mouse: it warms the background and makes the
   dot grid brighter around the cursor. It sits behind the page content and
   only runs with a fine pointer and motion allowed, so touch screens and
   reduced-motion users get the plain dotted background. */
export function CursorGlow() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ok = matchMedia("(pointer: fine) and (prefers-reduced-motion: no-preference)");
    if (!ok.matches) return;

    let frame = 0;
    let x = 0;
    let y = 0;
    const paint = () => {
      frame = 0;
      el.style.setProperty("--mx", `${x}px`);
      el.style.setProperty("--my", `${y}px`);
    };
    const move = (event: PointerEvent) => {
      x = event.clientX;
      y = event.clientY;
      el.dataset.active = "true";
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const leave = () => {
      el.dataset.active = "false";
    };

    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  return <div ref={ref} aria-hidden="true" data-active="false" className="cursor-glow" />;
}
