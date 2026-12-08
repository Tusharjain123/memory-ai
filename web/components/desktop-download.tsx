"use client";
import { useState, useSyncExternalStore } from "react";
import { Check, ChevronDown, Copy, Download, Laptop, Terminal, X } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  type DesktopOS,
  desktopVersion,
  detectDesktopOS,
  linuxAppImage,
  linuxDeb,
  macDownload,
} from "@/lib/downloads";
import { buttonGhost, buttonPrimary } from "@/lib/ui";
import { cn } from "@/lib/utils";

type Platform = "mac" | "linux";

/* The OS never changes while the page is open, so there is nothing to subscribe to.
   The server snapshot is "other" so the first paint matches the server HTML. */
const noSubscribe = () => () => {};
function readOS(): DesktopOS {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return detectDesktopOS({
    userAgent: nav.userAgent,
    platform: nav.userAgentData?.platform || nav.platform,
    maxTouchPoints: nav.maxTouchPoints,
  });
}
function useDesktopOS(): DesktopOS {
  return useSyncExternalStore(noSubscribe, readOS, () => "other");
}

/* Mac and Linux downloads in one dialog that opens on the visitor's own OS.
   The Mac build is signed but not yet notarized (no paid Apple Developer
   account), so Gatekeeper blocks its first launch; the Mac tab walks through
   approving it once in System Settings. */
export function DesktopDownload({ variant = "ghost", className }: { variant?: "primary" | "ghost"; className?: string }) {
  const os = useDesktopOS();
  const [picked, setPicked] = useState<Platform | null>(null);
  const tab: Platform = picked ?? (os === "linux" ? "linux" : "mac");
  const label = os === "mac" ? "Download for Mac" : os === "linux" ? "Download for Linux" : "Mac & Linux app";
  const Icon = os === "linux" ? Terminal : Laptop;

  return (
    <Dialog onOpenChange={(open) => !open && setPicked(null)}>
      <DialogTrigger className={cn(variant === "primary" ? buttonPrimary : buttonGhost, "cursor-pointer px-6 py-3.5", className)}>
        <Icon size={17} aria-hidden="true" /> {label}
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className={cn(
          "max-h-[calc(100svh-2rem)] gap-0 overflow-y-auto rounded-3xl border-line bg-surface p-0 text-left text-ink shadow-lift sm:max-w-[560px]",
          "max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:max-h-[92svh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0",
        )}
      >
        <span aria-hidden="true" className="mx-auto mt-2.5 block h-1 w-10 rounded-full bg-line-strong sm:hidden" />
        <DialogClose className="absolute right-4 top-4 cursor-pointer rounded-full p-1.5 text-muted transition hover:bg-tint hover:text-ink sm:right-5 sm:top-5">
          <X size={18} aria-hidden="true" />
          <span className="sr-only">Close</span>
        </DialogClose>

        <header className="px-6 pb-4 pt-5 sm:px-7 sm:pt-6">
          <DialogTitle className="pr-8 font-display text-lg font-semibold leading-tight tracking-[-0.02em]">
            Get Reweave for your computer
          </DialogTitle>
          <DialogDescription className="mt-1 text-[0.8125rem] text-muted">
            Version {desktopVersion} · records your mic and computer audio, no bot in the call
          </DialogDescription>
        </header>

        <div role="tablist" aria-label="Operating system" className="mx-6 flex gap-1 rounded-full border border-line bg-bg p-1 sm:mx-7">
          {(["mac", "linux"] as const).map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              id={`desktop-tab-${p}`}
              aria-selected={tab === p}
              aria-controls={`desktop-panel-${p}`}
              onClick={() => setPicked(p)}
              className={cn(
                "flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full py-2 text-sm font-semibold transition",
                tab === p ? "bg-ink text-on-ink" : "text-muted hover:text-ink",
              )}
            >
              {p === "mac" ? <Laptop size={15} aria-hidden="true" /> : <Terminal size={15} aria-hidden="true" />}
              {p === "mac" ? "macOS" : "Linux"}
              {os === p && <span className={cn("text-xs font-normal", tab === p ? "opacity-70" : "text-faint")}>· yours</span>}
            </button>
          ))}
        </div>

        <div role="tabpanel" id={`desktop-panel-${tab}`} aria-labelledby={`desktop-tab-${tab}`} className="px-6 pb-6 pt-5 sm:px-7">
          {tab === "mac" ? <MacPanel /> : <LinuxPanel />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MacPanel() {
  return (
    <>
      <a href={macDownload.url} download className={cn(buttonPrimary, "w-full")}>
        <Download size={16} aria-hidden="true" /> Download for Mac
        <span className="font-normal opacity-70">· .dmg · {macDownload.size}</span>
      </a>
      <p className="mt-2 text-center text-xs text-faint">macOS 13 or later · Apple silicon and Intel</p>

      <div className="mt-5 rounded-2xl border border-accent-ink/30 bg-accent-soft/40 p-4 text-[0.8125rem] leading-relaxed">
        <p className="font-semibold text-ink">macOS will block the first launch</p>
        <p className="mt-1 text-muted">
          Reweave isn&rsquo;t notarized by Apple yet, so macOS asks you to approve it once. After that it opens
          like any other app.
        </p>
      </div>

      <ol className="mt-4 space-y-3 text-[0.8125rem] leading-relaxed text-muted">
        <Step n={1}>
          Open the downloaded <Chip>.dmg</Chip> and drag <span className="font-semibold text-ink">Reweave</span>{" "}
          into <span className="font-semibold text-ink">Applications</span>.
        </Step>
        <Step n={2}>
          Open Reweave from Applications. When macOS says it can&rsquo;t verify the app, click <Chip>Done</Chip>{" "}
          (not &ldquo;Move to Bin&rdquo;).
        </Step>
        <Step n={3}>
          Open <Chip>System Settings</Chip> → <Chip>Privacy &amp; Security</Chip>, scroll down to{" "}
          <span className="font-semibold text-ink">Security</span> and click <Chip>Open Anyway</Chip> next to
          &ldquo;Reweave was blocked&rdquo;.
        </Step>
        <Step n={4}>
          Confirm with your password or Touch ID, then click <Chip>Open Anyway</Chip> once more. Done; you
          won&rsquo;t be asked again.
        </Step>
      </ol>

      <details className="group mt-5 text-[0.8125rem]">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-muted transition hover:text-ink [&::-webkit-details-marker]:hidden">
          Mac says the app &ldquo;is damaged&rdquo;, or there&rsquo;s no Open Anyway button?
          <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition group-open:rotate-180" />
        </summary>
        <p className="mt-2 leading-relaxed text-muted">
          The app isn&rsquo;t actually damaged. Some Macs say this about any downloaded app that Apple
          hasn&rsquo;t notarized. Run this in <Chip>Terminal</Chip> to remove the &ldquo;downloaded from the
          internet&rdquo; flag, then open Reweave again:
        </p>
        <Command text="xattr -dr com.apple.quarantine /Applications/Reweave.app" />
      </details>
    </>
  );
}

function LinuxPanel() {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <a href={linuxDeb.url} download className={cn(buttonPrimary, "w-full")}>
          <Download size={16} aria-hidden="true" /> .deb <span className="font-normal opacity-70">· {linuxDeb.size}</span>
        </a>
        <a href={linuxAppImage.url} download className={cn(buttonGhost, "w-full")}>
          <Download size={16} aria-hidden="true" /> AppImage{" "}
          <span className="font-normal opacity-70">· {linuxAppImage.size}</span>
        </a>
      </div>
      <p className="mt-2 text-center text-xs text-faint">64-bit x86 (amd64) · needs PulseAudio or PipeWire</p>

      <div className="mt-5 space-y-5 text-[0.8125rem] leading-relaxed text-muted">
        <section>
          <h3 className="font-semibold text-ink">Ubuntu, Debian, Mint, Pop!_OS</h3>
          <p className="mt-1">Install the .deb from your Downloads folder:</p>
          <Command text={`cd ~/Downloads && sudo apt install ./${linuxDeb.file}`} />
          <p className="mt-2">Then open Reweave from your app launcher.</p>
        </section>
        <section>
          <h3 className="font-semibold text-ink">Any other distro</h3>
          <p className="mt-1">Make the AppImage runnable, then start it:</p>
          <Command text={`cd ~/Downloads && chmod +x ${linuxAppImage.file} && ./${linuxAppImage.file}`} />
          <p className="mt-2">
            Won&rsquo;t start? Install FUSE 2 (<Chip>libfuse2</Chip>, or <Chip>libfuse2t64</Chip> on Ubuntu
            24.04).
          </p>
        </section>
      </div>
    </>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden="true"
        className="mt-px grid size-5 shrink-0 place-items-center rounded-full border border-line-strong text-[0.6875rem] font-semibold text-ink"
      >
        {n}
      </span>
      <span>{children}</span>
    </li>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-md border border-line-strong bg-surface px-1.5 py-px text-xs font-semibold text-ink">
      {children}
    </span>
  );
}

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked; the command is still selectable.
    }
  }

  return (
    <div className="mt-2 flex items-start gap-2 rounded-xl border border-line bg-bg py-2 pl-3 pr-2">
      <code className="min-w-0 flex-1 select-all break-all py-0.5 font-mono text-xs leading-relaxed text-ink">{text}</code>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : "Copy command"}
        className="shrink-0 cursor-pointer rounded-md p-1.5 text-muted transition hover:bg-tint hover:text-ink"
      >
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      </button>
    </div>
  );
}
