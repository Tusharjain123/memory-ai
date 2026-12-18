# Reweave website (Astro)

tryreweave.app, built with [Astro](https://docs.astro.build) and hosted on Cloudflare Workers. It replaces the Next.js/vinext site in `../web` with the same pages, copy, styling and URLs.

Every page is prebuilt to static HTML at build time. Only the parts that need JavaScript ("islands") load it: the header (mobile menu, theme toggle), the install/early-access buttons, the hero animation, How it works, the use-case visuals and the cursor glow. The only code that runs per request is `/api/waitlist` and the catch-all redirect/404 route.

## Run locally

Requires Node 22.23.4+ (`.nvmrc` pins 22.24.0).

```sh
nvm use
npm ci
npm run dev        # http://localhost:4321
npm run build      # outputs .cloudflare/output
npm run preview    # serve the production build in workerd
```

For the email form locally, put `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in `.dev.vars`. There is no staging Supabase, so a local submit writes to production.

## Verify

```sh
npm run check      # astro check (TypeScript + .astro files)
npm test           # unit tests: waitlist, downloads, use cases, redirect keys
```

## Deploy (Cloudflare)

1. Log in once: `npx cf auth login` (opens the browser). Check with `npx cf auth whoami`.
2. Test without uploading: `npx cf deploy --dry-run`.
3. Deploy: `npm run deploy` (`astro build && cf deploy`). It creates/updates the Worker `reweave-web` (named in `cloudflare.config.ts`) and prints a `*.workers.dev` URL.
4. Secrets: put `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (and optionally `DECK_URL`) in `.dev.vars` and deploy with `npx cf deploy --secrets-file .dev.vars`, or add them in the dashboard (Worker → Settings → Variables and Secrets). Without them the email form reports that it is unavailable.
5. Domain: dashboard → Workers & Pages → `reweave-web` → Settings → Domains & Routes → Add → Custom domain → `tryreweave.app`. The domain's DNS must be on Cloudflare; Cloudflare creates the DNS record and certificate.
6. Old domains: static pages are served straight from Cloudflare's asset store, so the Worker never sees requests for them. On each zone, add a Redirect Rule (Rules → Redirect Rules): hostname is `trymemory.app`, `www.trymemory.app` or `www.tryreweave.app` → dynamic `concat("https://tryreweave.app", http.request.uri.path)`, keep query string, 308. Each hostname needs a proxied DNS record (orange cloud) for the rule to run.

## Where things live

- `src/pages/`: routes. Each `.astro` page renders a view and passes the interactive pieces in as islands through named slots (`<EarlyAccess slot="heroCta" client:load />`).
- `src/views/`: page bodies as React components, rendered to static HTML. Island slots arrive as props (`heroCta`, `visual`, `closingCta`, …).
- `src/components/`: shared React components (unchanged from the Next.js site). `landing.tsx` is the home page body.
- `src/layouts/BaseLayout.astro`: `<head>`, theme script, JSON-LD, header and footer.
- `src/lib/metadata.ts`: page metadata → head tags. It reproduces the Next.js rules (a page's `openGraph`/`twitter` replaces the default wholesale; string titles get `| Reweave`).
- `src/lib/seo.ts`: site name, URLs and all structured data.
- `src/lib/reveal.ts`: scroll reveals (plain script).
- `src/pages/sitemap.xml.ts`, `robots.txt.ts`, `manifest.webmanifest.ts`: generated at build.
- `src/pages/[...path].ts`: redirects old domains and leaked `/path:hash` URLs; everything else gets `404.html` with a 404 status.
- `src/lib/blog.ts`: blog posts. To add a post, append to `posts` and put its images in `public/blog/<slug>/`.

Styling is Tailwind v4 utilities in the components; tokens and keyframes are in `src/styles/globals.css`. Tailwind only generates classes written out in full, so never build class names from strings at runtime.

## Adding an island

A React component with state or effects must be hydrated from an `.astro` file with a `client:*` directive; inside a static React tree it renders but never runs. Give the view a `ReactNode` prop, then pass the island in as a named slot from the page:

```astro
<UseCasePage useCase={useCase}>
  <EarlyAccess slot="heroCta" client:load className="mx-0" />
</UseCasePage>
```

Use `client:load` above the fold and `client:visible` below it.
