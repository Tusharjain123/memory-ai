import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ogImage, siteDescription, siteName, siteTitle, siteUrl } from "@/lib/seo";
import { CursorGlow } from "@/components/cursor-glow";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: siteTitle, template: `%s | ${siteName}` },
  description: siteDescription,
  applicationName: siteName,
  category: "productivity",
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
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: [ogImage.url],
  },
  icons: {
    icon: [
      { url: "/favicon.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-48.png", sizes: "48x48", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: "/favicon.png",
    apple: "/apple-touch-icon.png",
  },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#1c1a17",
};

/* Runs before first paint so the page never flashes the wrong theme:
   the site is dark by default and only a saved "light" choice changes it. */
const themeScript = `(function(){try{var t=localStorage.getItem("theme");if(t==="light")document.documentElement.dataset.theme="light"}catch(e){}})()`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {/* Self-hosted, same-origin. crossOrigin is required even here — without
            it the preload is discarded and the font is fetched twice. */}
        <link
          rel="preload"
          as="font"
          type="font/woff2"
          href="/fonts/ibm-plex-mono-latin-400-normal.woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          as="font"
          type="font/woff2"
          href="/fonts/ibm-plex-mono-latin-600-normal.woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <CursorGlow />
        {children}
      </body>
    </html>
  );
}
