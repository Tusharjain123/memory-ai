/** Day groups for memory pickers: "Today", "Yesterday", "Thu 27 Nov" (+ year when not this year). */

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function dayLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

/** "3:05 PM" in the user's locale. */
export function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** Keeps the incoming (newest-first) order; one section per calendar day. */
export function groupByDay<T extends { recordedAt: string }>(items: T[], now: Date = new Date()): Array<{ key: string; title: string; data: T[] }> {
  const sections: Array<{ key: string; title: string; data: T[] }> = [];
  for (const item of items) {
    const key = String(startOfDay(new Date(item.recordedAt)));
    const last = sections[sections.length - 1];
    if (last && last.key === key) last.data.push(item);
    else sections.push({ key, title: dayLabel(item.recordedAt, now), data: [item] });
  }
  return sections;
}
