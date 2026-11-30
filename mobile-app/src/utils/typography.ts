/**
 * Reweave type, as on tryreweave.app: everything is IBM Plex Mono, with
 * tabular figures so timers and timestamps don't jitter. Each weight is its
 * own font file (Android can't pick weights from one family), so a style's
 * fontWeight is turned into the matching file here. Loaded in 400, 500 and
 * 600, so heavier requests settle on 600; headings take 500 by default.
 *
 * Phone: the files come from @expo-google-fonts/ibm-plex-mono (app/_layout).
 * Desktop/web: platform/desktopFonts registers the same names from woff2.
 */

export const MONO_FAMILY = "IBMPlexMono";

/** Text at or above this size reads as a heading. */
export const HEADING_MIN_SIZE = 20;
const DEFAULT_SIZE = 15;

const MONO_WEIGHTS = [400, 500, 600] as const;
const WEIGHT_NAMES: Record<number, string> = {
  400: "400Regular",
  500: "500Medium",
  600: "600SemiBold",
};

/** Every font file the app loads (keys match @expo-google-fonts export names). */
export const LOADED_FONTS = [
  `${MONO_FAMILY}_400Regular`,
  `${MONO_FAMILY}_500Medium`,
  `${MONO_FAMILY}_600SemiBold`,
  `${MONO_FAMILY}_400Regular_Italic`,
  `${MONO_FAMILY}_600SemiBold_Italic`,
] as const;

type Weight = string | number | undefined;
export type FontInput = {
  fontFamily?: string | undefined;
  fontWeight?: Weight;
  fontStyle?: string | undefined;
  fontSize?: number | undefined;
  fontVariant?: readonly string[] | undefined;
};
export type FontOutput = {
  fontFamily: string;
  fontWeight: "normal";
  fontStyle: "normal";
  fontVariant?: string[];
};

function numericWeight(weight: Weight, fallback: number): number {
  if (weight === undefined || weight === null) return fallback;
  if (weight === "bold") return 700;
  if (weight === "normal") return 400;
  const value = Number(weight);
  return Number.isFinite(value) ? value : fallback;
}

function nearest(weights: readonly number[], wanted: number): number {
  return weights.reduce((best, w) => (Math.abs(w - wanted) < Math.abs(best - wanted) ? w : best));
}

/**
 * The font file for a text style, or null to leave it alone (an explicit
 * family we don't own, e.g. an icon font or the Sora wordmark).
 */
export function resolveFont(style: FontInput): FontOutput | null {
  const family = style.fontFamily;
  if (family && !family.startsWith(MONO_FAMILY)) return null;
  if (family && /_\d{3}[A-Za-z]+(_Italic)?$/.test(family)) {
    // Already a specific file (theme tokens such as fonts.display).
    return { fontFamily: family, fontWeight: "normal", fontStyle: "normal" };
  }
  const heading = (style.fontSize ?? DEFAULT_SIZE) >= HEADING_MIN_SIZE;
  const weight = nearest(MONO_WEIGHTS, numericWeight(style.fontWeight, heading ? 500 : 400));
  const file = style.fontStyle === "italic"
    ? `${MONO_FAMILY}_${weight >= 500 ? "600SemiBold" : "400Regular"}_Italic`
    : `${MONO_FAMILY}_${WEIGHT_NAMES[weight]}`;
  const variant = new Set(style.fontVariant ?? []);
  variant.add("tabular-nums");
  return { fontFamily: file, fontWeight: "normal", fontStyle: "normal", fontVariant: [...variant] };
}
