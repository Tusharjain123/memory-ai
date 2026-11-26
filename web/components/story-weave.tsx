import { BrandName } from "./brand";
import { Search } from "lucide-react";
import { leaves, storyThreads } from "@/lib/site-copy";
import { cn } from "@/lib/utils";

/* Hero example: one question, Reweave's answer, and the three conversations
   it came from, joined by a thread. The question "types" itself, then the
   answer and sources appear. All of it is CSS (keyframes in globals.css), so
   the server HTML is the finished card and reduced motion simply shows it. */

const story = storyThreads[0];

export function AskPreview({ className }: { className?: string }) {
  return (
    <figure
      id="story"
      aria-label="Example: asking Reweave about past conversations"
      className={cn(
        "mx-auto w-full max-w-2xl scroll-mt-28 rounded-[28px] border border-line bg-surface p-3 text-left shadow-float sm:p-4",
        className,
      )}
    >
      {/* The question, styled as a search field. */}
      <div className="flex items-center gap-3 rounded-full border border-line bg-bg px-4 py-3 sm:px-5">
        <Search size={18} aria-hidden="true" className="shrink-0 text-faint" />
        <p className="min-w-0 text-[0.9375rem] font-medium text-ink sm:text-base">
          <span className="inline-block [animation:ask-type_1.3s_steps(32,end)_0.5s_both]">
            {story.question}
          </span>
        </p>
      </div>

      <div className="px-2 pb-2 pt-5 sm:px-3">
        <p className="text-base [animation:ask-in_0.5s_ease-out_2s_both]">
          <BrandName />
        </p>
        <p className="mt-1 leading-relaxed text-ink [animation:ask-in_0.6s_ease-out_2.1s_both]">
          {story.answer}
        </p>

        <figcaption className="mt-6 text-xs font-medium text-faint [animation:ask-in_0.5s_ease-out_2.6s_both]">
          From these conversations
        </figcaption>
        <ol className="relative mt-3 grid gap-3 sm:grid-cols-3 sm:gap-4">
          {/* The thread joining the three sources (desktop). */}
          <span
            aria-hidden="true"
            className="absolute left-[16.6%] right-[16.6%] top-[7px] hidden h-0.5 origin-left rounded-full bg-accent [animation:ask-draw_0.9s_ease-in-out_2.8s_both] sm:block"
          />
          {/* Same thread, running down on phones. */}
          <span
            aria-hidden="true"
            className="absolute bottom-8 left-[7px] top-2 w-0.5 origin-top rounded-full bg-accent [animation:ask-draw-down_0.9s_ease-in-out_2.8s_both] sm:hidden"
          />
          {story.path.map((id, index) => (
            <li
              key={id}
              style={{ animationDelay: `${2.9 + index * 0.25}s` }}
              className="relative flex gap-3 [animation:ask-in_0.5s_ease-out_both] sm:flex-col sm:items-center sm:gap-2 sm:text-center"
            >
              <span
                aria-hidden="true"
                className="relative mt-1 size-4 shrink-0 rounded-full border-2 border-accent bg-surface sm:mt-0"
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">{leaves[id].title}</p>
                <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted">
                  {leaves[id].detail}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}
