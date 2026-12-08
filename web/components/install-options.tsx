"use client";
import { Monitor, Smartphone } from "lucide-react";
import { buttonGhost } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { DesktopDownload } from "./desktop-download";
import { InstallDialog } from "./install-dialog";
import { UpdatesForm } from "./updates-form";
import { useDevice } from "./use-device";

const TOKENS = "5,000 free tokens to start";

const COMING_SOON = {
  ios: { icon: Smartphone, label: "iPhone app coming soon", name: "the iPhone app" },
  windows: { icon: Monitor, label: "Windows app coming soon", name: "the Windows app" },
} as const;

/* The install buttons, led by the visitor's own device: Android gets Google Play,
   Mac and Linux get their download, and the other platforms are offered as a link
   underneath. iPhone and Windows have no app yet, so they get "coming soon" and an
   email signup. ChromeOS, unknown devices and the server-rendered first paint get
   both buttons. The "Let’s talk" form (withUpdates) shows on every device except
   iPhone and Windows, where the coming-soon signup takes its place. */
export function InstallOptions({
  instance,
  align = "start",
  withUpdates = false,
}: {
  instance: string;
  align?: "start" | "responsive";
  withUpdates?: boolean;
}) {
  const device = useDevice();
  const row = cn("flex flex-wrap items-center gap-3", align === "responsive" && "justify-center lg:justify-start");
  const note = "mt-3 text-[0.8125rem] text-faint";
  const updates = withUpdates && <UpdatesForm className="mt-6 border-t border-line pt-6" />;

  if (device === "ios" || device === "windows") {
    const soon = COMING_SOON[device];
    return (
      <>
        <div className={row}>
          <button
            type="button"
            disabled
            className={cn(buttonGhost, "px-6 py-3.5 disabled:cursor-not-allowed disabled:opacity-70")}
          >
            <soon.icon size={17} aria-hidden="true" /> {soon.label}
          </button>
        </div>
        <p className={note}>Available now on Android, Mac and Linux · {TOKENS}</p>
        <UpdatesForm
          className="mt-6 border-t border-line pt-6"
          idPrefix={`${instance}-soon`}
          agentTool={withUpdates}
          note={`Drop your email and I’ll let you know when ${soon.name} is ready. — Tushar, founder`}
          submitLabel="Notify me"
        />
      </>
    );
  }
  if (device === "android") {
    return (
      <>
        <div className={row}><InstallDialog /></div>
        <p className={note}>
          Also on <DesktopDownload variant="link" label="Mac and Linux" /> · {TOKENS}
        </p>
        {updates}
      </>
    );
  }
  if (device === "mac" || device === "linux") {
    return (
      <>
        <div className={row}><DesktopDownload variant="primary" /></div>
        <p className={note}>
          Also on <InstallDialog variant="link" label="Android" /> · {TOKENS}
        </p>
        {updates}
      </>
    );
  }
  return (
    <>
      <div className={row}>
        <InstallDialog />
        <DesktopDownload />
      </div>
      <p className={note}>Free on Android, Mac and Linux · {TOKENS}</p>
      {updates}
    </>
  );
}
