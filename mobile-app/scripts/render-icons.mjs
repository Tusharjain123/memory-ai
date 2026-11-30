// Renders the phone app icon, Android adaptive foreground and splash from the
// website's logo (web/public/icon-512.png), so the app and the site match.
// Run from the repo root: node mobile-app/scripts/render-icons.mjs
// (uses sharp from web/node_modules, like desktop-app/scripts/render-icons.mjs).
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const sharp = createRequire(path.join(root, "web", "package.json"))("sharp");
const logo = path.join(root, "web", "public", "icon-512.png");
const assets = path.join(root, "mobile-app", "assets");
const clear = { r: 0, g: 0, b: 0, alpha: 0 };

async function rounded(size, radiusRatio = 0.225) {
  const r = Math.round(size * radiusRatio);
  const mask = Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${r}" ry="${r}"/></svg>`);
  return sharp(logo).resize(size, size).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
}

// iOS/Expo icon: full-bleed, opaque (the OS rounds the corners).
await sharp(logo).resize(1024, 1024, { kernel: "lanczos3" }).flatten({ background: "#272721" }).png().toFile(path.join(assets, "icon.png"));

// Android adaptive foreground: the logo inside the 66% safe zone; the background
// colour in app.json is the logo's own tile colour, so the edges disappear.
const inner = Math.round(1024 * 0.66);
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: clear } })
  .composite([{ input: await sharp(logo).resize(inner, inner).png().toBuffer(), left: Math.round((1024 - inner) / 2), top: Math.round((1024 - inner) / 2) }])
  .png()
  .toFile(path.join(assets, "adaptive-foreground.png"));

// Splash: the rounded logo, centred on a transparent canvas (paper background in app.json).
const mark = 300;
await sharp({ create: { width: 1284, height: 1284, channels: 4, background: clear } })
  .composite([{ input: await rounded(mark), left: Math.round((1284 - mark) / 2), top: Math.round((1284 - mark) / 2) }])
  .png()
  .toFile(path.join(assets, "splash.png"));

// Android 12+ splash: Android crops the splash icon to a circle, so the rounded
// tile sits inside it (about 64% of the canvas) and keeps its corners.
const tile = Math.round(1024 * 0.64);
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: clear } })
  .composite([{ input: await rounded(tile), left: Math.round((1024 - tile) / 2), top: Math.round((1024 - tile) / 2) }])
  .png()
  .toFile(path.join(assets, "splash-icon.png"));

console.log("phone icons rendered");
