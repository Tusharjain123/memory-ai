import type { APIRoute } from "astro";
import { handleWaitlist } from "@/lib/waitlist";
import { serverSettings } from "@/lib/server-settings";

/* The only route that runs on demand; every page is prebuilt. */
export const prerender = false;

export const POST: APIRoute = ({ request }) => handleWaitlist(request, serverSettings());
