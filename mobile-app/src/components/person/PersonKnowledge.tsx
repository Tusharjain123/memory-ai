import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import type { CommitmentRecord } from "../../db/commitments";
import { listPersonMemoriesForPerson, setPersonMemoryApproval, type PersonMemoryRecord } from "../../db/personMemories";
import { deletePersonNote, listPersonNotes, type PersonNote } from "../../db/personNotes";
import { getPersonProfile, listPersonMeetings, type PersonMeeting, type StoredProfile } from "../../db/personProfiles";
import { onProfileStatus, profileStatus, refreshPersonProfile, type ProfileStatus } from "../../services/personProfileSync";
import { useAuthStore } from "../../store/useAuthStore";
import { radii, spacing, typeScale, useAppTheme } from "../../theme";
import { relativeDate } from "../../utils/format";
import { PlayableEvidence } from "../PlayableEvidence";
import { Text, TextInput } from "../Text";

const KIND_LABEL: Record<string, string> = { preference: "Preference", fact: "Fact", follow_up: "Follow-up", topic: "Topic" };

/**
 * The person's knowledge base, built from your conversations with them:
 * a living profile the AI rewrites after every new meeting, then each meeting
 * with its summary and what you learned. You can correct or remove anything
 * that came from a recording.
 */
export function PersonKnowledge({ personId, personName, commitments, onChanged }: {
  personId: string;
  personName: string;
  commitments: CommitmentRecord[];
  onChanged?: () => void;
}) {
  const router = useRouter();
  const { colors } = useAppTheme();
  const signedIn = useAuthStore((state) => state.status === "signedIn");
  const [stored, setStored] = useState<StoredProfile | null>(null);
  const [meetings, setMeetings] = useState<PersonMeeting[] | null>(null);
  const [facts, setFacts] = useState<PersonMemoryRecord[]>([]);
  const [notes, setNotes] = useState<PersonNote[]>([]);
  const [status, setStatus] = useState<ProfileStatus>(profileStatus(personId));
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [profile, nextMeetings, nextFacts, nextNotes] = await Promise.all([
      getPersonProfile(personId),
      listPersonMeetings(personId),
      listPersonMemoriesForPerson(personId, true),
      listPersonNotes(personId),
    ]);
    setStored(profile);
    setMeetings(nextMeetings);
    setFacts(nextFacts);
    setNotes(nextNotes);
  }, [personId]);

  // Bring the profile up to date in the background; reload whenever it changes.
  useEffect(() => {
    void load();
    setStatus(profileStatus(personId));
    const off = onProfileStatus((id, next) => {
      if (id !== personId) return;
      setStatus(next);
      void load();
    });
    void refreshPersonProfile(personId);
    return off;
  }, [personId, load, signedIn]);

  async function run(task: () => Promise<unknown>): Promise<void> {
    setError(null);
    try {
      await task();
      await load();
      onChanged?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save");
    }
  }

  const correct = (fact: PersonMemoryRecord) => {
    if (!editing?.text.trim()) return;
    const text = editing.text.replace(/\s+/g, " ").trim();
    void run(async () => { await setPersonMemoryApproval(fact.id, "corrected", { text }); setEditing(null); });
  };
  const remove = (fact: PersonMemoryRecord) => {
    if (confirm !== fact.id) { setConfirm(fact.id); return; }
    setConfirm(null);
    void run(() => setPersonMemoryApproval(fact.id, "rejected"));
  };

  if (meetings === null) return <ActivityIndicator style={styles.loading} color={colors.muted} />;

  const profile = stored?.profile;
  const total = meetings.length;
  const coveredCount = stored ? stored.covered.filter((id) => meetings.some((meeting) => meeting.id === id)).length : 0;
  const lastCovered = stored ? meetings.find((meeting) => stored.covered.includes(meeting.id)) : undefined;

  const statusLine = status.state === "updating"
    ? `Updating from ${status.total} new conversation${status.total === 1 ? "" : "s"}… (${status.done + 1} of ${status.total})`
    : status.state === "error"
      ? status.message
      : profile
        ? `Built from ${coveredCount} of ${total} conversation${total === 1 ? "" : "s"}${lastCovered ? ` · last: “${lastCovered.title}”` : ""} · updated ${relativeDate(stored!.updatedAt)}`
        : total ? "Your knowledge base is built after each conversation." : "";

  return (
    <View style={styles.wrap}>
      {/* The living profile */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <View style={styles.profileHead}>
          <Ionicons name="sparkles-outline" size={16} color={colors.accent} />
          <Text style={[styles.cardTitle, { color: colors.ink }]}>What you know about {personName}</Text>
          {status.state === "updating" ? <ActivityIndicator size="small" color={colors.accent} /> : null}
        </View>
        {statusLine ? (
          <View style={styles.statusRow}>
            <Text style={[styles.meta, { color: status.state === "error" ? colors.danger : colors.faint, flex: 1 }]}>{statusLine}</Text>
            {status.state === "error" && signedIn ? (
              <Pressable accessibilityRole="button" onPress={() => void refreshPersonProfile(personId)} style={[styles.retry, { borderColor: colors.line }]}>
                <Text style={[styles.retryText, { color: colors.ink }]}>Try again</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {profile ? (
          <>
            <Text selectable style={[styles.summary, { color: colors.ink }]}>{profile.summary}</Text>
            <ProfileList title="About" icon="person-outline" items={profile.about} />
            <ProfileList title="Preferences" icon="heart-outline" items={profile.preferences} />
            <ProfileList title="Open threads" icon="arrow-redo-outline" items={profile.openThreads} />
            {profile.topics.length ? (
              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: colors.faint }]}>Topics that keep coming up</Text>
                <View style={styles.topics}>
                  {profile.topics.map((topic) => (
                    <View key={topic} style={[styles.topic, { backgroundColor: colors.sageSoft }]}>
                      <Text style={[styles.topicText, { color: colors.sage }]}>{topic}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </>
        ) : total === 0 ? (
          <Text style={[styles.body, { color: colors.muted }]}>Record a conversation with {personName} and their knowledge base starts here. It grows with every meeting.</Text>
        ) : !signedIn ? (
          <Text style={[styles.body, { color: colors.muted }]}>Sign in so each conversation updates {personName}’s knowledge base. Meanwhile, every meeting is listed below.</Text>
        ) : status.state !== "error" ? (
          <Text style={[styles.body, { color: colors.muted }]}>Reading your conversations with {personName}…</Text>
        ) : null}
      </View>

      {/* Meeting by meeting */}
      {meetings.length ? (
        <View>
          <Text style={[styles.groupTitle, { color: colors.ink }]}>Conversation by conversation <Text style={{ color: colors.faint }}>{meetings.length}</Text></Text>
          <View style={styles.timeline}>
            {meetings.map((meeting, index) => {
              const learned = facts.filter((fact) => fact.conversationId === meeting.id);
              const promises = commitments.filter((item) => item.conversationId === meeting.id);
              const included = stored?.covered.includes(meeting.id);
              return (
                <View key={meeting.id} style={styles.timelineRow}>
                  <View style={styles.rail}>
                    <View style={[styles.railDot, { backgroundColor: index === 0 ? colors.accent : colors.sage }]} />
                    {index < meetings.length - 1 ? <View style={[styles.railLine, { backgroundColor: colors.line }]} /> : null}
                  </View>
                  <View style={[styles.meetingCard, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                    <Pressable accessibilityRole="link" accessibilityLabel={`Open ${meeting.title}`} onPress={() => router.push(`/conversation/${meeting.id}`)} style={styles.meetingHead}>
                      <View style={styles.flex}>
                        <Text style={[styles.meta, { color: colors.faint }]}>
                          {relativeDate(meeting.at)}{signedIn && !included && status.state !== "error" ? " · adding to knowledge base…" : ""}
                        </Text>
                        <Text style={[styles.meetingTitle, { color: colors.ink }]}>{meeting.title}</Text>
                      </View>
                      <Ionicons name="arrow-forward-outline" size={16} color={colors.faint} />
                    </Pressable>
                    {meeting.summary ? <Text selectable style={[styles.body, { color: colors.muted }]}>{meeting.summary}</Text> : null}

                    {learned.length ? (
                      <View style={[styles.learned, { borderTopColor: colors.line }]}>
                        <Text style={[styles.sectionTitle, { color: colors.faint }]}>Learned about {personName}</Text>
                        {learned.map((fact) => (
                          <View key={fact.id} style={styles.fact}>
                            <View style={styles.factHead}>
                              <Text style={[styles.tag, { color: colors.sage, backgroundColor: colors.sageSoft }]}>{KIND_LABEL[fact.kind] ?? "Fact"}</Text>
                              <View style={styles.actions}>
                                {editing?.id !== fact.id ? (
                                  <Pressable accessibilityRole="button" accessibilityLabel="Correct this" hitSlop={6} onPress={() => { setConfirm(null); setEditing({ id: fact.id, text: fact.text }); }} style={styles.iconButton}>
                                    <Ionicons name="create-outline" size={14} color={colors.faint} />
                                  </Pressable>
                                ) : null}
                                <Pressable accessibilityRole="button" accessibilityLabel={confirm === fact.id ? "Confirm remove" : "Remove"} hitSlop={6} onPress={() => remove(fact)}
                                  style={[styles.iconButton, confirm === fact.id && { backgroundColor: colors.dangerSoft, width: undefined, paddingHorizontal: 8 }]}>
                                  {confirm === fact.id ? <Text style={[styles.confirmText, { color: colors.danger }]}>Remove</Text> : <Ionicons name="trash-outline" size={14} color={colors.faint} />}
                                </Pressable>
                              </View>
                            </View>
                            {editing?.id === fact.id ? (
                              <View style={styles.editBox}>
                                <TextInput accessibilityLabel="Correct this" value={editing.text} onChangeText={(text) => setEditing({ id: fact.id, text })} multiline autoFocus
                                  style={[styles.input, { color: colors.ink, borderColor: colors.accent, backgroundColor: colors.background }]} />
                                <View style={styles.actions}>
                                  <Pressable accessibilityRole="button" onPress={() => correct(fact)} style={[styles.smallButton, { backgroundColor: colors.ink }]}>
                                    <Text style={[styles.smallButtonText, { color: colors.background }]}>Save</Text>
                                  </Pressable>
                                  <Pressable accessibilityRole="button" onPress={() => setEditing(null)} style={[styles.smallButton, { borderWidth: 1, borderColor: colors.line }]}>
                                    <Text style={[styles.smallButtonText, { color: colors.ink }]}>Cancel</Text>
                                  </Pressable>
                                </View>
                              </View>
                            ) : (
                              <Text selectable style={[styles.factText, { color: colors.ink }]}>{fact.text}</Text>
                            )}
                            {fact.quote ? <PlayableEvidence recordingUri={fact.recordingUri} quote={fact.quote} speakerLabel={fact.speakerLabel} startMs={fact.startMs} confidence={fact.confidence} /> : null}
                          </View>
                        ))}
                      </View>
                    ) : null}

                    {promises.length ? (
                      <View style={[styles.learned, { borderTopColor: colors.line }]}>
                        <Text style={[styles.sectionTitle, { color: colors.faint }]}>Promises from this conversation</Text>
                        {promises.map((item) => (
                          <Text key={item.id} style={[styles.factText, { color: colors.ink }]}>
                            <Text style={{ color: colors.danger }}>{item.direction === "i_owe" ? "You: " : `${personName}: `}</Text>{item.text}
                          </Text>
                        ))}
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* Notes added by hand before the knowledge base was automatic: kept until you remove them. */}
      {notes.length ? (
        <View>
          <Text style={[styles.groupTitle, { color: colors.ink }]}>Your earlier notes <Text style={{ color: colors.faint }}>{notes.length}</Text></Text>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            {notes.map((note, index) => (
              <View key={note.id} style={[styles.noteRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
                <Text style={[styles.factText, styles.flex, { color: colors.ink }]}>{note.text}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={confirm === note.id ? "Confirm remove note" : "Remove note"} hitSlop={6}
                  onPress={() => { if (confirm !== note.id) { setConfirm(note.id); return; } setConfirm(null); void run(() => deletePersonNote(note.id)); }}
                  style={[styles.iconButton, confirm === note.id && { backgroundColor: colors.dangerSoft, width: undefined, paddingHorizontal: 8 }]}>
                  {confirm === note.id ? <Text style={[styles.confirmText, { color: colors.danger }]}>Remove</Text> : <Ionicons name="trash-outline" size={14} color={colors.faint} />}
                </Pressable>
              </View>
            ))}
          </View>
        </View>
      ) : null}
      {error ? <Text style={[styles.meta, { color: colors.danger }]}>{error}</Text> : null}
    </View>
  );
}

function ProfileList({ title, icon, items }: { title: string; icon: keyof typeof Ionicons.glyphMap; items: string[] }) {
  const { colors } = useAppTheme();
  if (!items.length) return null;
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.faint }]}>{title}</Text>
      {items.map((item) => (
        <View key={item} style={styles.bullet}>
          <Ionicons name={icon} size={13} color={colors.sage} style={styles.bulletIcon} />
          <Text selectable style={[styles.bulletText, { color: colors.ink }]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  loading: { marginTop: spacing.xl },
  flex: { flex: 1 },
  card: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.md },
  profileHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: "600" },
  statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 6 },
  retry: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  retryText: { fontSize: 12, fontWeight: "600" },
  summary: { fontSize: typeScale.body, lineHeight: 23, marginTop: spacing.sm },
  section: { marginTop: spacing.md, gap: 6 },
  sectionTitle: { fontSize: 11, fontWeight: "600" },
  bullet: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  bulletIcon: { marginTop: 3 },
  bulletText: { flex: 1, fontSize: 14, lineHeight: 20 },
  topics: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  topic: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  topicText: { fontSize: 12, fontWeight: "600" },
  body: { fontSize: 13, lineHeight: 20, marginTop: spacing.xs },
  meta: { fontSize: 11 },
  groupTitle: { fontSize: 15, fontWeight: "600", marginBottom: spacing.sm },
  timeline: {},
  timelineRow: { flexDirection: "row", gap: spacing.sm },
  rail: { width: 14, alignItems: "center" },
  railDot: { width: 10, height: 10, borderRadius: 5, marginTop: 18 },
  railLine: { flex: 1, width: 1, marginVertical: 4 },
  meetingCard: { flex: 1, borderWidth: 1, borderRadius: radii.md, padding: spacing.md, marginBottom: spacing.sm },
  meetingHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  meetingTitle: { fontSize: 14, fontWeight: "600", marginTop: 2 },
  learned: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: spacing.sm, paddingTop: spacing.sm, gap: 8 },
  fact: { gap: 4 },
  factHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tag: { alignSelf: "flex-start", fontSize: 10, fontWeight: "700", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, overflow: "hidden" },
  factText: { fontSize: 13, lineHeight: 20 },
  actions: { flexDirection: "row", gap: 4 },
  iconButton: { width: 24, height: 24, borderRadius: 6, alignItems: "center", justifyContent: "center" },
  confirmText: { fontSize: 11, fontWeight: "600" },
  editBox: { gap: 6 },
  input: { minHeight: 56, borderWidth: 1, borderRadius: radii.sm, padding: spacing.sm, fontSize: 13, lineHeight: 20, outlineStyle: "none" } as never,
  smallButton: { minHeight: 30, borderRadius: 999, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
  smallButtonText: { fontSize: 12, fontWeight: "600" },
  noteRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm },
});
