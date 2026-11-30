import { allowPro } from "../../services/plan";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { disableCloudStorage, enableCloudStorage } from "../../services/cloudAuth";
import { useAuthStore } from "../../store/useAuthStore";
import { useAppTheme } from "../../theme";
import { Text } from "../Text";
import { DesktopIcon } from "./icons";
import { Popover, PopoverButton } from "./Popover";

type Ask = null | "on" | "off";

function ago(iso: string | null, now: number): string {
  if (!iso) return "Not synced yet";
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "Synced just now";
  if (minutes < 60) return `Synced ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `Synced ${hours} h ago` : `Synced ${new Date(iso).toLocaleDateString()}`;
}

/**
 * Desktop sidebar: cloud sync on/off, with the same consent copy as the Cloud
 * screen (asked here because desktop has no native alert). Turning it off asks
 * whether to keep or delete the copy already in the account.
 */
export function SyncToggle() {
  const { colors } = useAppTheme();
  const { status, cloudSyncEnabled, syncing, lastSyncedAt, syncError } = useAuthStore();
  const [ask, setAsk] = useState<Ask>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  // Keep "Synced n min ago" honest.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Sync only means something once you're signed in; the token card offers sign-in.
  if (status !== "signedIn") return null;

  async function run(task: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await task();
      setAsk(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const detail = syncError ? "Last sync failed"
    : syncing ? "Syncing…"
    : cloudSyncEnabled ? ago(lastSyncedAt, now)
    : "Only on this device";

  return (
    <View style={[styles.wrap, ask ? styles.raised : null]}>
      {ask === "on" ? (
        <Popover
          title="Store your data in the cloud?"
          body="Your memories (transcripts, summaries, people and commitments), folders and profile details are saved to your account and synced to every device you sign in on. Audio stays on the device that recorded it."
          onClose={() => setAsk(null)}
        >
          <PopoverButton label={busy ? "Turning on…" : "Turn on sync"} tone="primary" disabled={busy} onPress={() => void run(enableCloudStorage)} />
          <PopoverButton label="Not now" disabled={busy} onPress={() => setAsk(null)} />
          {error ? <Text style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
        </Popover>
      ) : ask === "off" ? (
        <Popover
          title="Stop syncing to the cloud?"
          body="Nothing on this device is deleted. Choose what happens to the copy already in your account."
          onClose={() => setAsk(null)}
        >
          <PopoverButton label="Keep cloud copy" disabled={busy} onPress={() => void run(() => disableCloudStorage({ deleteCloudCopy: false }))} />
          <PopoverButton label="Delete cloud copy" tone="danger" disabled={busy} onPress={() => void run(() => disableCloudStorage({ deleteCloudCopy: true }))} />
          <PopoverButton label="Cancel" disabled={busy} onPress={() => setAsk(null)} />
          {error ? <Text style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
        </Popover>
      ) : null}
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="Cloud sync"
        accessibilityHint={detail}
        accessibilityState={{ checked: cloudSyncEnabled, disabled: busy }}
        disabled={busy}
        onPress={() => {
          setError(null);
          if (!cloudSyncEnabled && !allowPro("sync")) return;
          setAsk(cloudSyncEnabled ? "off" : "on");
        }}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.row, hovered && { backgroundColor: colors.surfaceMuted }]}
      >
        <DesktopIcon name="cloud" size={18} color={cloudSyncEnabled ? colors.sage : colors.muted} />
        <View style={styles.copy}>
          <Text style={[styles.title, { color: colors.ink }]}>Cloud sync</Text>
          <Text numberOfLines={1} style={[styles.detail, { color: syncError ? colors.danger : colors.faint }]}>{detail}</Text>
        </View>
        <View style={[styles.track, { backgroundColor: cloudSyncEnabled ? colors.sage : colors.line }]}>
          <View style={[styles.knob, { backgroundColor: colors.surface, transform: [{ translateX: cloudSyncEnabled ? 14 : 0 }] }]} />
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "relative", zIndex: 1 },
  /** Above the token card while the popover is open. */
  raised: { zIndex: 50 },
  row: { minHeight: 44, borderRadius: 8, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10 },
  copy: { flex: 1 },
  title: { fontSize: 13 },
  detail: { fontSize: 10, marginTop: 1 },
  track: { width: 30, height: 16, borderRadius: 8, padding: 2 },
  knob: { width: 12, height: 12, borderRadius: 6 },
  error: { fontSize: 11 },
});
