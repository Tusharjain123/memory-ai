import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { appAlert } from "../src/components/ConfirmDialog";
import { LimitReachedError, ProRequiredError } from "../src/services/apiFetch";
import { Text, TextInput } from "../src/components/Text";
import { listConversations, type ConversationListItem } from "../src/db/conversations";
import { isDesktop } from "../src/platform/desktop";
import {
  createAgentConnection,
  listAgentConnections,
  revokeAgentConnection,
  updateAgentConnection,
  type AgentConnection,
  type AgentConnectionsSummary,
} from "../src/services/agents";
import { allowPro, useHasFeature, useUpgrade } from "../src/services/plan";
import { useAuthStore } from "../src/store/useAuthStore";
import { radii, shadows, spacing, typeScale, useAppTheme } from "../src/theme";
import { agentSetupSnippets, lastUsedLabel, sharingSummary } from "../src/utils/agentSetup";
import { canCopy, copyText } from "../src/utils/clipboard";
import { relativeDate } from "../src/utils/format";
import { APP_NAME } from "../src/config/brand";
import { Toggle } from "../src/components/Toggle";

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Please try again.";
}

type Draft = { name: string; shareAll: boolean; includeTranscripts: boolean; meetingIds: Set<string> };
/** null = list; "new" = creating; otherwise editing that connection's meetings. */
type Mode = null | "new" | { editing: AgentConnection };
type Issued = { name: string; token: string; mcpUrl: string };

const NEW_DRAFT: Draft = { name: "Claude", shareAll: false, includeTranscripts: false, meetingIds: new Set() };

export default function AgentsScreen() {
  const { colors, isDark } = useAppTheme();
  const router = useRouter();
  const { status, cloudSyncEnabled, lastSyncedAt } = useAuthStore();
  const canUseAgents = useHasFeature("agents");
  const [summary, setSummary] = useState<AgentConnectionsSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [meetings, setMeetings] = useState<ConversationListItem[]>([]);
  const [mode, setMode] = useState<Mode>(null);
  const [draft, setDraft] = useState<Draft>(NEW_DRAFT);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (status !== "signedIn") return;
    setLoadError(null);
    try {
      setSummary(await listAgentConnections());
    } catch (cause) {
      setLoadError(errorMessage(cause));
    }
  }, [status]);

  useFocusEffect(useCallback(() => {
    void load();
    void listConversations().then(setMeetings).catch(() => setMeetings([]));
  }, [load]));

  async function run(task: () => Promise<unknown>, failureTitle: string): Promise<boolean> {
    setBusy(true);
    setNotice(null);
    try {
      await task();
      return true;
    } catch (cause) {
      // Pro lapsed since the plan was last read: show the upgrade sheet, not an error.
      if (cause instanceof ProRequiredError) { useUpgrade.getState().open("agents"); return false; }
      if (cause instanceof LimitReachedError) { useUpgrade.getState().open("agents", cause.limit); return false; }
      if (isDesktop()) setNotice(`${failureTitle}: ${errorMessage(cause)}`);
      else appAlert(failureTitle, errorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function startNew(): void {
    if (!allowPro("agents")) return;
    setDraft({ ...NEW_DRAFT, meetingIds: new Set() });
    setMode("new");
  }

  function startEditing(connection: AgentConnection): void {
    setDraft({
      name: connection.name,
      shareAll: connection.shareAll,
      includeTranscripts: connection.includeTranscripts,
      meetingIds: new Set(connection.meetingIds),
    });
    setMode({ editing: connection });
  }

  async function save(): Promise<void> {
    const input = {
      name: draft.name.trim(),
      shareAll: draft.shareAll,
      includeTranscripts: draft.includeTranscripts,
      meetingIds: draft.shareAll ? [] : [...draft.meetingIds],
    };
    const ok = await run(async () => {
      if (mode === "new") {
        const created = await createAgentConnection(input);
        setIssued({ name: created.connection.name, token: created.token, mcpUrl: created.mcpUrl });
      } else if (mode) {
        await updateAgentConnection(mode.editing.id, input);
      }
      await load();
    }, mode === "new" ? "Agent wasn’t connected" : "Changes weren’t saved");
    if (ok) {
      setMode(null);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  }

  function toggleTranscripts(connection: AgentConnection, value: boolean): void {
    void run(async () => {
      await updateAgentConnection(connection.id, { includeTranscripts: value });
      await load();
    }, "Transcript access wasn’t changed");
  }

  function revoke(connection: AgentConnection): void {
    appAlert(`Disconnect ${connection.name}?`, "It stops working right away. You can connect it again later with a new token.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Disconnect",
        style: "destructive",
        onPress: () => void run(async () => {
          await revokeAgentConnection(connection.id);
          await load();
        }, "Couldn’t disconnect"),
      },
    ]);
  }

  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.line }, !isDark && shadows.card];
  const active = (summary?.connections ?? []).filter((connection) => !connection.revokedAt);
  // The server is the source of truth; the store covers the moment before it answers.
  const syncOn = summary?.cloudSyncEnabled ?? cloudSyncEnabled;

  if (issued) return <TokenCard issued={issued} onDone={() => setIssued(null)} />;
  if (mode) {
    return (
      <ConnectionForm
        draft={draft}
        setDraft={setDraft}
        meetings={meetings}
        creating={mode === "new"}
        busy={busy}
        notice={notice}
        onCancel={() => setMode(null)}
        onSave={() => void save()}
      />
    );
  }

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.hero}>
        <View style={[styles.heroIcon, { backgroundColor: colors.accentSoft }]}>
          <Ionicons name="git-network-outline" size={32} color={colors.accent} />
        </View>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>Connected agents</Text>
        <Text style={[styles.intro, { color: colors.muted }]}>
          Let AI agents like Claude or Cursor look up your meetings, what was decided and who promised what. Read-only, and only the meetings you share.
        </Text>
      </View>

      {status !== "signedIn" ? (
        <View style={card}>
          <Text style={[styles.title, { color: colors.ink }]}>Connect Google first</Text>
          <Text style={[styles.body, { color: colors.muted }]}>Agents read the cloud copy of your memories, so you need an account with Cloud Sync on.</Text>
          <Pressable accessibilityRole="button" onPress={() => router.push("/cloud" as never)} hitSlop={8} style={styles.linkRow}>
            <Text style={[styles.link, { color: colors.accent }]}>Open Cloud & account</Text>
          </Pressable>
        </View>
      ) : !syncOn ? (
        <View style={card}>
          <Text style={[styles.title, { color: colors.ink }]}>Turn on Cloud Sync to connect an agent</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Agents can only read meetings that are synced to your account. Turning Cloud Sync off later blocks every agent right away.
          </Text>
          <Pressable accessibilityRole="button" onPress={() => router.push("/cloud" as never)} hitSlop={8} style={styles.linkRow}>
            <Text style={[styles.link, { color: colors.accent }]}>Turn on Cloud Sync</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {!lastSyncedAt ? (
            <View style={[card, styles.row]}>
              <ActivityIndicator color={colors.accent} />
              <Text style={[styles.body, styles.copy, { color: colors.muted }]}>Syncing your meetings. Agents can read each one as soon as it finishes syncing.</Text>
            </View>
          ) : null}
          {canUseAgents === false ? (
            <Text style={[styles.note, { color: colors.faint }]}>Connected agents are part of Reweave Pro.</Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={startNew}
            style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent }, pressed && { opacity: 0.8 }]}
          >
            <Ionicons name="add" size={20} color={colors.onAccent} />
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>Connect an agent</Text>
          </Pressable>
        </>
      )}

      {notice ? <Text accessibilityLiveRegion="polite" style={[styles.notice, { color: colors.danger }]}>{notice}</Text> : null}

      {status === "signedIn" && !summary && !loadError ? <ActivityIndicator color={colors.accent} /> : null}
      {loadError ? (
        <View style={card}>
          <Text style={[styles.body, { color: colors.danger }]}>{loadError}</Text>
          <Pressable accessibilityRole="button" onPress={() => void load()} hitSlop={8} style={styles.linkRow}>
            <Text style={[styles.link, { color: colors.accent }]}>Try again</Text>
          </Pressable>
        </View>
      ) : null}

      {active.map((connection) => (
        <View key={connection.id} style={card}>
          <View style={styles.row}>
            <Ionicons name="sparkles-outline" size={22} color={colors.accent} />
            <View style={styles.copy}>
              <Text style={[styles.title, { color: colors.ink }]}>{connection.name}</Text>
              <Text style={[styles.body, { color: colors.muted }]}>
                {sharingSummary(connection.shareAll, connection.meetingIds.length)} · {lastUsedLabel(connection.lastUsedAt, relativeDate)} · Token …{connection.tokenHint}
              </Text>
            </View>
          </View>
          <View style={[styles.syncRow, { borderTopColor: colors.line }]}>
            <View style={styles.copy}>
              <Text style={[styles.label, { color: colors.ink }]}>Transcript access</Text>
              <Text style={[styles.body, { color: colors.muted }]}>Lets the agent quote what people said, not just summaries and commitments.</Text>
            </View>
            <Toggle
              accessibilityLabel={`Transcript access for ${connection.name}`}
              value={connection.includeTranscripts}
              disabled={busy}
              onValueChange={(value) => toggleTranscripts(connection, value)}
            />
          </View>
          <View style={[styles.syncRow, { borderTopColor: colors.line }]}>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => startEditing(connection)} hitSlop={8} style={styles.copy}>
              <Text style={[styles.link, { color: colors.accent }]}>Choose meetings</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => revoke(connection)} hitSlop={8}>
              <Text style={[styles.link, { color: colors.danger }]}>Disconnect</Text>
            </Pressable>
          </View>
        </View>
      ))}

      {summary && syncOn && active.length === 0 ? (
        <Text style={[styles.note, { color: colors.faint }]}>
          No agents connected yet. Each agent gets its own token, so you can disconnect one without affecting the others.
        </Text>
      ) : null}
      <Text style={[styles.note, { color: colors.faint }]}>
        Agents never see audio, meetings you haven’t shared, or anything you marked sensitive in {APP_NAME}.
      </Text>
    </ScrollView>
  );
}

function ConnectionForm({ draft, setDraft, meetings, creating, busy, notice, onCancel, onSave }: {
  draft: Draft;
  setDraft: (draft: Draft) => void;
  meetings: ConversationListItem[];
  creating: boolean;
  busy: boolean;
  notice: string | null;
  onCancel: () => void;
  onSave: () => void;
}) {
  const { colors, isDark } = useAppTheme();
  const [filter, setFilter] = useState("");
  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.line }, !isDark && shadows.card];
  const visible = useMemo(() => {
    const wanted = filter.trim().toLowerCase();
    if (!wanted) return meetings;
    return meetings.filter((m) => `${m.title} ${m.people.join(" ")}`.toLowerCase().includes(wanted));
  }, [filter, meetings]);
  const valid = draft.name.trim().length > 0 && (draft.shareAll || draft.meetingIds.size > 0);

  function toggleMeeting(id: string): void {
    const next = new Set(draft.meetingIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setDraft({ ...draft, meetingIds: next });
  }

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>{creating ? "Connect an agent" : `Edit ${draft.name}`}</Text>

      {creating ? (
        <View>
          <Text style={[styles.label, { color: colors.ink }]}>Name</Text>
          <TextInput
            accessibilityLabel="Agent name"
            value={draft.name}
            onChangeText={(name) => setDraft({ ...draft, name })}
            placeholder="Claude, Cursor, my laptop…"
            placeholderTextColor={colors.faint}
            maxLength={80}
            style={[styles.input, { color: colors.ink, backgroundColor: colors.surface, borderColor: colors.line }]}
          />
        </View>
      ) : null}

      <View style={card}>
        <View style={styles.row}>
          <View style={styles.copy}>
            <Text style={[styles.label, { color: colors.ink }]}>Share all synced meetings</Text>
            <Text style={[styles.body, { color: colors.muted }]}>Includes meetings you record later. Off: only the meetings you pick below.</Text>
          </View>
          <Toggle
            accessibilityLabel="Share all synced meetings"
            value={draft.shareAll}
            onValueChange={(shareAll) => setDraft({ ...draft, shareAll })}
          />
        </View>
        <View style={[styles.syncRow, { borderTopColor: colors.line }]}>
          <View style={styles.copy}>
            <Text style={[styles.label, { color: colors.ink }]}>Transcript access</Text>
            <Text style={[styles.body, { color: colors.muted }]}>Lets the agent read and quote what people said. Off: summaries, decisions and commitments only.</Text>
          </View>
          <Toggle
            accessibilityLabel="Transcript access"
            value={draft.includeTranscripts}
            onValueChange={(includeTranscripts) => setDraft({ ...draft, includeTranscripts })}
          />
        </View>
      </View>

      {draft.shareAll ? null : (
        <>
          <Text style={[styles.label, { color: colors.ink }]}>
            Meetings to share {draft.meetingIds.size > 0 ? `(${draft.meetingIds.size})` : ""}
          </Text>
          <TextInput
            accessibilityLabel="Filter meetings"
            value={filter}
            onChangeText={setFilter}
            placeholder="Filter by title or person"
            placeholderTextColor={colors.faint}
            style={[styles.input, { color: colors.ink, backgroundColor: colors.surface, borderColor: colors.line }]}
          />
          {meetings.length === 0 ? (
            <Text style={[styles.note, { color: colors.faint }]}>No memories on this device yet.</Text>
          ) : null}
          <View style={card}>
            {visible.slice(0, 200).map((meeting, index) => {
              const checked = draft.meetingIds.has(meeting.id);
              return (
                <Pressable
                  key={meeting.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  onPress={() => toggleMeeting(meeting.id)}
                  style={[styles.meetingRow, index > 0 && { borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth }]}
                >
                  <Ionicons name={checked ? "checkbox" : "square-outline"} size={22} color={checked ? colors.accent : colors.faint} />
                  <View style={styles.copy}>
                    <Text numberOfLines={1} style={[styles.label, { color: colors.ink }]}>{meeting.title}</Text>
                    <Text numberOfLines={1} style={[styles.body, { color: colors.muted }]}>
                      {relativeDate(meeting.createdAt)}{meeting.people.length ? ` · ${meeting.people.join(", ")}` : ""}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {notice ? <Text accessibilityLiveRegion="polite" style={[styles.notice, { color: colors.danger }]}>{notice}</Text> : null}

      <Pressable
        accessibilityRole="button"
        disabled={!valid || busy}
        onPress={onSave}
        style={[styles.primary, { backgroundColor: valid ? colors.accent : colors.surfaceMuted }]}
      >
        {busy ? <ActivityIndicator color={colors.onAccent} /> : null}
        <Text style={[styles.primaryText, { color: valid ? colors.onAccent : colors.faint }]}>{creating ? "Connect and show token" : "Save"}</Text>
      </Pressable>
      {!valid && !draft.shareAll ? (
        <Text style={[styles.note, { color: colors.faint }]}>Pick at least one meeting, or share all synced meetings.</Text>
      ) : null}
      <Pressable accessibilityRole="button" onPress={onCancel} style={[styles.secondary, { borderColor: colors.line }]}>
        <Text style={[styles.secondaryText, { color: colors.ink }]}>Cancel</Text>
      </Pressable>
    </ScrollView>
  );
}

function TokenCard({ issued, onDone }: { issued: Issued; onDone: () => void }) {
  const { colors, isDark } = useAppTheme();
  const [copied, setCopied] = useState<string | null>(null);
  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.line }, !isDark && shadows.card];
  const snippets = agentSetupSnippets(issued.mcpUrl, issued.token);

  async function copy(label: string, text: string): Promise<void> {
    if (canCopy()) {
      if (await copyText(text)) setCopied(label);
      return;
    }
    await Share.share({ message: text }).catch(() => undefined);
  }

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>{issued.name} is connected</Text>
      <View style={[card, { borderColor: colors.accent }]}>
        <Text style={[styles.title, { color: colors.ink }]}>Copy this token now</Text>
        <Text style={[styles.body, { color: colors.muted }]}>
          It won’t be shown again. Anyone with it can read the meetings you shared, so keep it private. If it leaks, disconnect this agent.
        </Text>
      </View>

      {[{ label: "Server URL", text: issued.mcpUrl }, { label: "Access token", text: issued.token }, ...snippets].map((item) => (
        <View key={item.label} style={card}>
          <Text style={[styles.label, { color: colors.ink }]}>{item.label}</Text>
          <Text selectable style={[styles.code, { color: colors.ink, backgroundColor: colors.surfaceMuted }]}>{item.text}</Text>
          <Pressable accessibilityRole="button" onPress={() => void copy(item.label, item.text)} hitSlop={8} style={styles.linkRow}>
            <Text style={[styles.link, { color: colors.accent }]}>
              {canCopy() ? (copied === item.label ? "Copied" : "Copy") : "Share"}
            </Text>
          </Pressable>
        </View>
      ))}

      <Pressable accessibilityRole="button" onPress={onDone} style={[styles.primary, { backgroundColor: colors.accent }]}>
        <Text style={[styles.primaryText, { color: colors.onAccent }]}>Done</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  hero: { alignItems: "center", paddingVertical: spacing.lg },
  heroIcon: { width: 68, height: 68, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  heading: { fontSize: typeScale.title2, fontWeight: "800", marginTop: spacing.md, textAlign: "center" },
  intro: { fontSize: typeScale.body, lineHeight: 21, textAlign: "center", marginTop: spacing.xs, maxWidth: 340 },
  card: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  copy: { flex: 1 },
  title: { fontSize: typeScale.bodyLarge, fontWeight: "800" },
  label: { fontSize: 14, fontWeight: "700", marginBottom: 2 },
  body: { fontSize: typeScale.caption, lineHeight: 18, marginTop: 2 },
  syncRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, marginTop: spacing.md, paddingTop: spacing.sm },
  linkRow: { marginTop: spacing.sm, alignSelf: "flex-start" },
  link: { fontSize: 14, fontWeight: "800" },
  meetingRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm },
  input: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: spacing.md, minHeight: 46, fontSize: 15 },
  code: { fontFamily: "monospace", fontSize: 12, lineHeight: 18, padding: spacing.sm, borderRadius: radii.sm, marginTop: spacing.xs },
  primary: { minHeight: 52, borderRadius: radii.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm },
  primaryText: { fontSize: 15, fontWeight: "800" },
  secondary: { minHeight: 48, borderWidth: 1, borderRadius: radii.md, alignItems: "center", justifyContent: "center" },
  secondaryText: { fontSize: 14, fontWeight: "800" },
  note: { fontSize: 12, lineHeight: 18, textAlign: "center", paddingHorizontal: spacing.md },
  notice: { fontSize: 12, lineHeight: 18 },
});
