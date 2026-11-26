/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/utils";

export function Wordmark({
  small = false,
  className,
}: {
  small?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-ink",
        small ? "text-[1.5rem]" : "text-[1.75rem]",
        className,
      )}
    >
      <img
        src="/brand/reweave-flowing-r.webp"
        alt=""
        width={small ? 28 : 32}
        height={small ? 28 : 32}
        className="shrink-0 rounded-[22%]"
      />
      <span className="font-brand font-semibold leading-none tracking-[-0.04em]">
        Re<span className="text-accent-ink">weave</span>
      </span>
    </span>
  );
}

/** The name "Reweave" set in the brand font, for use inside running text. */
export function BrandName({ className }: { className?: string }) {
  return (
    <span className={cn("font-brand font-semibold leading-none tracking-[-0.02em] text-accent-ink", className)}>
      Reweave
    </span>
  );
}

/* Sets every "Reweave" in a plain string in the brand font, so copy can stay
   as plain strings in data files. */
export function withBrand(text: string) {
  const parts = text.split("Reweave");
  if (parts.length === 1) return text;
  return parts.flatMap((part, index) =>
    index === 0 ? [part] : [<BrandName key={index} />, part],
  );
}
