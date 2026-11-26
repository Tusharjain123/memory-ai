import { NextResponse, type NextRequest } from "next/server";

/* The site moved from trymemory.app to tryreweave.app. Any request on the
   old domain (or on www.) gets a permanent redirect to the same path and
   query on the canonical domain, so old links, bookmarks and search results
   keep working and pass their ranking on to the new address. */
const canonicalHost = "tryreweave.app";
const redirectHosts = new Set([
  "trymemory.app",
  "www.trymemory.app",
  "www.tryreweave.app",
]);

export function proxy(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-host")?.split(",")[0];
  const host = (forwarded ?? request.headers.get("host") ?? "")
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "");
  if (!redirectHosts.has(host)) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  return NextResponse.redirect(`https://${canonicalHost}${pathname}${search}`, 308);
}
