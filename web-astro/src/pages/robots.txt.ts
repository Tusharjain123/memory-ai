import type { APIRoute } from "astro";
import { siteUrl } from "@/lib/seo";

export const GET: APIRoute = () =>
  new Response(`User-Agent: *\nAllow: /\nDisallow: /api/\n\nHost: ${siteUrl}\nSitemap: ${siteUrl}/sitemap.xml\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
