import { cn } from "@/lib/utils";
import { InstallOptions } from "./install-options";

/* Early access is open to anyone. The install buttons lead with the visitor's
   device (see InstallOptions): Google Play steps on Android, the desktop app on
   Mac or Linux, "coming soon" plus an email signup on iPhone and Windows, both buttons elsewhere. Rendered in the hero
   and again in closing sections, so the anchor id is prefixed per instance; the
   header links to the hero one. */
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
      <InstallOptions instance={instance} align={align} withUpdates={withUpdates} />
    </div>
  );
}
