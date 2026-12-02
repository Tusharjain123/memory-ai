"use client";
import { useReveal } from "@/lib/use-reveal";

/* Lets server-rendered pages opt into scroll reveals without becoming client components. */
export function RevealInit() {
  useReveal();
  return null;
}
