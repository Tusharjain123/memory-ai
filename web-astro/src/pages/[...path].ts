/* Runs for any URL that isn't a prebuilt page or file.
   - The old Next.js build leaked internal keys such as `/use-cases/x:hash:0`
     into its HTML and Google still crawls them: those redirect to the real page.
   - Requests on the old domains (trymemory.app, www.) redirect to tryreweave.app.
     Prebuilt pages never reach this code, so production also needs the
     Cloudflare Redirect Rule described in the README for those hosts.
   Everything else gets the site's 404 page with a 404 status. */
import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { metadataKeyTarget } from "@/lib/metadata-key-path";

export const prerender = false;

const canonicalHost = "tryreweave.app";
const redirectHosts = new Set(["trymemory.app", "www.trymemory.app", "www.tryreweave.app"]);

export const ALL: APIRoute = async ({ request, url }) => {
  const host = url.hostname.toLowerCase();
  const keyTarget = metadataKeyTarget(url.pathname);
  if (redirectHosts.has(host) || keyTarget)
    return Response.redirect(`https://${canonicalHost}${keyTarget ?? url.pathname}${url.search}`, 308);

  const page = await (env as unknown as { ASSETS: Fetcher }).ASSETS.fetch(new URL("/404.html", request.url));
  return new Response(page.body, {
    status: 404,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
};
