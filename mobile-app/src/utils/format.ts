export function formatTimestamp(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  const minutePart = hours > 0 ? minutes.toString().padStart(2, "0") : String(minutes);
  const secondPart = seconds.toString().padStart(2, "0");
  if (hours > 0) return `${hours}:${minutePart}:${secondPart}`;
  return `${minutePart}:${secondPart}`;
}

export function formatDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} hr ${remainder} min` : `${hours} hr`;
}

export function relativeDate(value: string, now = new Date()): string {
  const date = new Date(value);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((start.getTime() - target.getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days > 1 && days < 7) return date.toLocaleDateString(undefined, { weekday: "long" });
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function greeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/**
 * A due date in words: "Due today", "Due tomorrow", "Due Sun, 29 Nov",
 * "Was due 25 Nov". Never a raw timestamp; null when there's no valid date.
 */
export function dueLabel(value: string | null | undefined, now = new Date()): string | null {
  if (!value) return null;
  const due = new Date(value);
  if (Number.isNaN(due.getTime())) return null;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const days = Math.round((target.getTime() - start.getTime()) / 86_400_000);
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days < 0) return `Was due ${due.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
  return `Due ${due.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}`;
}

/** Who a promise is from, for its meta line. Your own promises need no name ("You promised" says it). */
export function promiseOwner(item: { direction: string; ownerName: string | null }): string | null {
  if (item.direction === "i_owe") return null;
  return item.ownerName;
}
