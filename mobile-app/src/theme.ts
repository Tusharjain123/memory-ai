import { useColorScheme } from "react-native";
import { useThemeStore, type ThemePreference } from "./store/useThemeStore";

export type AppColors = {
  background: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  ink: string;
  muted: string;
  faint: string;
  accent: string;
  accentPressed: string;
  accentSoft: string;
  /** Label/icon colour on an accent fill. */
  onAccent: string;
  sage: string;
  sageSoft: string;
  line: string;
  danger: string;
  dangerSoft: string;
  overlay: string;
  warm: string;
  warmSoft: string;
};

/*
 * Reweave (phone and desktop, matching tryreweave.app): warm paper, dark ink,
 * rust thread, olive as the second thread. Danger stays a separate red so a
 * live recording never reads as the brand accent.
 */
export const reweaveLight: AppColors = {
  background: "#F6F2E8",
  surface: "#FBF8F1",
  surfaceElevated: "#FBF8F1",
  surfaceMuted: "#EEE8DA",
  ink: "#272822",
  muted: "#5C584E",
  faint: "#6D685D",
  accent: "#9C3D2B",
  accentPressed: "#82321F",
  accentSoft: "#EFDFD3",
  onAccent: "#F6F2E8",
  sage: "#5F6B2E",
  sageSoft: "#E4E6D0",
  line: "#E3DBC9",
  danger: "#C0281C",
  dangerSoft: "#F6DCD6",
  overlay: "rgba(39,40,34,0.32)",
  warm: "#5C584E",
  warmSoft: "#EEE8DA",
};

export const reweaveDark: AppColors = {
  background: "#1C1A17",
  surface: "#25221E",
  surfaceElevated: "#2D2A25",
  surfaceMuted: "#2D2A25",
  ink: "#EFE9DC",
  muted: "#BAB2A3",
  faint: "#9D9586",
  accent: "#E5987C",
  accentPressed: "#C2573F",
  accentSoft: "rgba(194,87,63,0.18)",
  onAccent: "#1C1A17",
  sage: "#A3AD6A",
  sageSoft: "rgba(163,173,106,0.16)",
  line: "#34302A",
  danger: "#F0705F",
  dangerSoft: "#3A201B",
  overlay: "rgba(0,0,0,0.5)",
  warm: "#BAB2A3",
  warmSoft: "#2D2A25",
};

/** The Reweave palette, light or dark. */
export function paletteFor(isDark: boolean): AppColors {
  return isDark ? reweaveDark : reweaveLight;
}

/** Meeting tints: soft background, readable ink and a strong edge colour. */
export type Pastel = { soft: string; ink: string; edge: string };

/* Avatars stay inside the Reweave palette: rust, olive and ink (as on tryreweave.app). */
const REWEAVE_TINTS: Pastel[] = [
  { soft: "#EFDFD3", ink: "#8A3424", edge: "#9C3D2B" },
  { soft: "#E4E6D0", ink: "#4E5826", edge: "#5F6B2E" },
  { soft: "#E8E1D2", ink: "#3B3C34", edge: "#272822" },
];
const REWEAVE_TINTS_DARK: Pastel[] = [
  { soft: "rgba(194,87,63,0.20)", ink: "#E5987C", edge: "#E5987C" },
  { soft: "rgba(163,173,106,0.18)", ink: "#C3CB8C", edge: "#A3AD6A" },
  { soft: "#34302A", ink: "#EFE9DC", edge: "#BAB2A3" },
];

function hashSeed(seed: string): number {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) | 0;
  return Math.abs(hash);
}

/** Stable avatar tint for a person, so they keep the same colour everywhere. */
export function pastelFor(seed: string, isDark?: boolean): Pastel {
  const tints = isDark ? REWEAVE_TINTS_DARK : REWEAVE_TINTS;
  return tints[hashSeed(seed) % tints.length]!;
}

/** Calendar events are neutral (Google's colours are ignored). */
export function meetingTint(isDark: boolean): Pastel {
  const colors = paletteFor(isDark);
  return { soft: colors.surfaceMuted, ink: colors.ink, edge: colors.line };
}

/** Large headlines: IBM Plex Mono, like everything else (see utils/typography). */
export const fonts = { display: "IBMPlexMono_600SemiBold", displayItalic: "IBMPlexMono_600SemiBold_Italic" } as const;

// Backward-compatible light palette for non-hook utility modules.
export const colors = reweaveLight;

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
} as const;

/** 8 for controls, 12 for sheets and dialogs, full circle for record and avatars. */
export const radii = {
  sm: 8,
  md: 8,
  lg: 12,
  xl: 12,
  pill: 999,
} as const;

export const typeScale = {
  caption: 12,
  body: 15,
  bodyLarge: 17,
  title3: 20,
  title2: 26,
  title1: 34,
  display: 44,
} as const;

export const shadows = {
  /** No shadows on page content: borders separate things. */
  card: {},
  /** Sheets and dialogs only. */
  floating: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 22,
    elevation: 8,
  },
} as const;

export function resolveIsDark(preference: ThemePreference, systemScheme: string | null | undefined): boolean {
  if (preference === "dark") return true;
  if (preference === "light") return false;
  return systemScheme === "dark";
}

export function useAppTheme(): {
  colors: AppColors;
  isDark: boolean;
  preference: ThemePreference;
} {
  const systemScheme = useColorScheme();
  const preference = useThemeStore((state) => state.preference);
  const isDark = resolveIsDark(preference, systemScheme);
  return { colors: paletteFor(isDark), isDark, preference };
}
