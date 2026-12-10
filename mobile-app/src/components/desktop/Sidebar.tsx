import { planBadge, useUpgrade } from "../../services/plan";
import { useWalletStore } from "../../store/useWalletStore";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { countPendingReviews } from "../../db/commitments";
import { desktopInvoke } from "../../platform/desktop";
import { useAuthStore } from "../../store/useAuthStore";
import { useThemeStore } from "../../store/useThemeStore";
import { useAppTheme } from "../../theme";
import { Wordmark } from "../brand/ReweaveMark";
import { Text } from "../Text";
import { DesktopIcon, type DesktopIconName } from "./icons";
import { formatKeys, shortcut, type ShortcutId } from "./shortcuts";
import { SyncToggle } from "./SyncToggle";
import { TokenCard } from "./TokenCard";
import { UpgradeCard } from "./UpgradeCard";
import { HelpMenu } from "./HelpMenu";
import { SIDEBAR_WIDTH, useDesktopUi } from "./desktopUi";

type Item = { href: string; label: string; icon: DesktopIconName; match: (path: string) => boolean; shortcut?: ShortcutId };

const ITEMS: Item[] = [
  { href: "/", label: "Today", icon: "today", match: (p) => p === "/" || p.startsWith("/calendar") || p.startsWith("/meeting"), shortcut: "today" },
  { href: "/people", label: "People", icon: "people", match: (p) => p.startsWith("/people") || p.startsWith("/person"), shortcut: "people" },
  { href: "/memories", label: "Memories", icon: "memories", match: (p) => p.startsWith("/memories") || p.startsWith("/conversation"), shortcut: "memories" },
  { href: "/folders", label: "Folders", icon: "folder", match: (p) => p.startsWith("/folder") },
  { href: "/ask", label: "Ask", icon: "ask", match: (p) => p.startsWith("/ask") || p.startsWith("/search"), shortcut: "askSection" },
  { href: "/review", label: "Review", icon: "review", match: (p) => p.startsWith("/review"), shortcut: "review" },
];
const SETTINGS: Item = {
  href: "/account",
  label: "Settings",
  icon: "settings",
  shortcut: "settings",
  match: (p) => ["/account", "/settings", "/plan", "/cloud", "/profile", "/about", "/terms"].some((x) => p.startsWith(x)),
};

type RecorderStatus = { agent: { recording: { durationMs: number } | null } | null };

function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Desktop navigation (Reweave): wordmark, Record, the five sections, then
 * Settings, the theme switch and the signed-in account at the bottom.
 */
export function Sidebar() {
  const badge = planBadge(useWalletStore((state) => state.wallet?.plan));
  const router = useRouter();
  const pathname = usePathname();
  const { colors, isDark } = useAppTheme();
  const email = useAuthStore((state) => (state.status === "signedIn" ? state.email : null));
  const setPreference = useThemeStore((state) => state.setPreference);
  const openPalette = useDesktopUi((state) => state.setPalette);
  const [reviewCount, setReviewCount] = useState(0);
  const [recordingMs, setRecordingMs] = useState<number | null>(null);

  useEffect(() => {
    void countPendingReviews().then(setReviewCount).catch(() => undefined);
  }, [pathname]);

  // Live recording state from the recorder, so the Record button becomes a timer.
  useEffect(() => {
    let alive = true;
    const tick = () => {
      void desktopInvoke<RecorderStatus>("get_status")
        .then((status) => { if (alive) setRecordingMs(status.agent?.recording?.durationMs ?? null); })
        .catch(() => undefined);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const renderItem = (item: Item) => {
    const active = item.match(pathname);
    const badge = item.href === "/review" && reviewCount > 0 ? String(reviewCount) : null;
    return (
      <Pressable
        key={item.href}
        accessibilityRole="link"
        accessibilityLabel={item.label}
        accessibilityState={{ selected: active }}
        onPress={() => router.navigate(item.href as never)}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          styles.item,
          active ? { backgroundColor: colors.surfaceMuted } : (hovered || pressed) && { backgroundColor: colors.surfaceMuted },
        ]}
      >
        {/* The rust "thread" marks where you are. */}
        <View style={[styles.thread, { backgroundColor: active ? colors.accent : "transparent" }]} />
        <DesktopIcon name={item.icon} size={18} color={active ? colors.accent : colors.muted} />
        <Text style={[styles.itemLabel, { color: active ? colors.ink : colors.muted, fontWeight: active ? "600" : "500" }]}>{item.label}</Text>
        {badge ? (
          <View style={[styles.badge, { backgroundColor: colors.accentSoft }]}>
            <Text style={[styles.badgeText, { color: colors.accent }]}>{badge}</Text>
          </View>
        ) : item.shortcut ? (
          <Text style={[styles.shortcut, { color: colors.faint }]}>{formatKeys(shortcut(item.shortcut).keys)}</Text>
        ) : null}
      </Pressable>
    );
  };

  const recording = recordingMs !== null;
  return (
    <View style={[styles.sidebar, { backgroundColor: colors.surface, borderRightColor: colors.line }]}>
      {/* Everything scrolls in short windows; in tall ones the footer sits at the bottom. */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <Wordmark size={19} style={styles.brand} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={recording ? "Recording. Open recorder" : "Record"}
        onPress={() => router.navigate("/record")}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          styles.record,
          recording
            ? { backgroundColor: colors.dangerSoft, borderColor: colors.danger }
            : { backgroundColor: pressed || hovered ? colors.muted : colors.ink, borderColor: "transparent" },
        ]}
      >
        {recording
          ? <View style={[styles.liveDot, { backgroundColor: colors.danger }]} />
          : <DesktopIcon name="record" size={17} color={colors.background} />}
        <Text style={[styles.recordText, { color: recording ? colors.danger : colors.background }]}>
          {recording ? clock(recordingMs ?? 0) : "Record"}
        </Text>
        {!recording ? <Text style={[styles.recordHint, { color: colors.background }]}>{formatKeys(shortcut("record").keys)}</Text> : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Send bot to a meeting, ${formatKeys(shortcut("sendBot").keys)}`}
        onPress={() => useDesktopUi.getState().setBot(true)}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.botButton, { borderColor: colors.line, backgroundColor: hovered ? colors.surfaceMuted : "transparent" }]}
      >
        <DesktopIcon name="people" size={15} color={colors.accent} />
        <Text numberOfLines={1} style={[styles.searchText, { color: colors.ink }]}>Send bot</Text>
        <Text style={[styles.shortcut, { color: colors.faint }]}>{formatKeys(shortcut("sendBot").keys)}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Search and commands, ${formatKeys(shortcut("palette").keys)}`}
        onPress={() => openPalette(true)}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.search, { borderColor: colors.line, backgroundColor: hovered ? colors.surfaceMuted : colors.background }]}
      >
        <DesktopIcon name="search" size={15} color={colors.faint} />
        <Text style={[styles.searchText, { color: colors.faint }]}>Search</Text>
        <Text style={[styles.shortcut, { color: colors.faint }]}>{formatKeys(shortcut("palette").keys)}</Text>
      </Pressable>
      <Text style={[styles.groupLabel, { color: colors.faint }]}>Library</Text>
      <View style={styles.items}>
        {ITEMS.map(renderItem)}
      </View>
      <View style={styles.footer}>
        <UpgradeCard />
        <TokenCard />
        <SyncToggle />
        <HelpMenu />
        {renderItem(SETTINGS)}
        <View style={[styles.account, { borderTopColor: colors.line }]}>
          <View style={[styles.avatar, { backgroundColor: email ? colors.accentSoft : colors.surfaceMuted }]}>
            {email
              ? <Text style={[styles.avatarText, { color: colors.accent }]}>{email.slice(0, 1).toUpperCase()}</Text>
              : <DesktopIcon name="people" size={14} color={colors.faint} />}
          </View>
          <Text numberOfLines={1} style={[styles.email, { color: email ? colors.muted : colors.faint }]}>
            {email ?? "On this device"}
          </Text>
          {badge ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={badge.accessibilityLabel}
              onPress={() => (badge.kind === "free" ? useUpgrade.getState().open("plan") : router.navigate("/plan" as never))}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.planBadge,
                badge.kind === "free" ? { borderColor: colors.line, borderWidth: 1 } : { backgroundColor: colors.accent },
                hovered && { opacity: 0.85 },
              ]}
            >
              <Text numberOfLines={1} style={[styles.planBadgeText, { color: badge.kind === "free" ? colors.muted : colors.onAccent }]}>{badge.label.toUpperCase()}</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isDark ? "Use light theme" : "Use dark theme"}
            onPress={() => void setPreference(isDark ? "light" : "dark")}
            style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.themeToggle, { borderColor: colors.line }, hovered && { backgroundColor: colors.surfaceMuted }]}
          >
            <ThemeGlyph dark={isDark} color={colors.muted} />
          </Pressable>
        </View>
      </View>
      </ScrollView>
    </View>
  );
}

/** Half-filled circle: shows the theme you'd switch to. */
function ThemeGlyph({ dark, color }: { dark: boolean; color: string }) {
  return (
    <View style={[styles.glyph, { borderColor: color }]}>
      <View style={[styles.glyphHalf, { backgroundColor: color, left: dark ? 0 : undefined, right: dark ? undefined : 0 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  sidebar: { width: SIDEBAR_WIDTH, borderRightWidth: 1, zIndex: 20 },
  brand: { paddingHorizontal: 8, height: 32, marginBottom: 18 },
  record: { height: 38, borderRadius: 999, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, marginBottom: 10 },
  botButton: { height: 34, borderRadius: 8, borderWidth: 1, borderStyle: "dashed", flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, marginBottom: 8 },
  search: { height: 34, borderRadius: 8, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, marginBottom: 20 },
  searchText: { flex: 1, fontSize: 12 },
  recordText: { flex: 1, fontSize: 13, fontWeight: "600" },
  recordHint: { fontSize: 11, opacity: 0.6 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  groupLabel: { fontSize: 11, paddingHorizontal: 10, marginBottom: 6 },
  items: { gap: 2 },
  item: { height: 36, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, overflow: "hidden" },
  thread: { position: "absolute", left: 0, top: 9, bottom: 9, width: 2, borderRadius: 1 },
  itemLabel: { flex: 1, fontSize: 13 },
  shortcut: { fontSize: 11 },
  badge: { minWidth: 20, height: 18, borderRadius: 9, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  badgeText: { fontSize: 11, fontWeight: "600" },
  scroll: { flex: 1, minHeight: 0 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 12, paddingTop: 22, paddingBottom: 12 },
  footer: { marginTop: "auto", gap: 8, paddingTop: 12 },
  account: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, paddingTop: 12, paddingHorizontal: 6 },
  avatar: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 12, fontWeight: "600" },
  email: { flex: 1, fontSize: 11 },
  planBadge: { borderRadius: 999, paddingHorizontal: 7, height: 20, alignItems: "center", justifyContent: "center" },
  planBadgeText: { fontSize: 9, fontWeight: "700", letterSpacing: 0.6 },
  themeToggle: { width: 28, height: 28, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  glyph: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.4, overflow: "hidden" },
  glyphHalf: { position: "absolute", top: 0, bottom: 0, width: "50%" },
});
