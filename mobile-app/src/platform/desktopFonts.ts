/**
 * Desktop app only: registers the Reweave type (IBM Plex Mono, Sora for the
 * wordmark) and a few window-level styles. The font files ship from
 * mobile-app/public/fonts/reweave, which the Expo web export copies to the
 * root of the desktop bundle. One @font-face family per file mirrors how the
 * phone loads fonts, so utils/typography can pick a file by name.
 */
const FACES: Array<[family: string, file: string, style?: "italic"]> = [
  ["IBMPlexMono_400Regular", "ibm-plex-mono-latin-400-normal.woff2"],
  ["IBMPlexMono_500Medium", "ibm-plex-mono-latin-500-normal.woff2"],
  ["IBMPlexMono_600SemiBold", "ibm-plex-mono-latin-600-normal.woff2"],
  ["IBMPlexMono_400Regular_Italic", "ibm-plex-mono-latin-400-italic.woff2", "italic"],
  ["IBMPlexMono_600SemiBold_Italic", "ibm-plex-mono-latin-600-italic.woff2", "italic"],
];

const CSS = [
  ...FACES.map(([family, file, style]) =>
    `@font-face{font-family:"${family}";src:url("/fonts/reweave/${file}") format("woff2");font-style:${style ?? "normal"};font-display:block;}`),
  // Sora is variable; the wordmark asks for weight 600 directly.
  `@font-face{font-family:"Sora";src:url("/fonts/reweave/sora-latin-wght-normal.woff2") format("woff2-variations");font-weight:100 900;font-display:block;}`,
  "html,body{-webkit-font-smoothing:antialiased;}",
  // Quiet scrollbars that sit on the paper instead of a grey OS track.
  "*{scrollbar-width:thin;scrollbar-color:rgba(127,118,100,.35) transparent;}",
  "::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-thumb{background:rgba(127,118,100,.32);border-radius:8px;border:3px solid transparent;background-clip:content-box}::-webkit-scrollbar-track{background:transparent}",
  "::selection{background:rgba(156,61,43,.2)}",
].join("\n");

let installed = false;

/** Adds the faces once and resolves when they are ready (or after 1.5 s). */
export async function installDesktopFonts(): Promise<void> {
  if (installed || typeof document === "undefined") return;
  installed = true;
  const tag = document.createElement("style");
  tag.setAttribute("data-reweave", "fonts");
  tag.textContent = CSS;
  document.head.appendChild(tag);
  const loads = [...FACES.map(([family]) => `16px "${family}"`), `600 16px "Sora"`]
    .map((spec) => document.fonts.load(spec).catch(() => undefined));
  await Promise.race([Promise.all(loads), new Promise((resolve) => setTimeout(resolve, 1500))]);
}
