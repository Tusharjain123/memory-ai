// Renders the app icon from the website's logo (web/public/icon-512.png, so app and
// site match) and the menu-bar icons from the one-colour SVG in src-tauri/icons.
// Run from the repo root: node desktop-app/scripts/render-icons.mjs
// (uses sharp from web/node_modules; no extra dependency for the desktop app).
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const sharp = createRequire(path.join(root, "web", "package.json"))("sharp");
const icons = path.join(root, "desktop-app", "src-tauri", "icons");
const logo = path.join(root, "web", "public", "icon-512.png");
const tray = readFileSync(path.join(icons, "reweave-tray.svg"));

// macOS icon grid: the artwork is a rounded square inset to ~80% of the canvas.
for (const [file, size] of [["icon.png", 512], ["128x128.png", 128], ["32x32.png", 32]]) {
  const inner = Math.round(size * 0.805);
  const radius = Math.round(inner * 0.225);
  const mask = Buffer.from(`<svg width="${inner}" height="${inner}"><rect width="${inner}" height="${inner}" rx="${radius}" ry="${radius}"/></svg>`);
  const tile = await sharp(logo).resize(inner, inner).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
  const offset = Math.round((size - inner) / 2);
  await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: tile, left: offset, top: offset }])
    .png()
    .toFile(path.join(icons, file));
}
await sharp(tray, { density: 72 * 4 }).resize(44, 44).png().toFile(path.join(icons, "tray-template.png"));
// Recording: the R plus a red dot, not a template (keeps its colour).
const dot = Buffer.from(
  readFileSync(path.join(icons, "reweave-tray.svg"), "utf8")
    .replace('stroke="#000"', 'stroke="#808080"').replace('fill="#000"', 'fill="#808080"')
    .replace("</svg>", '<circle cx="36" cy="9" r="6.5" fill="#E5484D"/></svg>'),
);
await sharp(dot, { density: 72 * 4 }).resize(44, 44).png().toFile(path.join(icons, "tray-recording.png"));
console.log("icons rendered");
