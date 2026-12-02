import { withBrand } from "./brand";
import { lede, reveal, sectionTitle } from "@/lib/ui";
import { cn } from "@/lib/utils";

/* Section label, title and optional intro. Shared by the home page and the
   use-case pages; revealed on scroll wherever useReveal() runs. */
export function SectionHead({
  label,
  title,
  body,
  align = "center",
  as: Heading = "h2",
}: {
  label: string;
  title: React.ReactNode;
  body?: string;
  align?: "center" | "start";
  as?: "h1" | "h2";
}) {
  return (
    <div data-reveal className={cn(reveal, "max-w-3xl", align === "center" ? "mx-auto text-center" : "text-left")}>
      <p className="text-sm font-medium text-accent-ink">{label}</p>
      <Heading className={cn(sectionTitle, "mt-3 text-balance")}>{title}</Heading>
      {body && <p className={cn(lede, "mt-4 max-w-xl", align === "center" && "mx-auto")}>{withBrand(body)}</p>}
    </div>
  );
}
