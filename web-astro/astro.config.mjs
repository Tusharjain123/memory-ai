// @ts-check
import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import cloudflare from "@astrojs/cloudflare";
import tailwindcss from "@tailwindcss/vite";

// https://astro.build/config
export default defineConfig({
  site: "https://tryreweave.app",
  /* Same URLs as the old site: /blog, /use-cases/x — no trailing slash. */
  trailingSlash: "never",
  build: { format: "file" },
  /* Every page is prebuilt to static HTML; only /api/waitlist runs on demand. */
  output: "static",
  integrations: [react()],
  /* No sessions or image transforms are used, so no KV namespace or Images binding is needed. */
  session: false,
  adapter: cloudflare({ imageService: "passthrough" }),
  vite: { plugins: [tailwindcss()] },
});
