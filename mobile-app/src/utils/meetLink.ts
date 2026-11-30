/**
 * Reads a Google Meet link from whatever was pasted: a full URL (with or
 * without https, query or path suffix) or just the code ("abc-defg-hij").
 * Returns the canonical link the backend accepts, or null.
 */
const CODE = /([a-z]{3}-[a-z]{4}-[a-z]{3})/i;

export function parseMeetLink(input: string): { code: string; url: string } | null {
  const text = input.trim();
  if (!text) return null;
  // The Meet domain must start the link (or a word), so "evil.example/meet.google.com/…" doesn't count.
  const urlMatch = text.match(/(?:^|\s)(?:https?:\/\/)?meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?=$|[/?#\s])/i);
  const bare = !urlMatch && /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(text) ? text.match(CODE) : null;
  const code = (urlMatch?.[1] ?? bare?.[1])?.toLowerCase();
  return code ? { code, url: `https://meet.google.com/${code}` } : null;
}
