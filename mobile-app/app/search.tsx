import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text, TextInput } from "../src/components/Text";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  completeAskTurn,
  createAskChat,
  createAskTurn,
  deleteAskChat,
  failAskTurn,
  listAskTurns,
  listChatTurns,
} from "../src/db/askTurns";
import { AskChatsSheet } from "../src/components/AskChatList";
import { isDesktop } from "../src/platform/desktop";
import type { SearchMemory } from "../src/db/insights";
import { getPerson } from "../src/db/people";
import { getConversation } from "../src/db/conversations";
import { isKnowledgeIndexing, onKnowledgeIndexing } from "../src/db/knowledge";
import { PlayableEvidence } from "../src/components/PlayableEvidence";
import { AskScopeBar, AskScopeSummary } from "../src/components/AskScopeBar";
import { SectionHeader } from "../src/components/ui";
import {
  askGlobalWithContext,
  isSyntheticMemory,
  retrieveMemories,
  turnsToHistory,
  type AskTurn,
} from "../src/services/ai";
import {
  EMPTY_SCOPE,
  describeScope,
  isScoped,
  scopeKey,
  type AskScope,
} from "../src/search/knowledgeSearch";
import { relativeDate } from "../src/utils/format";
import { radii, shadows, spacing, typeScale, useAppTheme } from "../src/theme";
import { APP_NAME } from "../src/config/brand";
import { track } from "../src/services/telemetry";
import { latencyBucket } from "../src/services/telemetryEvents";

const SUGGESTIONS: Array<{ icon: keyof typeof Ionicons.glyphMap; text: string }> = [
  { icon: "checkmark-done-outline", text: "What have I promised?" },
  { icon: "flag-outline", text: "What did we decide last week?" },
  { icon: "document-text-outline", text: "Brief me before my next meeting" },
];

type Suggestion = { icon: keyof typeof Ionicons.glyphMap; text: string };

function suggestionsFor(scope: AskScope): Suggestion[] {
  const person = scope.people.length === 1 ? scope.people[0]!.name : null;
  if (scope.folders?.length && !scope.people.length && !scope.meetings.length) {
    return [
      { icon: "document-text-outline", text: "Summarize what's in this folder" },
      { icon: "git-branch-outline", text: "What was decided across these?" },
      { icon: "checkmark-done-outline", text: "What's still open?" },
    ];
  }
  if (scope.meetings.length && !scope.people.length) {
    return [
      { icon: "document-text-outline", text: "Summarize this meeting" },
      { icon: "git-branch-outline", text: "What was decided?" },
      { icon: "checkmark-done-outline", text: "Who promised what?" },
    ];
  }
  if (person) {
    return [
      { icon: "checkmark-done-outline", text: `What did ${person} promise?` },
      { icon: "person-outline", text: `What do I know about ${person}?` },
      { icon: "chatbubbles-outline", text: "What did we discuss last time?" },
    ];
  }
  return SUGGESTIONS;
}

const SOURCE_LABELS: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  commitment: { label: "Promise", icon: "checkmark-done-outline" },
  memory: { label: "Fact", icon: "bookmark-outline" },
  decision: { label: "Decision", icon: "git-branch-outline" },
  summary: { label: "Summary", icon: "reader-outline" },
  passage: { label: "Transcript", icon: "chatbubble-ellipses-outline" },
};

function recentQuestionsFromTurns(turns: AskTurn[]): string[] {
  return [...turns]
    .reverse()
    .map((turn) => turn.question)
    .filter((question, index, items) => items.indexOf(question) === index)
    .slice(0, 4);
}

/** The same memory can come back twice (e.g. keyword and graph search); show each source once. */
function uniqueSources<T extends { conversationId: string; id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.conversationId}:${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * `bottomInset`: space reserved under the composer by whoever hosts this screen
 * (the Ask tab keeps room for the tab bar). When the keyboard opens the
 * composer rises by the keyboard's height, so without this it would overshoot
 * by that space and leave a gap showing the page underneath.
 */
export default function AskMemoryScreen({ bottomInset = 0 }: { bottomInset?: number } = {}) {
  const router = useRouter();
  const { question: routedQuestion, autoSubmit, focus, personId, meetingId, chat: routedChat } = useLocalSearchParams<{
    /** The open chat; none = a new chat that's created with its first question. */
    chat?: string;
    question?: string;
    autoSubmit?: string;
    /** "1" opens with the keyboard up (from Home's Ask field). */
    focus?: string;
    /** Pre-tag a person (from their profile) or a meeting. */
    personId?: string;
    meetingId?: string;
  }>();
  const { colors, isDark } = useAppTheme();
  const [question, setQuestion] = useState(routedQuestion ?? "");
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [chatId, setChatId] = useState<string | null>(routedChat ? String(routedChat) : null);
  // The chat this screen just created, so the URL catching up doesn't reload it mid-answer.
  const ownChat = useRef<string | null>(null);
  const [chatsOpen, setChatsOpen] = useState(false);
  // Questions from every chat, for "Recent questions" on an empty chat.
  const [allTurns, setAllTurns] = useState<AskTurn[]>([]);
  const [loading, setLoading] = useState(false);
  // Set synchronously while ask() runs. Starting a chat changes chatId, which
  // re-runs the focus reload below; reading the database mid-ask would put the
  // new question on screen a second time next to the one ask() adds.
  const asking = useRef(false);
  const handledRoutedQuestion = useRef(false);
  const [scope, setScope] = useState<AskScope>(EMPTY_SCOPE);
  const [indexing, setIndexing] = useState(isKnowledgeIndexing());

  useEffect(() => onKnowledgeIndexing(setIndexing), []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [person, meeting] = await Promise.all([
        personId ? getPerson(personId) : Promise.resolve(null),
        meetingId ? getConversation(meetingId) : Promise.resolve(null),
      ]);
      if (!active) return;
      setScope({
        people: person && !person.isPlaceholder ? [{ id: person.id, name: person.name }] : [],
        meetings: meeting ? [{ id: meeting.id, title: meeting.title }] : [],
      });
    })().catch(() => undefined);
    return () => { active = false; };
  }, [personId, meetingId]);

  const loadTurns = useCallback(async () => {
    setTurns(chatId ? await listChatTurns(chatId) : []);
    setAllTurns(await listAskTurns(null));
  }, [chatId]);

  useFocusEffect(useCallback(() => {
    if (asking.current) return;
    void loadTurns();
  }, [loadTurns]));

  // Load the chat whenever it changes, except one this screen just created:
  // its turns are already on screen (and the first answer may still be coming).
  useEffect(() => {
    if (chatId && chatId === ownChat.current) return;
    void loadTurns();
  }, [chatId, loadTurns]);

  // Opening another chat (list pane, history sheet, search): switch to it.
  useEffect(() => {
    const next = routedChat ? String(routedChat) : null;
    if (next === chatId || (next && next === ownChat.current)) return;
    setChatId(next);
    setQuestion("");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routedChat]);

  function newChat(): void {
    ownChat.current = null;
    setChatId(null);
    setTurns([]);
    setQuestion("");
    setScope(EMPTY_SCOPE);
    router.setParams({ chat: undefined });
  }

  function openChat(id: string): void {
    setChatsOpen(false);
    router.setParams({ chat: id });
  }

  async function ask(value = question, existingTurnId?: string, turnScope: AskScope = scope): Promise<void> {
    const clean = value.trim();
    if (!clean || loading || asking.current) return;
    asking.current = true;
    track("ask_submitted", { scoped: isScoped(turnScope) });
    const askedAt = Date.now();
    void Haptics.selectionAsync();
    setQuestion("");
    setLoading(true);

    // The first question of a new chat creates the chat (named after it).
    let activeChat = chatId;
    if (!activeChat) {
      activeChat = await createAskChat(clean);
      ownChat.current = activeChat;
      setChatId(activeChat);
      router.setParams({ chat: activeChat });
    }

    let turnId = existingTurnId;
    if (!turnId) {
      turnId = await createAskTurn({ question: clean, scope: turnScope, chatId: activeChat });
      const newTurn: AskTurn = {
        id: turnId!,
        question: clean,
        answer: null,
        citations: [],
        scope: turnScope,
        error: null,
        loading: true,
      };
      setTurns((current) => current.some((turn) => turn.id === newTurn.id) ? current : [...current, newTurn]);
    } else {
      setTurns((current) => current.map((turn) => turn.id === turnId
        ? { ...turn, question: clean, answer: null, citations: [], error: null, loading: true }
        : turn));
    }

    try {
      // Follow-ups only see earlier answers asked with the same tags, so an
      // answer about one person can't leak into a question about another.
      const key = scopeKey(turnScope);
      const history = turnsToHistory(
        turns.filter((turn) => turn.id !== turnId && turn.answer && !turn.error && scopeKey(turn.scope) === key),
      );
      const found = await retrieveMemories(clean, turnScope);
      const response = await askGlobalWithContext(clean, found, history, turnScope);
      const memories = uniqueSources(found.filter((item) => !isSyntheticMemory(item)));
      track("ask_answered", { found: response.citations.length > 0, sources: memories.length, latency: latencyBucket(Date.now() - askedAt) });
      await completeAskTurn(turnId, {
        answer: response.answer,
        citations: response.citations,
      });
      setTurns((current) => current.map((turn) => turn.id === turnId
        ? {
            ...turn,
            answer: response.answer,
            citations: response.citations,
            memories,
            error: null,
            loading: false,
          }
        : turn));
    } catch (cause) {
      const message = cause instanceof Error
        ? cause.message
        : `${APP_NAME} could not answer right now`;
      await failAskTurn(turnId, message);
      setTurns((current) => current.map((turn) => turn.id === turnId
        ? { ...turn, error: message, loading: false }
        : turn));
    } finally {
      asking.current = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    if (
      handledRoutedQuestion.current ||
      autoSubmit !== "1" ||
      !routedQuestion?.trim()
    ) {
      return;
    }
    handledRoutedQuestion.current = true;
    void ask(routedQuestion);
  }, [autoSubmit, routedQuestion]);

  async function deleteChat(): Promise<void> {
    if (chatId) await deleteAskChat(chatId);
    newChat();
  }

  const recentQuestions = recentQuestionsFromTurns(allTurns);
  const desktop = isDesktop();
  const suggestions = suggestionsFor(scope);

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.intro}>
          <View style={styles.titleRow}>
            <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>Ask</Text>
            <View style={styles.titleActions}>
              {/* Desktop lists chats in the side pane; the phone opens them in a sheet. */}
              {!desktop ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Chat history" onPress={() => setChatsOpen(true)} style={[styles.headerButton, { borderColor: colors.line }]}>
                  <Ionicons name="time-outline" size={16} color={colors.ink} />
                  <Text style={[styles.headerButtonText, { color: colors.ink }]}>Chats</Text>
                </Pressable>
              ) : null}
              {chatId ? (
                <Pressable accessibilityRole="button" accessibilityLabel="New chat" onPress={newChat} style={[styles.headerButton, { borderColor: colors.line }]}>
                  <Ionicons name="add-outline" size={16} color={colors.ink} />
                  <Text style={[styles.headerButtonText, { color: colors.ink }]}>New chat</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          <Text style={[styles.subheading, { color: colors.muted }]}>Ask in plain words. Each answer comes from your memories, with the quote it came from.</Text>
        </View>

        {turns.length === 0 ? (
          <>
            <Text style={[styles.promptLabel, { color: colors.faint }]}>Try asking</Text>
            <View style={styles.suggestions}>
              {suggestions.map((suggestion) => (
                <Pressable
                  key={suggestion.text}
                  accessibilityRole="button"
                  onPress={() => void ask(suggestion.text)}
                  style={({ pressed }) => [
                    styles.suggestion,
                    { backgroundColor: colors.surface },
                    !isDark && shadows.card,
                    pressed && { opacity: 0.7, transform: [{ scale: 0.99 }] },
                  ]}
                >
                  <Ionicons name={suggestion.icon} size={19} color={colors.sage} />
                  <Text style={[styles.suggestionText, { color: colors.ink }]}>{suggestion.text}</Text>
                  <Ionicons name="arrow-forward-outline" size={17} color={colors.faint} />
                </Pressable>
              ))}
            </View>

            {recentQuestions.length ? (
              <View style={styles.recent}>
                <SectionHeader title="Recent questions" />
                {recentQuestions.map((recent) => (
                  <Pressable
                    key={recent}
                    accessibilityRole="button"
                    onPress={() => void ask(recent)}
                    style={styles.recentRow}
                  >
                    <Ionicons name="time-outline" size={18} color={colors.faint} />
                    <Text numberOfLines={1} style={[styles.recentText, { color: colors.muted }]}>{recent}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </>
        ) : (
          <View accessibilityLiveRegion="polite" style={styles.thread}>
            {turns.map((turn) => (
              <View key={turn.id} style={styles.turnBlock}>
                <View style={styles.userMessageRow}>
                  <View style={[styles.userMessage, { backgroundColor: colors.surfaceMuted }]}>
                    <Text style={[styles.userMessageText, { color: colors.ink }]}>{turn.question}</Text>
                  </View>
                  <AskScopeSummary scope={turn.scope} />
                </View>

                {turn.loading ? (
                  <View style={styles.thinking}>
                    <View style={[styles.answerAvatar, { backgroundColor: colors.accentSoft }]}>
                      <Ionicons name="search-outline" size={18} color={colors.accent} />
                    </View>
                    <View style={styles.thinkingCopy}>
                      <ActivityIndicator size="small" color={colors.accent} />
                      <Text style={[styles.thinkingText, { color: colors.muted }]}>Looking through your memories…</Text>
                    </View>
                  </View>
                ) : null}

                {turn.error ? (
                  <View style={[styles.errorCard, { backgroundColor: colors.dangerSoft }]}>
                    <Ionicons name="cloud-offline-outline" size={21} color={colors.danger} />
                    <View style={styles.errorCopy}>
                      <Text style={[styles.errorTitle, { color: colors.ink }]}>Couldn’t reach {APP_NAME}</Text>
                      <Text style={[styles.errorBody, { color: colors.muted }]}>{turn.error}</Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void ask(turn.question, turn.id, turn.scope ?? EMPTY_SCOPE)}
                        style={styles.retryButton}
                      >
                        <Text style={[styles.retryText, { color: colors.accent }]}>Try again</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                {turn.answer ? (
                  <View style={styles.answerBlock}>
                    <View style={[styles.answerAvatar, { backgroundColor: colors.accentSoft }]}>
                      <Ionicons name="search-outline" size={18} color={colors.accent} />
                    </View>
                    <View style={styles.answerCopy}>
                      <Text style={[styles.answerName, { color: colors.ink }]}>{APP_NAME}</Text>
                      <Text selectable style={[styles.answerText, { color: colors.ink }]}>{turn.answer}</Text>
                    </View>
                  </View>
                ) : null}

                {turn.memories?.length && turn.answer ? (
                  <View style={styles.sourcesBlock}>
                    <SectionHeader title="Sources" />
                    <View style={{ gap: 10 }}>
                      {uniqueSources(turn.memories).slice(0, 6).map((item) => (
                        <View key={`${turn.id}:${item.conversationId}:${item.id}`}>
                          <Pressable
                            accessibilityRole="link"
                            accessibilityLabel={`Open source ${item.title}`}
                            onPress={() => { track("source_opened"); router.push(`/conversation/${item.conversationId}`); }}
                            style={({ pressed }) => [
                              styles.sourceCard,
                              { backgroundColor: colors.surface, width: "100%" },
                              !isDark && shadows.card,
                              pressed && { opacity: 0.7 },
                            ]}
                          >
                            <View style={styles.sourceTop}>
                              <Ionicons name={SOURCE_LABELS[item.docType ?? ""]?.icon ?? "document-text-outline"} size={17} color={colors.sage} />
                              <Text style={[styles.sourceType, { color: colors.sage }]}>
                                {SOURCE_LABELS[item.docType ?? ""]?.label ?? "Memory"}
                              </Text>
                              {item.status === "pending" ? (
                                <Text style={[styles.sourceType, { color: colors.faint }]}>· UNCONFIRMED</Text>
                              ) : null}
                              {item.occurredAt ? (
                                <Text style={[styles.sourceDate, { color: colors.faint }]}>{relativeDate(item.occurredAt)}</Text>
                              ) : null}
                            </View>
                            <Text numberOfLines={2} style={[styles.sourceTitle, { color: colors.ink }]}>{item.title}</Text>
                            <Text numberOfLines={2} style={[styles.sourceText, { color: colors.muted }]}>{item.text}</Text>
                          </Pressable>
                          {item.quote || item.startMs != null ? (
                            <PlayableEvidence
                              recordingUri={item.recordingUri}
                              quote={item.quote ?? null}
                              speakerLabel={item.speakerLabel ?? null}
                              startMs={item.startMs ?? null}
                              confidence={(item.confidence as "low" | "medium" | "high" | null | undefined) ?? null}
                            />
                          ) : null}
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>
            ))}

            {!loading ? (
              <View style={styles.chatActions}>
                <Pressable accessibilityRole="button" onPress={newChat} style={styles.newQuestion}>
                  <Ionicons name="add-outline" size={19} color={colors.accent} />
                  <Text style={[styles.newQuestionText, { color: colors.accent }]}>New chat</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Delete this chat" onPress={() => void deleteChat()} style={styles.newQuestion}>
                  <Ionicons name="trash-outline" size={17} color={colors.faint} />
                  <Text style={[styles.newQuestionText, { color: colors.faint }]}>Delete chat</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>

      <KeyboardStickyView
        offset={{ opened: bottomInset }}
        style={[styles.composerWrap, { backgroundColor: colors.background, borderTopColor: colors.line }]}
      >
        {indexing ? (
          <Text accessibilityLiveRegion="polite" style={[styles.indexing, { color: colors.faint }]}>
            Updating memory index…
          </Text>
        ) : null}
        <AskScopeBar scope={scope} onChange={setScope} disabled={loading} />
        <View style={[styles.composer, { backgroundColor: colors.surface }, !isDark && shadows.floating]}>
          <TextInput
            accessibilityLabel={`Ask ${APP_NAME}`}
            style={[styles.input, { color: colors.ink }]}
            placeholder={isScoped(scope) ? `Ask about ${describeScope(scope)}…` : "Ask anything about your memories…"}
            placeholderTextColor={colors.faint}
            value={question}
            onChangeText={setQuestion}
            onSubmitEditing={() => void ask()}
            // Web and desktop: Enter sends, Shift+Enter adds a line. Enter while an
            // IME is composing (Hindi, etc.) only confirms the composition.
            onKeyPress={(event) => {
              const key = event.nativeEvent as unknown as { key: string; shiftKey?: boolean; isComposing?: boolean };
              if (Platform.OS !== "web" || key.key !== "Enter" || key.shiftKey || key.isComposing) return;
              event.preventDefault();
              void ask();
            }}
            // Phones: the keyboard's Send key sends instead of adding a line.
            submitBehavior="submit"
            returnKeyType="send"
            autoFocus={focus === "1"}
            multiline
            maxLength={1000}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send question"
            disabled={!question.trim() || loading}
            onPress={() => void ask()}
            style={({ pressed }) => [
              styles.send,
              { backgroundColor: question.trim() && !loading ? colors.ink : colors.surfaceMuted },
              pressed && { transform: [{ scale: 0.93 }] },
            ]}
          >
            <Ionicons name="arrow-up-outline" size={20} color={question.trim() && !loading ? colors.background : colors.faint} />
          </Pressable>
        </View>
      </KeyboardStickyView>
      {!desktop ? (
        <AskChatsSheet visible={chatsOpen} activeId={chatId} onClose={() => setChatsOpen(false)} onOpen={openChat} onNew={() => { setChatsOpen(false); newChat(); }} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: 124 },
  intro: { paddingTop: spacing.sm, paddingBottom: spacing.lg },
  sparkle: { width: 60, height: 60, borderRadius: 21, alignItems: "center", justifyContent: "center", marginBottom: spacing.lg },
  heading: { fontSize: 28, lineHeight: 34, fontWeight: "600" },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  titleActions: { flexDirection: "row", gap: spacing.xs },
  headerButton: { minHeight: 34, borderWidth: 1, borderRadius: 999, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12 },
  headerButtonText: { fontSize: 13, fontWeight: "600" },
  chatActions: { flexDirection: "row", justifyContent: "center", gap: spacing.xl },
  subheading: { fontSize: 16, lineHeight: 24, marginTop: spacing.xs },
  promptLabel: { fontSize: 11, fontWeight: "800", marginBottom: spacing.sm },
  suggestions: { gap: spacing.sm },
  suggestion: { minHeight: 60, borderRadius: radii.md, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md },
  suggestionText: { flex: 1, fontSize: typeScale.body, fontWeight: "600" },
  recent: { marginTop: spacing.sm },
  recentRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  recentText: { flex: 1, fontSize: 14 },
  thread: { gap: spacing.xl },
  turnBlock: { gap: spacing.md },
  userMessageRow: { alignItems: "flex-end" },
  userMessage: { maxWidth: "88%", borderRadius: 20, borderBottomRightRadius: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  userMessageText: { fontSize: typeScale.body, lineHeight: 22 },
  thinking: { flexDirection: "row", gap: spacing.sm },
  answerAvatar: { width: 36, height: 36, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  thinkingCopy: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 36 },
  thinkingText: { fontSize: 14 },
  errorCard: { flexDirection: "row", gap: spacing.sm, borderRadius: radii.md, padding: spacing.md },
  errorCopy: { flex: 1 },
  errorTitle: { fontSize: 15, fontWeight: "800" },
  errorBody: { fontSize: 13, lineHeight: 19, marginTop: 3 },
  retryButton: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  retryText: { fontSize: 14, fontWeight: "800" },
  answerBlock: { flexDirection: "row", gap: spacing.sm },
  answerCopy: { flex: 1 },
  answerName: { fontSize: 13, fontWeight: "800", marginBottom: spacing.xs },
  answerText: { fontSize: 16, lineHeight: 25 },
  sourcesBlock: { marginTop: spacing.sm },
  sourceCard: { width: 240, minHeight: 142, borderRadius: radii.md, padding: spacing.md },
  sourceTop: { flexDirection: "row", alignItems: "center", gap: 5 },
  sourceType: { fontSize: 10, fontWeight: "800" },
  sourceDate: { marginLeft: "auto", fontSize: 11, fontWeight: "600" },
  indexing: { fontSize: 12, fontWeight: "600", marginBottom: spacing.xs },
  sourceTitle: { fontSize: 15, lineHeight: 19, fontWeight: "800", marginTop: spacing.sm },
  sourceText: { fontSize: 12, lineHeight: 17, marginTop: 5 },
  newQuestion: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: spacing.xl },
  newQuestionText: { fontSize: 14, fontWeight: "800" },
  composerWrap: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: Platform.OS === "ios" ? 32 : spacing.lg },
  composer: { minHeight: 56, maxHeight: 112, borderRadius: 22, flexDirection: "row", alignItems: "flex-end", paddingLeft: spacing.md, paddingRight: 6, paddingVertical: 6 },
  input: { flex: 1, minHeight: 44, maxHeight: 96, fontSize: typeScale.body, lineHeight: 21, paddingTop: 11, paddingBottom: 10 },
  send: { width: 44, height: 44, borderRadius: 16, alignItems: "center", justifyContent: "center" },
});
