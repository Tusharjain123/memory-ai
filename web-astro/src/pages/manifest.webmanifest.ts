import type { APIRoute } from "astro";
import { siteDescription, siteName } from "@/lib/seo";

export const GET: APIRoute = () =>
  new Response(
    JSON.stringify(
      {
        name: siteName,
        short_name: siteName,
        description: siteDescription,
        start_url: "/",
        display: "standalone",
        background_color: "#1c1a17",
        theme_color: "#1c1a17",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      },
      null,
      2,
    ),
    { headers: { "Content-Type": "application/manifest+json" } },
  );
