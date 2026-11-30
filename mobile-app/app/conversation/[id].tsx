import { appAlert } from "../../src/components/ConfirmDialog";
import { ReminderBell, ReminderLabel } from "../../src/components/PromiseControls";
import { ReminderSheet, type ReminderTarget } from "../../src/components/ReminderSheet";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text, TextInput } from "../../src/components/Text";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  deleteConversation,
  deleteRecording,
  getConversation,
  type ConversationDetail,
} from "../../src/db/conversations";
import { setCommitmentStatus } from "../../src/db/commitments";
import {
  completeAskTurn,
  createAskTurn,
  failAskTurn,
  listAskTurns,
} from "../../src/db/askTurns";
import {
  askWithContext,
  retrieveMemories,
  turnsToHistory,
  type AskTurn,
} from "../../src/services/ai";
import { exportConversation } from "../../src/services/privacy";
import { EvidenceCard } from "../../src/components/EvidenceCard";
import { RecordingPlayer } from "../../src/components/RecordingPlayer";
import { KeyboardScreen } from "../../src/components/KeyboardScreen";
import { InlineState, PrivacyPill, SectionHeader, SegmentedControl, SoftCard } from "../../src/components/ui";
import { useClipPlayer } from "../../src/hooks/useClipPlayer";
import { dueLabel, formatDuration, formatTimestamp, promiseOwner, relativeDate } from "../../src/utils/format";
import { canCopy, copyText, transcriptText } from "../../src/utils/clipboard";
import { radii, spacing, typeScale, useAppTheme } from "../../src/theme";
import { isDesktop } from "../../src/platform/desktop";
import { onMemoriesSynced } from "../../src/services/memorySync";

type DetailTab = "overview" | "transcript" | "ask" | "more";
type TranscriptMode = "raw" | "clean" | "roman";

function directionLabel(direction: string): string {
  if (direction === "i_owe") return "You promised";
  if (direction === "they_owe") return "They promised";
  if (direction === "mutual") return "Mutual";
  return "Commitment";
}

export default function ConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useAppTheme();
  const [item, setItem] = useState<ConversationDetail | null>();
  const [reminderFor, setReminderFor] = useState<ReminderTarget | null>(null);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [transcriptMode, setTranscriptMode] = useState<TranscriptMode>("raw");
  // Which copy just happened ("all" or a segment id), for a short "Copied" confirmation.
  const [copied, setCopied] = useState<string | null>(null);
  const copyable = canCopy();
  const [question, setQuestion] = useState("");
  const [askTurns, setAskTurns] = useState<AskTurn[]>([]);
  const [asking, setAsking] = useState(false);
  const [activeClipMs, setActiveClipMs] = useState<number | null>(null);
  const clip = useClipPlayer(item?.recordingUri);

  useFocusEffect(useCallback(() => {
    if (id) {
      void getConversation(id).then(setItem);
      void listAskTurns(id).then(setAskTurns);
    }
  }, [id]));
  // A sync (scheduled, or the desktop refresh button) may have updated this memory.
  useEffect(() => onMemoriesSynced(() => {
    if (id) void getConversation(id).then(setItem);
  }), [id]);

  function segmentText(segment: NonNullable<typeof item>["segments"][number]): string {
    return transcriptMode === "raw" ? segment.rawText : transcriptMode === "roman" ? segment.romanHinglishText : segment.cleanText;
  }

  async function copy(key: string, text: string): Promise<void> {
    if (!(await copyText(text))) return;
    setCopied(key);
    setTimeout(() => setCopied((current) => (current === key ? null : current)), 1800);
  }

  if (item === undefined) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <InlineState icon="hourglass-outline" title="Opening memory…" loading />
      </View>
    );
  }
  if (item === null) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Ionicons name="document-outline" size={34} color={colors.faint} />
        <Text style={[styles.missingTitle, { color: colors.ink }]}>Memory not found</Text>
        <Text style={[styles.missingBody, { color: colors.muted }]}>It may have been deleted from this device.</Text>
      </View>
    );
  }

  /**
   * After deleting, go back to where the memory was opened from (Memories, a
   * folder, search, a person…), not to Today. Desktop stays in Memories, with the
   * list beside it; with no screen to go back to, the Memories list.
   */
  function leaveDeletedMemory(): void {
    if (!isDesktop() && router.canGoBack()) router.back();
    else router.replace("/memories" as never);
  }

  function confirmDelete(): void {
    appAlert("Delete this memory?", "Its notes, transcript, search index, and local recording will be permanently removed.", [
      { text: "Keep memory", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void deleteConversation(item!.id).then(leaveDeletedMemory) },
    ]);
  }

  function confirmDeleteRecording(): void {
    appAlert("Remove original audio?", "The transcript and everything found in it stay available.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove audio",
        style: "destructive",
        onPress: () => void deleteRecording(item!.id).then(() =>
          setItem((current) => current ? { ...current, recordingUri: null } : current),
        ),
      },
    ]);
  }

  async function ask(value = question, existingTurnId?: string): Promise<void> {
    const clean = value.trim();
    if (!clean || asking || !item) return;
    setQuestion("");
    setAsking(true);

    let turnId = existingTurnId;
    if (!turnId) {
      turnId = await createAskTurn({ conversationId: item.id, question: clean });
      setAskTurns((current) => [
        ...current,
        {
          id: turnId!,
          question: clean,
          answer: null,
          citations: [],
          error: null,
          loading: true,
        },
      ]);
    } else {
      setAskTurns((current) => current.map((turn) => turn.id === turnId
        ? { ...turn, question: clean, answer: null, citations: [], error: null, loading: true }
        : turn));
    }

    try {
      const history = turnsToHistory(
        askTurns.filter((turn) => turn.id !== turnId && turn.answer && !turn.error),
      );
      const context = await retrieveMemories(clean, {
        people: [],
        meetings: [{ id: item.id, title: item.title }],
      });
      const response = await askWithContext(clean, context, history);
      await completeAskTurn(turnId, {
        answer: response.answer,
        citations: response.citations,
      });
      setAskTurns((current) => current.map((turn) => turn.id === turnId
        ? {
            ...turn,
            answer: response.answer,
            citations: response.citations,
            error: null,
            loading: false,
          }
        : turn));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Try again in a moment.";
      await failAskTurn(turnId, message);
      setAskTurns((current) => current.map((turn) => turn.id === turnId
        ? { ...turn, error: message, loading: false }
        : turn));
      if (!existingTurnId) {
        appAlert("Memory couldn’t answer", message);
      }
    } finally {
      setAsking(false);
    }
  }

  async function cycleCommitment(commitmentId: string, status: string): Promise<void> {
    // One tap = done, another = open again. (No hidden middle state.)
    const next = status === "completed" ? "proposed" : "completed";
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await setCommitmentStatus(commitmentId, next as "proposed" | "confirmed" | "completed");
    setItem((current) => current ? {
      ...current,
      commitments: current.commitments.map((commitment) =>
        commitment.id === commitmentId ? { ...commitment, status: next } : commitment),
      actionItems: current.actionItems.map((action) =>
        action.id === commitmentId ? { ...action, completed: next === "completed" } : action),
    } : current);
  }

  function playEvidence(startMs: number | null): void {
    if (startMs == null) return;
    setActiveClipMs(startMs);
    void clip.playFrom(startMs);
  }

  function openPerson(personId: string, speakerLabel: string): void {
    router.push({
      pathname: "/person/[id]",
      params: { id: personId, conversationId: item!.id, speakerLabel },
    } as never);
  }

  const openCommitments = item.commitments.filter(
    (commitment) =>
      commitment.status !== "completed"
      && commitment.status !== "cancelled"
      && commitment.approvalStatus !== "rejected",
  );
  const visibleDecisions = item.decisions.filter(
    (decision) => decision.approvalStatus !== "rejected",
  );

  function citationSegmentsForTurn(citations: string[]) {
    return item!.segments.filter((segment) =>
      citations.some((citation) => citation.includes(segment.id) || citation.endsWith(segment.id)),
    );
  }

  return (
    <KeyboardScreen
      backgroundColor={colors.background}
      contentContainerStyle={styles.content}
      bottomOffset={88}
    >
      <View style={styles.hero}>
        <View style={styles.metadata}>
          <Text style={[styles.date, { color: colors.muted }]}>{relativeDate(item.createdAt)} · {formatDuration(item.durationMs)}</Text>
          <PrivacyPill compact />
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{item.title}</Text>
        {item.source === "google_meet" || item.calendarEvent ? (
          <View style={[styles.sourceBadge, { backgroundColor: colors.accentSoft }]}>
            <Ionicons name={item.source === "google_meet" ? "videocam-outline" : "calendar-outline"} size={14} color={colors.accent} />
            <Text numberOfLines={2} style={[styles.sourceBadgeText, { color: colors.accent }]}>
              {item.source === "google_meet" ? "From Google Meet" : `Calendar: ${item.calendarEvent?.title ?? ""}`}
              {item.calendarEvent?.attendees.length
                ? ` · with ${item.calendarEvent.attendees.slice(0, 3).join(", ")}${item.calendarEvent.attendees.length > 3 ? ` +${item.calendarEvent.attendees.length - 3}` : ""}`
                : ""}
            </Text>
          </View>
        ) : null}
        {item.recordingUri ? (
          <View style={styles.player}>
            <RecordingPlayer player={clip} fallbackDurationMs={item.durationMs} />
          </View>
        ) : null}
        {item.pendingReviewCount > 0 ? (
          <Pressable
            onPress={() => router.push(`/review/${item.id}` as never)}
            style={[styles.reviewBanner, { backgroundColor: colors.accentSoft, borderColor: colors.line }]}
          >
            <Ionicons name="shield-checkmark-outline" size={18} color={colors.accent} />
            <Text style={[styles.reviewBannerText, { color: colors.ink }]}>
              {item.pendingReviewCount} memories waiting for your approval
            </Text>
            <Ionicons name="arrow-forward-outline" size={16} color={colors.accent} />
          </Pressable>
        ) : null}
        {item.topics.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.topics}>
            {item.topics.map((topic) => (
              <View key={topic} style={[styles.topic, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[styles.topicText, { color: colors.muted }]}>{topic}</Text>
              </View>
            ))}
          </ScrollView>
        ) : null}
      </View>

      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={[
          { value: "overview", label: "Overview" },
          { value: "transcript", label: "Transcript" },
          { value: "ask", label: "Ask" },
          { value: "more", label: "More" },
        ]}
      />

      {tab === "overview" ? (
        <View>
          <SectionHeader title="Summary" />
          <SoftCard>
            <Text selectable style={[styles.summary, { color: colors.ink }]}>{item.summary}</Text>
            {item.mainGoal ? (
              <View style={[styles.goal, { borderTopColor: colors.line }]}>
                <View style={[styles.goalIcon, { backgroundColor: colors.accentSoft }]}>
                  <Ionicons name="compass-outline" size={19} color={colors.accent} />
                </View>
                <View style={styles.goalCopy}>
                  <Text style={[styles.microLabel, { color: colors.faint }]}>Why this conversation happened</Text>
                  <Text style={[styles.goalText, { color: colors.ink }]}>{item.mainGoal}</Text>
                </View>
              </View>
            ) : null}
          </SoftCard>

          <SectionHeader title={`Commitments${openCommitments.length ? ` · ${openCommitments.length} open` : ""}`} />
          <SoftCard>
            {item.commitments.length ? item.commitments.map((commitment, index) => (
              <Pressable
                key={commitment.id}
                accessibilityRole="button"
                accessibilityLabel={`${commitment.text}. ${directionLabel(commitment.direction)}. ${commitment.status === "completed" ? "Done. Tap to reopen" : "Open. Tap to mark done"}`}
                onPress={() => void cycleCommitment(commitment.id, commitment.status)}
                style={({ pressed }) => [
                  styles.actionRow,
                  index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
                  pressed && { opacity: 0.55 },
                ]}
              >
                <View style={[
                  styles.checkbox,
                  { borderColor: commitment.status === "completed" ? colors.sage : colors.faint },
                  commitment.status === "completed" && { backgroundColor: colors.sage },
                ]}>
                  {commitment.status === "completed"
                    ? <Ionicons name="checkmark-outline" size={15} color={colors.background} />
                    : null}
                </View>
                <View style={styles.actionCopy}>
                  <Text style={[styles.actionMeta, { color: colors.accent }]}>
                    {directionLabel(commitment.direction)}
                    {commitment.approvalStatus === "pending" ? " · pending review" : ""}
                  </Text>
                  <Text style={[
                    styles.actionText,
                    {
                      color: commitment.status === "completed" ? colors.faint : colors.ink,
                      textDecorationLine: commitment.status === "completed" ? "line-through" : "none",
                    },
                  ]}>{commitment.text}</Text>
                  {promiseOwner(commitment) || dueLabel(commitment.dueAt) ? (
                    <Text style={[styles.actionMeta, { color: colors.muted }]}>
                      {[promiseOwner(commitment), dueLabel(commitment.dueAt)].filter(Boolean).join(" · ")}
                    </Text>
                  ) : null}
                  {commitment.status === "completed" ? null : <ReminderLabel remindAt={commitment.remindAt} />}
                  <EvidenceCard
                    quote={commitment.quote}
                    speakerLabel={commitment.speakerLabel}
                    startMs={commitment.startMs}
                    confidence={commitment.confidence}
                    playing={clip.playing && clip.mode === "clip" && activeClipMs === commitment.startMs}
                    available={clip.available}
                    onPlay={() => playEvidence(commitment.startMs)}
                  />
                </View>
                {/* Reminders ring only for kept promises (not ones still waiting for review). */}
                {commitment.status !== "completed" && commitment.approvalStatus !== "pending" && commitment.approvalStatus !== "rejected" ? (
                  <ReminderBell remindAt={commitment.remindAt} onPress={() => setReminderFor({ id: commitment.id, text: commitment.text, remindAt: commitment.remindAt })} />
                ) : null}
              </Pressable>
            )) : <InlineState icon="checkmark-done-outline" title="No commitments" body="Nothing was promised in this conversation." />}
          </SoftCard>

          <SectionHeader title={`Decisions · ${visibleDecisions.length}`} />
          <SoftCard>
            {visibleDecisions.length ? visibleDecisions.map((decision, index) => (
              <View key={decision.id} style={[styles.decisionRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
                <View style={[styles.decisionIcon, { backgroundColor: colors.sageSoft }]}>
                  <Ionicons name="git-branch-outline" size={17} color={colors.sage} />
                </View>
                <View style={styles.actionCopy}>
                  <Text style={[styles.decisionText, { color: colors.ink }]}>{decision.text}</Text>
                  <EvidenceCard
                    quote={decision.quote}
                    speakerLabel={decision.speakerLabel}
                    startMs={decision.startMs}
                    confidence={decision.confidence}
                    playing={clip.playing && clip.mode === "clip" && activeClipMs === decision.startMs}
                    available={clip.available}
                    onPlay={() => playEvidence(decision.startMs)}
                  />
                </View>
              </View>
            )) : <InlineState icon="git-branch-outline" title="No decisions captured" body="Memory didn’t detect a final decision here." />}
          </SoftCard>

          <SectionHeader
            title="People"
            {...(item.participants.length
              ? { action: "All", onAction: () => router.push("/people") }
              : {})}
          />
          <SoftCard>
            {item.participants.length ? item.participants.map((person, index) => (
              <Pressable
                key={`${person.personId}:${person.speakerLabel}`}
                accessibilityRole="button"
                accessibilityLabel={`Open ${person.name}`}
                onPress={() => openPerson(person.personId, person.speakerLabel)}
                style={({ pressed }) => [
                  styles.personRow,
                  index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
                  pressed && { opacity: 0.6 },
                ]}
              >
                <View style={[styles.personAvatar, { backgroundColor: index % 2 ? colors.accentSoft : colors.sageSoft }]}>
                  <Text style={[styles.personInitial, { color: index % 2 ? colors.accent : colors.sage }]}>
                    {person.name.slice(0, 1).toUpperCase()}
                  </Text>
                </View>
                <View style={styles.personCopy}>
                  <Text style={[styles.personName, { color: colors.ink }]}>{person.name}</Text>
                  <Text style={[styles.personMeta, { color: colors.muted }]}>
                    {[person.speakerLabel, person.relationship].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                <Ionicons name="chevron-forward-outline" size={19} color={colors.accent} />
              </Pressable>
            )) : <InlineState icon="person-outline" title="No named participants" body="Speaker labels remain available in the transcript." />}
          </SoftCard>
        </View>
      ) : null}

      {tab === "transcript" ? (
        <View style={styles.tabContent}>
          <SegmentedControl
            value={transcriptMode}
            onChange={setTranscriptMode}
            options={[
              { value: "raw", label: "Original" },
              { value: "clean", label: "Clean" },
              { value: "roman", label: "Hinglish" },
            ]}
          />
          {copyable && item.segments.length ? (
            <View style={styles.copyBar}>
              <Text style={[styles.copyBarMeta, { color: colors.faint }]}>
                {item.segments.length} turns · {transcriptMode === "raw" ? "original" : transcriptMode === "roman" ? "Hinglish" : "clean"} text
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Copy the whole transcript"
                onPress={() => void copy("all", transcriptText(
                  item.title,
                  item.segments.map((segment) => ({ speaker: segment.speakerName ?? segment.speakerLabel, startMs: segment.startMs, text: segmentText(segment) })),
                  formatTimestamp,
                ))}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.copyAll, { borderColor: copied === "all" ? colors.sage : colors.line, backgroundColor: hovered ? colors.surfaceMuted : colors.surface }]}
              >
                <Ionicons name={copied === "all" ? "checkmark-outline" : "copy-outline"} size={15} color={copied === "all" ? colors.sage : colors.ink} />
                <Text style={[styles.copyAllText, { color: copied === "all" ? colors.sage : colors.ink }]}>{copied === "all" ? "Copied" : "Copy transcript"}</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.timeline}>
            {item.segments.map((segment, index) => (
              <Pressable
                key={segment.id}
                onPress={() => playEvidence(segment.startMs)}
                style={styles.timelineRow}
              >
                <View style={styles.timelineRail}>
                  <View style={[styles.timelineDot, { backgroundColor: index % 2 ? colors.accent : colors.sage }]} />
                  {index < item.segments.length - 1 ? <View style={[styles.timelineLine, { backgroundColor: colors.line }]} /> : null}
                </View>
                <View style={[styles.segmentCard, { backgroundColor: colors.surface }, isDesktop() && { borderWidth: 1, borderColor: colors.line }]}>
                  <View style={styles.segmentMeta}>
                    <View>
                      <Text style={[styles.speaker, { color: colors.ink }]}>
                        {segment.speakerName ?? segment.speakerLabel}
                      </Text>
                      {segment.speakerName ? (
                        <Text style={[styles.speakerSource, { color: colors.faint }]}>{segment.speakerLabel}</Text>
                      ) : null}
                    </View>
                    <View style={styles.segmentTimeRow}>
                      <Text style={[styles.timestamp, { color: colors.faint }]}>{formatTimestamp(segment.startMs)}</Text>
                      {copyable ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Copy what ${segment.speakerName ?? segment.speakerLabel} said at ${formatTimestamp(segment.startMs)}`}
                          hitSlop={6}
                          onPress={() => void copy(segment.id, segmentText(segment))}
                          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.copyOne, hovered && { backgroundColor: colors.surfaceMuted }]}
                        >
                          <Ionicons name={copied === segment.id ? "checkmark-outline" : "copy-outline"} size={14} color={copied === segment.id ? colors.sage : colors.faint} />
                        </Pressable>
                      ) : null}
                      {clip.available ? <Ionicons name="play-circle-outline" size={18} color={colors.accent} /> : null}
                    </View>
                  </View>
                  <Text selectable style={[styles.segmentText, { color: colors.ink }]}>
                    {segmentText(segment)}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {tab === "ask" ? (
        <View style={styles.tabContent}>
          <View style={styles.askIntro}>
            <View style={[styles.askIcon, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="search-outline" size={25} color={colors.accent} />
            </View>
            <Text style={[styles.askHeading, { color: colors.ink }]}>Ask about this memory</Text>
            <Text style={[styles.askSubheading, { color: colors.muted }]}>Answers use only this conversation and link back to its transcript.</Text>
          </View>
          {askTurns.length === 0 ? [
            "What was promised?",
            "Who agreed to do what?",
            "What concerns were raised?",
          ].map((prompt) => (
            <Pressable key={prompt} onPress={() => void ask(prompt)} style={[styles.prompt, { borderBottomColor: colors.line }]}>
              <Text style={[styles.promptText, { color: colors.ink }]}>{prompt}</Text>
              <Ionicons name="arrow-forward-outline" size={17} color={colors.faint} />
            </Pressable>
          )) : null}
          {askTurns.map((turn) => (
            <View key={turn.id} style={styles.askTurnBlock}>
              <View style={[styles.askUserBubble, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[styles.askUserText, { color: colors.ink }]}>{turn.question}</Text>
              </View>
              {turn.loading ? <InlineState icon="hourglass-outline" title="Reading this memory…" loading /> : null}
              {turn.error ? (
                <Pressable onPress={() => void ask(turn.question, turn.id)}>
                  <Text style={[styles.askErrorText, { color: colors.danger }]}>{turn.error} · Tap to retry</Text>
                </Pressable>
              ) : null}
              {turn.answer ? (
                <View style={[styles.answer, { backgroundColor: colors.sageSoft }]}>
                  <Ionicons name="search-outline" size={19} color={colors.sage} />
                  <Text selectable style={[styles.answerText, { color: colors.ink }]}>{turn.answer}</Text>
                </View>
              ) : null}
              {citationSegmentsForTurn(turn.citations).map((segment) => (
                <EvidenceCard
                  key={`${turn.id}:${segment.id}`}
                  quote={segment.cleanText || segment.rawText}
                  speakerLabel={segment.speakerLabel}
                  speakerName={segment.speakerName}
                  startMs={segment.startMs}
                  playing={clip.playing && clip.mode === "clip" && activeClipMs === segment.startMs}
                  available={clip.available}
                  onPlay={() => playEvidence(segment.startMs)}
                />
              ))}
            </View>
          ))}
          <View style={[styles.composer, { backgroundColor: colors.surface }]}>
            <TextInput
              accessibilityLabel="Question about this memory"
              style={[styles.askInput, { color: colors.ink }]}
              value={question}
              onChangeText={setQuestion}
              placeholder="Ask about this conversation…"
              placeholderTextColor={colors.faint}
              onSubmitEditing={() => void ask()}
              multiline
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send question"
              disabled={!question.trim() || asking}
              onPress={() => void ask()}
              style={[styles.send, { backgroundColor: question.trim() ? colors.ink : colors.surfaceMuted }]}
            >
              <Ionicons name="arrow-up-outline" size={19} color={question.trim() ? colors.background : colors.faint} />
            </Pressable>
          </View>
        </View>
      ) : null}

      {tab === "more" ? (
        <View style={styles.tabContent}>
          <View style={[styles.privateCard, { backgroundColor: colors.sageSoft }]}>
            <Ionicons name="lock-closed-outline" size={25} color={colors.sage} />
            <View style={styles.privateCopy}>
              <Text style={[styles.privateTitle, { color: colors.ink }]}>Private by default</Text>
              <Text style={[styles.privateBody, { color: colors.muted }]}>This memory is stored on this device. With cloud sync on, its transcript also syncs to your other devices.</Text>
            </View>
          </View>
          <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/add-to-folder", params: { conversationId: item.id } } as never)} style={[styles.menuRow, { borderBottomColor: colors.line }]}>
            <View style={[styles.menuIcon, { backgroundColor: colors.surfaceMuted }]}><Ionicons name="folder-outline" size={20} color={colors.ink} /></View>
            <View style={styles.menuCopy}><Text style={[styles.menuTitle, { color: colors.ink }]}>Add to folder</Text><Text style={[styles.menuBody, { color: colors.muted }]}>Organise this memory with others</Text></View>
            <Ionicons name="chevron-forward-outline" size={18} color={colors.faint} />
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void exportConversation(item).catch((cause: unknown) => appAlert("Couldn’t export", cause instanceof Error ? cause.message : "Try again"))} style={[styles.menuRow, { borderBottomColor: colors.line }]}>
            <View style={[styles.menuIcon, { backgroundColor: colors.surfaceMuted }]}><Ionicons name="share-outline" size={20} color={colors.ink} /></View>
            <View style={styles.menuCopy}><Text style={[styles.menuTitle, { color: colors.ink }]}>Export memory</Text><Text style={[styles.menuBody, { color: colors.muted }]}>Share a readable Markdown copy</Text></View>
            <Ionicons name="chevron-forward-outline" size={18} color={colors.faint} />
          </Pressable>
          {item.recordingUri ? (
            <Pressable accessibilityRole="button" onPress={confirmDeleteRecording} style={[styles.menuRow, { borderBottomColor: colors.line }]}>
              <View style={[styles.menuIcon, { backgroundColor: colors.surfaceMuted }]}><Ionicons name="mic-off-outline" size={20} color={colors.ink} /></View>
              <View style={styles.menuCopy}><Text style={[styles.menuTitle, { color: colors.ink }]}>Remove original audio</Text><Text style={[styles.menuBody, { color: colors.muted }]}>Keep transcript and insights</Text></View>
              <Ionicons name="chevron-forward-outline" size={18} color={colors.faint} />
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={confirmDelete} style={styles.menuRow}>
            <View style={[styles.menuIcon, { backgroundColor: colors.dangerSoft }]}><Ionicons name="trash-outline" size={20} color={colors.danger} /></View>
            <View style={styles.menuCopy}><Text style={[styles.menuTitle, { color: colors.danger }]}>Delete memory</Text><Text style={[styles.menuBody, { color: colors.muted }]}>Permanently remove it from this device</Text></View>
            <Ionicons name="chevron-forward-outline" size={18} color={colors.faint} />
          </Pressable>
        </View>
      ) : null}
      {clip.error ? <Text style={[styles.clipError, { color: colors.danger }]}>{clip.error}</Text> : null}
      <ReminderSheet target={reminderFor} onClose={() => setReminderFor(null)} onSaved={() => { if (id) void getConversation(id).then(setItem); }} />
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: 60 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl },
  missingTitle: { fontSize: typeScale.title3, fontWeight: "800", marginTop: spacing.md },
  missingBody: { fontSize: typeScale.body, marginTop: spacing.xs, textAlign: "center" },
  hero: { paddingVertical: spacing.md },
  metadata: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  date: { fontSize: typeScale.caption, fontWeight: "600" },
  sourceBadge: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 5, marginTop: spacing.sm, maxWidth: "100%" },
  sourceBadgeText: { flexShrink: 1, fontSize: 12, fontWeight: "800" },
  title: { fontSize: typeScale.title1, lineHeight: 40, fontWeight: "800", letterSpacing: -1.1, marginTop: spacing.md },
  player: { marginTop: spacing.md },
  reviewBanner: {
    marginTop: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    padding: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  reviewBannerText: { flex: 1, fontSize: 13, fontWeight: "700" },
  topics: { gap: spacing.xs, paddingTop: spacing.md, paddingBottom: spacing.xs },
  topic: { minHeight: 30, borderRadius: radii.sm, justifyContent: "center", paddingHorizontal: spacing.sm },
  topicText: { fontSize: typeScale.caption, fontWeight: "600" },
  summary: { fontSize: 15, lineHeight: 24 },
  goal: { borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg, paddingTop: spacing.lg },
  goalIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  goalCopy: { flex: 1 },
  microLabel: { fontSize: 11, fontWeight: "600" },
  goalText: { fontSize: 14, lineHeight: 21, marginTop: 4 },
  actionRow: { minHeight: 64, flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, paddingVertical: spacing.sm },
  checkbox: { width: 24, height: 24, borderRadius: 8, borderWidth: 1.5, alignItems: "center", justifyContent: "center", marginTop: 1 },
  actionCopy: { flex: 1 },
  actionText: { fontSize: typeScale.body, lineHeight: 21, fontWeight: "600" },
  actionMeta: { fontSize: typeScale.caption, marginTop: 3, fontWeight: "700" },
  decisionRow: { minHeight: 60, flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, paddingVertical: spacing.sm },
  decisionIcon: { width: 36, height: 36, borderRadius: 13, alignItems: "center", justifyContent: "center", marginTop: 2 },
  decisionText: { flex: 1, fontSize: typeScale.body, lineHeight: 21 },
  personRow: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm },
  personAvatar: { width: 42, height: 42, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  personInitial: { fontSize: typeScale.bodyLarge, fontWeight: "800" },
  personCopy: { flex: 1 },
  personName: { fontSize: typeScale.body, fontWeight: "800" },
  personMeta: { fontSize: typeScale.caption, marginTop: 3 },
  tabContent: { paddingTop: spacing.xl },
  timeline: { marginTop: spacing.xl },
  timelineRow: { flexDirection: "row", gap: spacing.sm },
  timelineRail: { width: 18, alignItems: "center" },
  timelineDot: { width: 10, height: 10, borderRadius: 5, marginTop: 18 },
  timelineLine: { flex: 1, width: 1, marginVertical: 4 },
  segmentCard: { flex: 1, borderRadius: radii.md, padding: spacing.md, marginBottom: spacing.sm },
  segmentMeta: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.xs },
  segmentTimeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  copyBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.md },
  copyBarMeta: { fontSize: 11 },
  copyAll: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, height: 32 },
  copyAllText: { fontSize: 12, fontWeight: "600" },
  copyOne: { width: 24, height: 24, borderRadius: 6, alignItems: "center", justifyContent: "center" },
  speaker: { fontSize: 13, fontWeight: "800" },
  speakerSource: { fontSize: 10, fontWeight: "600", marginTop: 1 },
  timestamp: { fontSize: 11, fontVariant: ["tabular-nums"] },
  segmentText: { fontSize: typeScale.body, lineHeight: 23 },
  askIntro: { alignItems: "center", paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  askIcon: { width: 56, height: 56, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  askHeading: { fontSize: typeScale.title2, fontWeight: "800", letterSpacing: -0.5, marginTop: spacing.md },
  askSubheading: { fontSize: 14, lineHeight: 21, textAlign: "center", marginTop: spacing.xs },
  askTurnBlock: { gap: spacing.sm, marginBottom: spacing.lg },
  askUserBubble: { alignSelf: "flex-end", maxWidth: "88%", borderRadius: 18, borderBottomRightRadius: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  askUserText: { fontSize: typeScale.body, lineHeight: 21 },
  askErrorText: { fontSize: 13, lineHeight: 19 },
  prompt: { minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  promptText: { flex: 1, fontSize: 14, fontWeight: "600" },
  composer: { minHeight: 58, maxHeight: 120, borderRadius: 20, flexDirection: "row", alignItems: "flex-end", paddingLeft: spacing.md, paddingRight: 7, paddingVertical: 7, marginTop: spacing.xl },
  askInput: { flex: 1, minHeight: 44, maxHeight: 100, fontSize: typeScale.body, lineHeight: 21, paddingTop: 11 },
  send: { width: 44, height: 44, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  answer: { borderRadius: radii.md, flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, padding: spacing.md, marginTop: spacing.md },
  answerText: { flex: 1, fontSize: typeScale.body, lineHeight: 23 },
  privateCard: { borderRadius: radii.lg, flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, marginBottom: spacing.lg },
  privateCopy: { flex: 1 },
  privateTitle: { fontSize: 15, fontWeight: "800" },
  privateBody: { fontSize: 13, lineHeight: 19, marginTop: 3 },
  menuRow: { minHeight: 76, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  menuIcon: { width: 44, height: 44, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  menuCopy: { flex: 1 },
  menuTitle: { fontSize: 15, fontWeight: "700" },
  menuBody: { fontSize: 12, marginTop: 3 },
  clipError: { marginTop: spacing.md, fontSize: 13 },
});
