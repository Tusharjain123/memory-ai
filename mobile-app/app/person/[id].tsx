import { appAlert } from "../../src/components/ConfirmDialog";
import { PromiseCheck, ReminderBell, ReminderLabel, UndoButton, useCompleteWithUndo } from "../../src/components/PromiseControls";
import { ReminderSheet, type ReminderTarget } from "../../src/components/ReminderSheet";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "../../src/components/Text";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  DuplicatePersonNameError,
  getPerson,
  deletePerson,
  mergePeople,
  suggestPeople,
  updatePerson,
  type KnownPerson,
  type PersonProfile,
  type PersonProfileUpdate,
} from "../../src/db/people";
import {
  getFollowUpBrief,
  listOpenCommitmentsForPerson,
  type CommitmentRecord,
  type FollowUpBrief,
} from "../../src/db/commitments";
import { PlayableEvidence } from "../../src/components/PlayableEvidence";
import { InlineState, SectionHeader, SegmentedControl, SoftCard } from "../../src/components/ui";
import { PersonKnowledge } from "../../src/components/person/PersonKnowledge";
import { PersonGraph } from "../../src/components/person/PersonGraph";
import { WhoIsThis } from "../../src/components/person/WhoIsThis";
import { isDesktop } from "../../src/platform/desktop";
import { pastelFor } from "../../src/theme";
import { KeyboardScreen } from "../../src/components/KeyboardScreen";
import { relativeDate } from "../../src/utils/format";
import { scheduleMemorySync } from "../../src/services/memorySync";
import { radii, spacing, typeScale, useAppTheme } from "../../src/theme";

export default function PersonHomeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useAppTheme();
  const [person, setPerson] = useState<PersonProfile | null>();
  const [brief, setBrief] = useState<FollowUpBrief | null>(null);
  const [commitments, setCommitments] = useState<CommitmentRecord[]>([]);
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<"overview" | "knowledge" | "map">("overview");
  // Desktop has no native alerts: duplicate-name and link questions are asked inline.
  const [pending, setPending] = useState<{ kind: "duplicate" | "merge"; match: KnownPerson } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { isDark } = useAppTheme();
  const [form, setForm] = useState<PersonProfileUpdate>({
    name: "",
    relationship: "",
    email: "",
    phone: "",
    notes: "",
  });
  const [saving, setSaving] = useState(false);
  const [matches, setMatches] = useState<KnownPerson[]>([]);

  // While renaming someone, offer people already in Memory so a duplicate can
  // join that person's knowledge instead. (Unnamed speakers use WhoIsThis.)
  useEffect(() => {
    const name = form.name.trim();
    if (!editing || !id || name.length < 2 || (person && !person.isPlaceholder && name === person.name)) {
      setMatches([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      suggestPeople(name, id, 3).then((rows) => { if (active) setMatches(rows); }, () => undefined);
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [editing, form.name, id, person]);

  const load = useCallback(async () => {
    if (!id) return;
    const [stored, followUp, openCommitments] = await Promise.all([
      getPerson(id),
      getFollowUpBrief(id),
      listOpenCommitmentsForPerson(id),
    ]);
    setPerson(stored);
    setBrief(followUp);
    setCommitments(openCommitments);
    if (stored) {
      setForm({
        name: stored.isPlaceholder ? "" : stored.name,
        relationship: stored.relationship,
        email: stored.email,
        phone: stored.phone,
        notes: stored.notes,
      });
    }
  }, [id]);
  const promiseDone = useCompleteWithUndo(useCallback(() => void load(), [load]));
  const [reminderFor, setReminderFor] = useState<ReminderTarget | null>(null);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  useEffect(() => { setTab("overview"); setEditing(false); setPending(null); }, [id]);

  // Desktop: ⌘/Ctrl+E edits the profile.
  useEffect(() => {
    if (!isDesktop()) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "e") {
        event.preventDefault();
        setEditing(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (person === undefined) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <InlineState icon="hourglass-outline" title="Opening person…" loading />
      </View>
    );
  }
  if (!person) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <InlineState icon="person-outline" title="Person not found" />
      </View>
    );
  }

  async function saveProfile(allowDuplicateName = false, nameOverride?: string): Promise<void> {
    const values = nameOverride ? { ...form, name: nameOverride } : form;
    if (!values.name.trim() || saving) return;
    if (nameOverride) setForm(values); // a duplicate-name retry ("Different person") reuses it
    setSaving(true);
    setProblem(null);
    setPending(null);
    try {
      await updatePerson(person!.id, values, { allowDuplicateName });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setEditing(false);
      await load();
    } catch (cause) {
      if (cause instanceof DuplicatePersonNameError && cause.matches[0]) {
        const match = cause.matches[0];
        // The inline confirm lives in the edit form; unnamed speakers use the dialog instead.
        if (isDesktop() && !person!.isPlaceholder) { setPending({ kind: "duplicate", match }); return; }
        appAlert(
          `Is this the same ${match.name}?`,
          `You already have ${match.name} (${match.conversationCount} conversation${match.conversationCount === 1 ? "" : "s"}). The same person shares one memory; a different person keeps their own.`,
          [
            { text: "Cancel", style: "cancel" },
            { text: "Different person", onPress: () => void saveProfile(true) },
            { text: "Same person", onPress: () => void mergeInto(match, false) },
          ],
        );
      } else if (isDesktop()) {
        setProblem(cause instanceof Error ? cause.message : "Couldn’t save. Try again.");
      } else {
        appAlert("Couldn’t save", cause instanceof Error ? cause.message : "Try again");
      }
    } finally {
      setSaving(false);
    }
  }

  function openOptions(): void {
    const target = person!;
    appAlert(target.name, undefined, [
      ...(isDesktop() ? [] : [{ text: "Edit profile", onPress: () => setEditing(true) }]),
      { text: "Delete person", style: "destructive" as const, onPress: confirmDelete },
      { text: "Cancel", style: "cancel" as const },
    ]);
  }

  function confirmDelete(): void {
    const target = person!;
    appAlert(
      `Delete ${target.name}?`,
      `Everything Reweave learned about ${target.name} is removed: facts, your notes, their profile and previous names. Your conversations stay, and their speaker becomes unnamed again. Promises stay without their name. This can't be undone.`,
      [
        { text: "Keep", style: "cancel" },
        {
          text: "Delete person",
          style: "destructive",
          onPress: () => {
            void deletePerson(target.id)
              .then(() => {
                scheduleMemorySync();
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                if (router.canGoBack()) router.back();
                else router.replace("/people" as never);
              })
              .catch((cause: unknown) => appAlert("Couldn’t delete", cause instanceof Error ? cause.message : "Try again"));
          },
        },
      ],
    );
  }

  async function mergeInto(target: KnownPerson, confirm = true): Promise<void> {
    const run = async () => {
      setSaving(true);
      try {
        await mergePeople(person!.id, target.id);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        router.replace(`/person/${target.id}`);
      } catch (cause) {
        if (isDesktop()) setProblem(cause instanceof Error ? cause.message : "Couldn’t link. Try again.");
        else appAlert("Couldn’t link", cause instanceof Error ? cause.message : "Try again");
      } finally {
        setSaving(false);
      }
    };
    if (!confirm) {
      await run();
      return;
    }
    if (isDesktop() && !person!.isPlaceholder) { setPending({ kind: "merge", match: target }); return; }
    appAlert(
      `Is ${displayName} ${target.name}?`,
      `${displayName}’s part of the conversation, and any promises and facts, will join ${target.name}’s memory.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Link", onPress: () => void run() },
      ],
    );
  }

  const displayName = person.isPlaceholder
    ? (person.conversations[0]?.speakerLabel ?? "Unknown speaker")
    : person.name;

  const tint = pastelFor(person.id, isDark);
  const initials = displayName.split(/\s+/).map((part) => part[0] ?? "").join("").slice(0, 2).toUpperCase();
  const details: Array<{ icon: keyof typeof Ionicons.glyphMap; label: string; value: string; empty: string }> = [
    { icon: "mail-outline", label: "Email", value: person.email, empty: "Add email" },
    { icon: "call-outline", label: "Phone", value: person.phone, empty: "Add phone" },
    { icon: "document-text-outline", label: "Notes", value: person.notes, empty: "Add notes" },
  ];

  return (
    <KeyboardScreen backgroundColor={colors.background} contentContainerStyle={styles.content}>
      {/* Profile: who they are and the details you've added. */}
      <View style={[styles.profile, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <View style={styles.profileTop}>
          <View style={[styles.avatar, { backgroundColor: tint.soft }]}>
            <Text style={[styles.avatarText, { color: tint.ink }]}>{initials || "?"}</Text>
          </View>
          <View style={styles.profileCopy}>
            <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>{displayName}</Text>
            <Text style={[styles.relationship, { color: person.relationship ? colors.muted : colors.faint }]}>
              {person.relationship || (person.isPlaceholder ? "Not named yet" : "Add how you know them")}
              {" · "}{person.conversations.length} conversation{person.conversations.length === 1 ? "" : "s"}
            </Text>
          </View>
          {!editing && !person.isPlaceholder ? (
            <View style={styles.headerActions}>
              {/* Desktop keeps a labelled Edit (⌘E); the phone puts Edit and Delete behind ⋯. */}
              {isDesktop() ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit profile"
                  onPress={() => setEditing(true)}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.editButton, { borderColor: colors.line, backgroundColor: hovered ? colors.surfaceMuted : colors.background }]}
                >
                  <Ionicons name="create-outline" size={15} color={colors.ink} />
                  <Text style={[styles.editText, { color: colors.ink }]}>Edit</Text>
                  <Text style={[styles.editHint, { color: colors.faint }]}>⌘E</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Options for ${person.name}`}
                hitSlop={8}
                onPress={openOptions}
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.editButton, styles.editIcon, { borderColor: colors.line, backgroundColor: pressed || hovered ? colors.surfaceMuted : colors.background }]}
              >
                <Ionicons name="ellipsis-horizontal" size={16} color={colors.ink} />
              </Pressable>
            </View>
          ) : null}
        </View>

        {person.isPlaceholder ? (
          <WhoIsThis
            personId={person.id}
            speakerLabel={displayName}
            conversation={person.conversations[0] ? { id: person.conversations[0].id, title: person.conversations[0].title } : null}
            busy={saving}
            onLink={(target) => void mergeInto(target)}
            onCreate={(name) => void saveProfile(false, name)}
          />
        ) : editing ? (
          <View style={styles.editWrap}>
        <View>
          {([
            ["Name", "name", "Their name"],
            ["Relationship", "relationship", "Colleague, friend…"],
            ["Email", "email", "email@example.com"],
            ["Phone", "phone", "Phone number"],
            ["Notes", "notes", "Anything useful to remember"],
          ] as const).map(([label, key, placeholder]) => (
            <View key={key} style={styles.field}>
              <Text style={[styles.label, { color: colors.muted }]}>{label}</Text>
              <TextInput
                value={form[key]}
                onChangeText={(value) => setForm((current) => ({ ...current, [key]: value }))}
                placeholder={placeholder}
                placeholderTextColor={colors.faint}
                style={[styles.input, { color: colors.ink, borderColor: colors.line, backgroundColor: colors.surfaceMuted }]}
                multiline={key === "notes"}
                autoCapitalize={key === "email" ? "none" : key === "name" ? "words" : "sentences"}
              />
              {key === "name" && matches.length ? (
                <View style={[styles.matches, { borderColor: colors.line }]}>
                  <Text style={[styles.matchesTitle, { color: colors.muted }]}>
                    Same person as someone you know?
                  </Text>
                  {matches.map((match) => (
                    <Pressable
                      key={match.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Link to ${match.name}`}
                      onPress={() => void mergeInto(match)}
                      style={({ pressed }) => [styles.matchRow, pressed && { opacity: 0.6 }]}
                    >
                      <Ionicons name="person-circle-outline" size={22} color={colors.sage} />
                      <View style={styles.matchCopy}>
                        <Text style={[styles.matchName, { color: colors.ink }]}>{match.name}</Text>
                        <Text style={[styles.matchMeta, { color: colors.muted }]}>
                          {[
                            match.relationship,
                            match.conversationCount
                              ? `${match.conversationCount} conversation${match.conversationCount === 1 ? "" : "s"}`
                              : "Mentioned in conversations",
                            relativeDate(match.lastInteractionAt),
                          ].filter(Boolean).join(" · ")}
                        </Text>
                      </View>
                      <Text style={[styles.matchAction, { color: colors.accent }]}>Link</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          ))}
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => void saveProfile()}
            style={[styles.saveBtn, { backgroundColor: colors.accent }]}
          >
            <Text style={[styles.saveText, { color: colors.onAccent }, { color: colors.onAccent }]}>{saving ? "Saving…" : "Save profile"}</Text>
          </Pressable>
          {!person.isPlaceholder ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Delete ${person.name}`}
              disabled={saving}
              onPress={confirmDelete}
              style={({ pressed }) => [styles.deleteBtn, pressed && { opacity: 0.6 }]}
            >
              <Ionicons name="trash-outline" size={16} color={colors.danger} />
              <Text style={[styles.deleteText, { color: colors.danger }]}>Delete this person</Text>
            </Pressable>
          ) : null}
        </View>
            {pending ? (
              <View style={[styles.pending, { borderColor: colors.line, backgroundColor: colors.background }]}>
                <Text style={[styles.pendingTitle, { color: colors.ink }]}>
                  {pending.kind === "duplicate" ? `Is this the same ${pending.match.name}?` : `Link to ${pending.match.name}?`}
                </Text>
                <Text style={[styles.pendingBody, { color: colors.muted }]}>
                  {pending.kind === "duplicate"
                    ? `You already have ${pending.match.name} (${pending.match.conversationCount} conversation${pending.match.conversationCount === 1 ? "" : "s"}). The same person shares one memory; a different person keeps their own.`
                    : `${displayName}’s conversations, promises, facts and notes will move to ${pending.match.name}.`}
                </Text>
                <View style={styles.pendingActions}>
                  {pending.kind === "duplicate" ? (
                    <>
                      <Pressable accessibilityRole="button" onPress={() => void mergeInto(pending.match, false)} style={[styles.pendingButton, { backgroundColor: colors.ink }]}>
                        <Text style={[styles.pendingButtonText, { color: colors.background }]}>Same person</Text>
                      </Pressable>
                      <Pressable accessibilityRole="button" onPress={() => void saveProfile(true)} style={[styles.pendingButton, { borderColor: colors.line, borderWidth: 1 }]}>
                        <Text style={[styles.pendingButtonText, { color: colors.ink }]}>Different person</Text>
                      </Pressable>
                    </>
                  ) : (
                    <Pressable accessibilityRole="button" onPress={() => void mergeInto(pending.match, false)} style={[styles.pendingButton, { backgroundColor: colors.ink }]}>
                      <Text style={[styles.pendingButtonText, { color: colors.background }]}>Link</Text>
                    </Pressable>
                  )}
                  <Pressable accessibilityRole="button" onPress={() => setPending(null)} style={styles.pendingButton}>
                    <Text style={[styles.pendingButtonText, { color: colors.muted }]}>Cancel</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
            {problem ? <Text style={[styles.problem, { color: colors.danger }]}>{problem}</Text> : null}
            <Pressable accessibilityRole="button" onPress={() => { setEditing(false); setPending(null); setProblem(null); void load(); }} style={styles.cancelEdit}>
              <Text style={[styles.cancelEditText, { color: colors.muted }]}>Cancel</Text>
            </Pressable>
          </View>
        ) : (
          <View style={[styles.details, { borderTopColor: colors.line }]}>
            {details.map((detail) => (
              <Pressable
                key={detail.label}
                accessibilityRole="button"
                accessibilityLabel={detail.value ? `${detail.label}: ${detail.value}` : detail.empty}
                onPress={() => { if (!detail.value) setEditing(true); }}
                style={styles.detailRow}
              >
                <Ionicons name={detail.icon} size={15} color={colors.faint} style={styles.detailIcon} />
                <Text style={[styles.detailLabel, { color: colors.faint }]}>{detail.label}</Text>
                <Text selectable style={[styles.detailValue, { color: detail.value ? colors.ink : colors.accent }]}>{detail.value || detail.empty}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      <View style={styles.ctaRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Prepare me for my next conversation"
          onPress={() => router.push(`/person/${person.id}/prep`)}
          style={[styles.prepCta, { backgroundColor: colors.accent }]}
        >
          <Ionicons name="document-text-outline" size={18} color={colors.onAccent} />
          <Text style={[styles.prepCtaText, { color: colors.onAccent }]}>Prepare me for my next conversation</Text>
        </Pressable>
        {!person.isPlaceholder ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Ask about ${person.name}`}
            onPress={() => router.push({ pathname: "/search", params: { personId: person.id } } as never)}
            style={[styles.askCta, { borderColor: colors.line }]}
          >
            <Ionicons name="chatbubble-ellipses-outline" size={17} color={colors.accent} />
            <Text style={[styles.askCtaText, { color: colors.accent }]}>Ask about {person.name}</Text>
          </Pressable>
        ) : null}
      </View>

      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { value: "overview", label: "Overview" },
          { value: "knowledge", label: "Knowledge" },
          { value: "map", label: "Map" },
        ]}
      />

      {tab === "knowledge" ? (
        <PersonKnowledge personId={person.id} personName={displayName} commitments={commitments} onChanged={() => void load()} />
      ) : tab === "map" ? (
        <PersonGraph personId={person.id} personName={displayName} />
      ) : (
        <>
      {brief && (brief.iOwe.length || brief.theyOwe.length || brief.unresolved.length) ? (
        <>
          <SectionHeader title={`Last time with ${brief.personName}`} />
          <SoftCard>
            {brief.iOwe.map((item) => (
              <Text key={`i:${item}`} style={[styles.briefLine, { color: colors.ink }]}>
                You promised to {item.replace(/^you promised to /i, "")}.
              </Text>
            ))}
            {brief.theyOwe.map((item) => (
              <Text key={`t:${item}`} style={[styles.briefLine, { color: colors.ink }]}>
                {brief.personName} said they would {item.replace(/^.*promised to /i, "")}.
              </Text>
            ))}
            {brief.unresolved.map((item) => (
              <Text key={`u:${item}`} style={[styles.briefLine, { color: colors.muted }]}>
                {item}
              </Text>
            ))}
          </SoftCard>
        </>
      ) : null}

      <SectionHeader title="Open promises" />
      <SoftCard>
        {commitments.length ? commitments.map((item, index) => (
          <View
            key={item.id}
            style={[index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, paddingTop: spacing.sm, marginTop: spacing.sm }]}
          >
            <View style={styles.promiseHead}>
              <PromiseCheck
                done={promiseDone.isDone(item.id)}
                label={item.text}
                onPress={() => void (promiseDone.isDone(item.id) ? promiseDone.undo(item.id) : promiseDone.complete(item.id, item.status))}
              />
              <View style={styles.promiseCopy}>
                <Text style={[styles.promiseDirection, { color: colors.accent }]}>
                  {item.direction === "i_owe" ? "You promised" : item.direction === "they_owe" ? "They promised" : "Commitment"}
                </Text>
                <Text style={[styles.promiseText, { color: promiseDone.isDone(item.id) ? colors.faint : colors.ink }, promiseDone.isDone(item.id) && styles.doneText]}>{item.text}</Text>
                {promiseDone.isDone(item.id) ? null : <ReminderLabel remindAt={item.remindAt} />}
              </View>
              {promiseDone.isDone(item.id)
                ? <UndoButton onPress={() => void promiseDone.undo(item.id)} />
                : <ReminderBell remindAt={item.remindAt} onPress={() => setReminderFor({ id: item.id, text: item.text, remindAt: item.remindAt })} />}
            </View>
            <PlayableEvidence
              recordingUri={item.recordingUri}
              quote={item.quote}
              speakerLabel={item.speakerLabel}
              startMs={item.startMs}
              confidence={item.confidence}
            />
          </View>
        )) : (
          <InlineState icon="checkmark-done-outline" title="No open promises" body="Nothing pending with this person." />
        )}
      </SoftCard>

      <ReminderSheet target={reminderFor} onClose={() => setReminderFor(null)} onSaved={() => void load()} />

      <SectionHeader title="Conversation timeline" />
      <SoftCard>
        {person.conversations.length ? person.conversations.map((conversation, index) => (
          <Pressable
            key={conversation.id}
            onPress={() => router.push(`/conversation/${conversation.id}`)}
            style={[
              styles.timelineRow,
              index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
            ]}
          >
            <View style={styles.timelineCopy}>
              <Text style={[styles.timelineDate, { color: colors.muted }]}>{relativeDate(conversation.createdAt)}</Text>
              <Text style={[styles.timelineTitle, { color: colors.ink }]}>{conversation.title}</Text>
            </View>
            <Ionicons name="chevron-forward-outline" size={18} color={colors.faint} />
          </Pressable>
        )) : (
          <InlineState icon="chatbubble-outline" title="No conversations yet" />
        )}
      </SoftCard>

        </>
      )}
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  promiseHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xs },
  promiseCopy: { flex: 1, gap: 2 },
  doneText: { textDecorationLine: "line-through" },
  content: { padding: spacing.lg, paddingBottom: 48, gap: spacing.sm },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl },
  heading: { fontSize: 24, lineHeight: 30, fontWeight: "700", letterSpacing: -0.6 },
  relationship: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  profile: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.md },
  profileTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 20, fontWeight: "700" },
  profileCopy: { flex: 1 },
  editButton: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, height: 34 },
  editIcon: { width: 34, paddingHorizontal: 0, justifyContent: "center" },
  editText: { fontSize: 13, fontWeight: "600" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  editHint: { fontSize: 10 },
  details: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: spacing.md, paddingTop: spacing.xs },
  detailRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, paddingVertical: 7 },
  detailIcon: { marginTop: 2 },
  detailLabel: { width: 56, fontSize: 12, marginTop: 1 },
  detailValue: { flex: 1, fontSize: 14, lineHeight: 20 },
  editWrap: { marginTop: spacing.md },
  pending: { borderWidth: 1, borderRadius: radii.md, padding: spacing.md, marginTop: spacing.sm, gap: 6 },
  pendingTitle: { fontSize: 14, fontWeight: "700" },
  pendingBody: { fontSize: 13, lineHeight: 19 },
  pendingActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: 4 },
  pendingButton: { minHeight: 34, borderRadius: 999, paddingHorizontal: 14, alignItems: "center", justifyContent: "center" },
  pendingButtonText: { fontSize: 13, fontWeight: "600" },
  problem: { fontSize: 13, marginTop: spacing.sm },
  cancelEdit: { alignSelf: "center", padding: spacing.sm, marginTop: 4 },
  cancelEditText: { fontSize: 13, fontWeight: "600" },
  ctaRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginVertical: spacing.xs },
  prepCta: {
    flexGrow: 1,
    // Monospace labels are wide: shrink and wrap on a narrow phone instead of overflowing.
    flexShrink: 1,
    maxWidth: "100%",
    minHeight: 46,
    borderRadius: radii.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  prepCtaText: { flexShrink: 1, textAlign: "center", fontSize: 14, fontWeight: "800" },
  askCta: {
    flexGrow: 1,
    flexShrink: 1,
    maxWidth: "100%",
    minHeight: 46,
    borderRadius: radii.lg,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  askCtaText: { flexShrink: 1, textAlign: "center", fontSize: 14, fontWeight: "800" },
  deleteBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, marginTop: spacing.xs },
  deleteText: { fontSize: 14, fontWeight: "700" },
  matches: { marginTop: spacing.xs, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, padding: spacing.sm },
  matchesTitle: { fontSize: 12, fontWeight: "700", marginBottom: 4 },
  matchRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  matchCopy: { flex: 1 },
  matchName: { fontSize: typeScale.body, fontWeight: "700" },
  matchMeta: { fontSize: 12, marginTop: 1 },
  matchAction: { fontSize: 14, fontWeight: "800" },
  briefLine: { fontSize: typeScale.body, lineHeight: 23, marginBottom: 6 },
  promiseDirection: { fontSize: 11, fontWeight: "800", letterSpacing: 0.4 },
  promiseText: { fontSize: typeScale.body, fontWeight: "700", lineHeight: 22, marginTop: 4 },
  factKind: { fontSize: 11, fontWeight: "700", letterSpacing: 0.4 },
  timelineRow: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  timelineCopy: { flex: 1 },
  timelineDate: { fontSize: 11, fontWeight: "700" },
  timelineTitle: { fontSize: typeScale.body, fontWeight: "700", marginTop: 2 },
  field: { marginBottom: spacing.sm },
  label: { fontSize: 12, fontWeight: "700", marginBottom: 4 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 10,
    fontSize: typeScale.body,
  },
  saveBtn: {
    marginTop: spacing.sm,
    minHeight: 48,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  saveText: { fontWeight: "800" },
  profileLine: { fontSize: typeScale.body, fontWeight: "600" },
  notes: { fontSize: 14, lineHeight: 21, marginTop: spacing.xs },
});
