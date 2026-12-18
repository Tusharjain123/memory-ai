/* Hand-written so each URL keeps its priority, change frequency, images and
   language alternates (the same entries the Next.js site published). */
import type { APIRoute } from "astro";
import { listPosts } from "@/lib/blog";
import { listUseCases, shareImageFor } from "@/lib/use-cases";
import { hinglishHindi } from "@/lib/use-cases-hi";
import { siteUrl } from "@/lib/seo";

type Entry = {
  url: string;
  lastModified?: string;
  changeFrequency: "weekly" | "monthly" | "yearly";
  priority: number;
  images?: string[];
  languages?: Record<string, string>;
};

function entries(): Entry[] {
  const posts = listPosts();
  const latest = posts[0]?.date;
  return [
    { url: siteUrl, changeFrequency: "weekly", priority: 1 },
    { url: `${siteUrl}/use-cases`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${siteUrl}/how-it-compares`, changeFrequency: "monthly", priority: 0.7 },
    ...listUseCases().map(
      (useCase): Entry => ({
        url: `${siteUrl}/use-cases/${useCase.slug}`,
        changeFrequency: "monthly",
        priority: 0.7,
        images: [`${siteUrl}${shareImageFor(useCase).url}`],
        ...(useCase.slug === hinglishHindi.slug && { languages: { hi: `${siteUrl}${hinglishHindi.path}` } }),
      }),
    ),
    {
      url: `${siteUrl}${hinglishHindi.path}`,
      changeFrequency: "monthly",
      priority: 0.6,
      languages: { en: `${siteUrl}${hinglishHindi.englishPath}` },
    },
    { url: `${siteUrl}/blog`, lastModified: latest, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteUrl}/terms`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteUrl}/refund-policy`, changeFrequency: "yearly", priority: 0.3 },
    ...posts.map(
      (post): Entry => ({
        url: `${siteUrl}/blog/${post.slug}`,
        lastModified: post.date,
        changeFrequency: "monthly",
        priority: 0.6,
        images: [`${siteUrl}${post.cover.src}`],
      }),
    ),
  ];
}

const escape = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const GET: APIRoute = () => {
  const urls = entries().map((entry) =>
    [
      "<url>",
      `<loc>${escape(entry.url)}</loc>`,
      ...Object.entries(entry.languages ?? {}).map(
        ([lang, href]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${escape(href)}" />`,
      ),
      ...(entry.images ?? []).map((src) => `<image:image>\n<image:loc>${escape(src)}</image:loc>\n</image:image>`),
      entry.lastModified && `<lastmod>${new Date(entry.lastModified).toISOString()}</lastmod>`,
      `<changefreq>${entry.changeFrequency}</changefreq>`,
      `<priority>${entry.priority}</priority>`,
      "</url>",
    ]
      .filter(Boolean)
      .join("\n"),
  );
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
