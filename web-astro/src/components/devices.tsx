import { CalendarDays, ChevronRight, Inbox, Laptop, Mic, Smartphone } from "lucide-react";
import { reveal, shell } from "@/lib/ui";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";
import { SectionHead } from "./section-head";

/* Phone + Mac, shown together under the hero. The Mac screen is a real
   screenshot; the phone screen is drawn in markup in the app's own dark theme
   (no current phone screenshot yet), so both devices always read as Reweave.
   Device chrome and app screens stay dark in both site themes, like a photo. */
/* `download` is the desktop download button, hydrated as an island by the page. */
export function Devices({ download }: { download?: ReactNode }) {
  return (
    <section aria-labelledby="devices-title" className={cn(shell, "pb-16 pt-8 sm:pb-20 sm:pt-10")}>
      <SectionHead
        label="Phone and Mac"
        title={<span id="devices-title">In the room on your phone. On calls from your Mac.</span>}
        body="Record in-person conversations on Android and meetings from your Mac or Linux laptop. Turn on cloud sync and the same memories show up everywhere."
      />

      <div data-reveal className={cn(reveal, "relative mx-auto mt-12 max-w-[920px] pb-6 sm:mt-16 sm:pb-10")}>
        <MacBook />
        <div className="absolute -bottom-2 right-[2%] w-[27%] min-w-[118px] max-w-[230px] sm:right-[-2%]">
          <Phone />
        </div>
      </div>

      <ul className="mt-8 flex flex-wrap justify-center gap-3 text-sm">
        <li className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-ink">
          <Smartphone size={15} aria-hidden="true" className="text-accent-ink" />
          Android <span className="text-faint">· available now</span>
        </li>
        <li className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-ink">
          <Laptop size={15} aria-hidden="true" className="text-accent-ink" />
          macOS &amp; Linux <span className="text-faint">· available now</span>
        </li>
      </ul>
      <div className="mt-6 flex justify-center">
        {download}
      </div>
    </section>
  );
}

function MacBook() {
  return (
    <figure className="w-[88%] sm:w-[86%]">
      {/* Lid: bezel, notch and screen */}
      <div className="relative rounded-t-[18px] rounded-b-[6px] border border-[#3a3631] bg-[#0d0c0b] p-[1.6%] pb-[2.2%] shadow-[0_30px_80px_-30px_rgb(0_0_0/0.6)]">
        <span aria-hidden="true" className="absolute left-1/2 top-0 h-[2.4%] min-h-[6px] w-[11%] -translate-x-1/2 rounded-b-md bg-[#0d0c0b]" />
        <img
          src="/images/screen-mac-today.webp"
          alt="Reweave for Mac: the Today view with Record, Send bot, search, the library and items to review"
          width={1600}
          height={901}
          loading="lazy"
          className="block aspect-[1600/901] w-full rounded-[6px] object-cover"
        />
      </div>
      {/* Base */}
      <div aria-hidden="true" className="relative mx-[-6%] h-[14px] rounded-b-[14px] bg-gradient-to-b from-[#4a4641] to-[#24211e] sm:h-[18px]">
        <span className="absolute left-1/2 top-0 h-[5px] w-[14%] -translate-x-1/2 rounded-b-md bg-[#1a1816]" />
      </div>
    </figure>
  );
}

/* The phone's Today screen, matching the Mac screenshot's content and the
   app's dark palette. Sized in em so it scales with the phone's width. */
function Phone() {
  return (
    <div
      role="img"
      aria-label="Reweave on Android: the Today view with items to review and today's meetings"
      className="relative aspect-[9/19.2] rounded-[2.4em] border border-[#3a3631] bg-[#0d0c0b] p-[0.45em] text-[clamp(6px,1.25vw,11px)] shadow-[0_24px_60px_-18px_rgb(0_0_0/0.7)]"
    >
      <div className="relative flex h-full flex-col overflow-hidden rounded-[2em] bg-[#1c1a17] font-sans text-[#ece6da]">
        {/* Status bar + camera */}
        <div className="flex items-center justify-between px-[1.6em] pt-[1em] text-[0.9em] font-semibold">
          <span>9:41</span>
          <span aria-hidden="true" className="size-[0.9em] rounded-full bg-black" />
          <span className="opacity-80">5G</span>
        </div>

        <div className="flex-1 px-[1.4em] pt-[1.6em]">
          <div className="flex items-center gap-[0.5em]">
            <img src="/brand/reweave-flowing-r.webp" alt="" className="size-[1.9em] rounded-[22%]" />
            <span className="font-brand text-[1.35em] font-semibold tracking-[-0.03em]">
              Re<span className="text-[#e5987c]">weave</span>
            </span>
          </div>

          <p className="mt-[1.8em] text-[0.95em] text-[#a39c8f]">Friday, 4 December</p>
          <p className="mt-[0.2em] text-[2em] font-semibold leading-none tracking-[-0.03em]">Today</p>

          <Row icon={<Inbox className="size-[1.4em] text-[#e5987c]" />} title="10 items to review" sub="Keep or discard" />
          <p className="mt-[1.6em] text-[0.9em] text-[#a39c8f]">Meetings</p>
          <Row icon={<CalendarDays className="size-[1.4em]" />} title="Client catch-up" sub="11:30 · Google Meet" />
          <Row icon={<CalendarDays className="size-[1.4em]" />} title="Weekly sync" sub="16:00 · Google Meet" />
          <p className="mt-[1.6em] text-[0.9em] text-[#a39c8f]">Promises</p>
          <p className="mt-[0.6em] text-[1em] text-[#a39c8f]">Nothing owed right now.</p>
        </div>

        {/* Record button, as in the app's bottom bar */}
        <div className="px-[1.4em] pb-[1.8em]">
          <div className="flex items-center justify-center gap-[0.5em] rounded-full bg-[#ece6da] py-[0.9em] text-[1.05em] font-semibold text-[#1c1a17]">
            <Mic className="size-[1.2em]" aria-hidden="true" /> Record
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ icon, title, sub }: { icon: React.ReactNode; title: string; sub: string }) {
  return (
    <div className="mt-[1em] flex items-center gap-[0.8em] border-b border-[#34302a] pb-[1em]">
      <span aria-hidden="true">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[1.05em] font-semibold">{title}</p>
        <p className="truncate text-[0.9em] text-[#a39c8f]">{sub}</p>
      </div>
      <ChevronRight aria-hidden="true" className="size-[1.2em] text-[#a39c8f]" />
    </div>
  );
}
