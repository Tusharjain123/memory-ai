import { cn } from "@/lib/utils";
import { DesktopDownload } from "./desktop-download";
import { InstallDialog } from "./install-dialog";
import { UpdatesForm } from "./updates-form";

/* Early access is open to anyone. One button opens the Android install steps (join
   the testers group, then opt in and install from Google Play); the second offers
   the desktop app for the visitor's OS (Mac or Linux). Rendered in the hero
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
      <div className={cn("flex flex-wrap items-center gap-3", align === "responsive" && "justify-center lg:justify-start")}>
        <InstallDialog />
        <DesktopDownload />
      </div>
      <p className="mt-3 text-[0.8125rem] text-faint">Free on Android, Mac and Linux · 5,000 free tokens to start</p>
      {withUpdates && <UpdatesForm className="mt-6 border-t border-line pt-6" />}
    </div>
  );
}
