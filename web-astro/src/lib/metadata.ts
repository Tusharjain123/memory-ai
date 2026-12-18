/* Page metadata for <head>. Pages export a `Meta` object (the same shape the
   site used under Next.js); `resolveMeta` merges it over the site defaults the
   way Next did (a page's top-level key replaces the default wholesale) and
   `metaTags` turns the result into the tags BaseLayout prints. */
import { ogImage, siteDescription, siteName, siteTitle, siteUrl } from "./seo";

type Image = { url: string; width?: number; height?: number; alt?: string };

export type Meta = {
  title?: string | { absolute: string };
  description?: string;
  keywords?: string[];
  authors?: { name: string }[];
  robots?: { index: boolean; follow: boolean; "max-image-preview"?: string; "max-snippet"?: number };
  alternates?: { canonical?: string; languages?: Record<string, string> };
  openGraph?: {
    type?: "website" | "article";
    siteName?: string;
    locale?: string;
    url?: string;
    title?: string;
    description?: string;
    images?: Image[];
    publishedTime?: string;
    authors?: string[];
  };
  twitter?: { card?: string; title?: string; description?: string; images?: string[] };
};

const defaults: Meta = {
  title: siteTitle,
  description: siteDescription,
  keywords: [
    "AI meeting notes",
    "conversation memory",
    "meeting recorder",
    "in-person conversation notes",
    "Google Meet transcript",
    "meeting decisions and action items",
  ],
  robots: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  openGraph: {
    type: "website",
    siteName,
    locale: "en_US",
    url: "/",
    title: siteTitle,
    description: siteDescription,
    images: [ogImage],
  },
  twitter: { card: "summary_large_image", title: siteTitle, description: siteDescription, images: [ogImage.url] },
};

/** "/" → the bare origin, "/x" → origin + path; absolute URLs pass through. */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return path === "/" ? siteUrl : `${siteUrl}${path}`;
}

export function resolveMeta(page: Meta): Meta & { title: string } {
  const merged = { ...defaults, ...page };
  const title =
    page.title === undefined
      ? siteTitle
      : typeof page.title === "string"
        ? `${page.title} | ${siteName}`
        : page.title.absolute;
  return { ...merged, title };
}

export type Tag =
  | { kind: "meta"; attrs: Record<string, string> }
  | { kind: "link"; attrs: Record<string, string> };

export function metaTags(meta: Meta): Tag[] {
  const tags: Tag[] = [];
  const name = (n: string, content?: string) => content !== undefined && tags.push({ kind: "meta", attrs: { name: n, content } });
  const prop = (p: string, content?: string | number) =>
    content !== undefined && tags.push({ kind: "meta", attrs: { property: p, content: String(content) } });
  const link = (attrs: Record<string, string>) => tags.push({ kind: "link", attrs });

  name("description", meta.description);
  name("application-name", siteName);
  meta.authors?.forEach((author) => name("author", author.name));
  if (meta.keywords?.length) name("keywords", meta.keywords.join(","));
  name("category", "productivity");
  if (meta.robots) {
    const r = meta.robots;
    const parts = [r.index ? "index" : "noindex", r.follow ? "follow" : "nofollow"];
    if (r["max-image-preview"]) parts.push(`max-image-preview:${r["max-image-preview"]}`);
    if (r["max-snippet"] !== undefined) parts.push(`max-snippet:${r["max-snippet"]}`);
    name("robots", parts.join(", "));
  }

  const og = meta.openGraph;
  if (og) {
    prop("og:title", og.title);
    prop("og:description", og.description);
    if (og.url) prop("og:url", absoluteUrl(og.url));
    prop("og:site_name", og.siteName);
    prop("og:locale", og.locale);
    og.images?.forEach((image) => {
      prop("og:image", absoluteUrl(image.url));
      prop("og:image:width", image.width);
      prop("og:image:height", image.height);
      prop("og:image:alt", image.alt);
    });
    prop("og:type", og.type);
    prop("article:published_time", og.publishedTime);
    og.authors?.forEach((author) => prop("article:author", author));
  }

  const tw = meta.twitter;
  if (tw) {
    name("twitter:card", tw.card);
    name("twitter:title", tw.title);
    name("twitter:description", tw.description);
    tw.images?.forEach((image) => name("twitter:image", absoluteUrl(image)));
  }

  link({ rel: "icon", href: "/favicon.png", type: "image/png", sizes: "32x32" });
  link({ rel: "icon", href: "/icon-48.png", type: "image/png", sizes: "48x48" });
  link({ rel: "icon", href: "/icon-192.png", type: "image/png", sizes: "192x192" });
  link({ rel: "shortcut icon", href: "/favicon.png" });
  link({ rel: "apple-touch-icon", href: "/apple-touch-icon.png" });
  link({ rel: "manifest", href: "/manifest.webmanifest" });
  if (meta.alternates?.canonical) link({ rel: "canonical", href: absoluteUrl(meta.alternates.canonical) });
  Object.entries(meta.alternates?.languages ?? {}).forEach(([lang, href]) =>
    link({ rel: "alternate", hreflang: lang, href: absoluteUrl(href) }),
  );
  return tags;
}
