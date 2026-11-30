/** Quick reminder choices, computed from "now" in the device's time zone. */
export type ReminderPreset = { key: string; label: string; at: Date };

function at(base: Date, days: number, hours: number, minutes = 0): Date {
  const date = new Date(base);
  date.setDate(date.getDate() + days);
  date.setHours(hours, minutes, 0, 0);
  return date;
}

function clock(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function reminderPresets(now = new Date()): ReminderPreset[] {
  const presets: ReminderPreset[] = [];
  const later = new Date(now.getTime() + 3 * 60 * 60_000);
  later.setMinutes(Math.ceil(later.getMinutes() / 15) * 15, 0, 0);
  if (later.getDate() === now.getDate()) presets.push({ key: "later", label: `Later today · ${clock(later)}`, at: later });
  if (now.getHours() < 17) presets.push({ key: "evening", label: `This evening · ${clock(at(now, 0, 18))}`, at: at(now, 0, 18) });
  presets.push({ key: "tomorrow", label: `Tomorrow · ${clock(at(now, 1, 9))}`, at: at(now, 1, 9) });
  // Next Monday (a week ahead when today is Monday).
  const toMonday = ((8 - now.getDay()) % 7) || 7;
  presets.push({ key: "monday", label: `Next Monday · ${clock(at(now, toMonday, 9))}`, at: at(now, toMonday, 9) });
  return presets;
}

/** Day choices for "pick a date": today and the next 13 days. */
export function reminderDays(now = new Date()): Array<{ key: string; label: string; offset: number }> {
  return Array.from({ length: 14 }, (_, offset) => {
    const day = at(now, offset, 12);
    const label = offset === 0 ? "Today" : offset === 1 ? "Tomorrow" : day.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
    return { key: `d${offset}`, label, offset };
  });
}

/** "9:30", "09:30", "9.30", "930", "9 pm" → hours and minutes; null if not a time. */
export function parseClock(text: string): { hours: number; minutes: number } | null {
  const match = text.trim().toLowerCase().match(/^(\d{1,2})(?:[:.]?(\d{2}))?\s*(am|pm)?$/);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  const meridiem = match[3];
  if (minutes > 59) return null;
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (meridiem === "pm" ? 12 : 0);
  } else if (hours > 23) {
    return null;
  }
  return { hours, minutes };
}

export function reminderAt(dayOffset: number, hours: number, minutes: number, now = new Date()): Date {
  return at(now, dayOffset, hours, minutes);
}

/** "Today 18:00", "Tomorrow 9:00", "Wed 3 Dec 9:00"; "overdue" style is the caller's job. */
export function formatReminder(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((startOfDay(date) - startOfDay(now)) / 86_400_000);
  const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday"
    : date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  return `${day} ${clock(date)}`;
}
