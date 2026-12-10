import { BotSessionsPanel } from "../../src/components/BotSessionsPanel";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTabBarClearance } from "../../src/components/FloatingTabBar";
import { MeetingRow } from "../../src/components/MeetingRow";
import { Text } from "../../src/components/Text";
import { WeekStrip, type DayMarker } from "../../src/components/calendar/WeekStrip";
import type { GoogleMeeting } from "../../src/contracts";
import {
  countOpenCommitments,
  countPendingReviews,
  listCommitments,
  listPendingReviewConversations,
  type CommitmentRecord,
} from "../../src/db/commitments";
import { listConversations } from "../../src/db/conversations";
import { listPendingRecordings } from "../../src/db/pendingRecordings";
import { getUserProfile } from "../../src/db/profile";
import { isDesktop } from "../../src/platform/desktop";
import { listGoogleMeetings } from "../../src/services/googleWorkspace";
import { onMemoriesSynced } from "../../src/services/memorySync";
import { onMeetingRecordingsSaved } from "../../src/services/processingOrchestrator";
import { useAuthStore } from "../../src/store/useAuthStore";
import { useMeetingImports } from "../../src/store/useMeetingImports";
import { useWalletStore } from "../../src/store/useWalletStore";
import { radii, spacing, useAppTheme } from "../../src/theme";
import { addDays, dayKey, groupByStartDay, parseDayKey, weekDays } from "../../src/utils/calendarGrid";
import { useMeetingPanel, WithMeetingPanel } from "../../src/components/desktop/MeetingPanel";
import { dueLabel } from "../../src/utils/format";
import { useDesktopUi } from "../../src/components/desktop/desktopUi";
import { PlanTag, TokenChip } from "../../src/components/AccountSummary";
import { PromiseCheck, ReminderBell, ReminderLabel, UndoButton, useCompleteWithUndo } from "../../src/components/PromiseControls";
import { ReminderSheet, type ReminderTarget } from "../../src/components/ReminderSheet";

/** Today answers one question: what needs me today? Meetings first, then owed promises. */

const PROMISE_LIMIT = 5;

function dayHeading(key: string, todayKey: string): string {
  if (key === todayKey) return "Today";
  if (key === dayKey(addDays(new Date(), 1))) return "Tomorrow";
  if (key === dayKey(addDays(new Date(), -1))) return "Yesterday";
  return parseDayKey(key).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

function PromiseRow({ item, done, onPress, onToggle, onUndo, onRemind }: {
  item: CommitmentRecord; done: boolean; onPress: () => void; onToggle: () => void; onUndo: () => void; onRemind: () => void;
}) {
  const { colors } = useAppTheme();
  const owedByMe = item.direction === "i_owe" || item.direction === "mutual";
  const person = owedByMe ? item.counterpartyName : item.ownerName;
  const meta = [person ? (owedByMe ? `To ${person}` : `From ${person}`) : null, dueLabel(item.dueAt)].filter(Boolean).join(" · ");
  return (
    <View style={[styles.row, { borderBottomColor: colors.line }]}>
      <PromiseCheck done={done} label={item.text} onPress={done ? onUndo : onToggle} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open promise: ${item.text}`}
        onPress={onPress}
        style={({ pressed }) => [styles.rowBody, pressed && { opacity: 0.6 }]}
      >
        <Text numberOfLines={2} style={[styles.rowTitle, { color: done ? colors.faint : colors.ink }, done && styles.doneText]}>{item.text}</Text>
        {meta ? <Text numberOfLines={1} style={[styles.rowMeta, { color: colors.muted }]}>{meta}</Text> : null}
        {done ? null : <ReminderLabel remindAt={item.remindAt} />}
      </Pressable>
      {done ? <UndoButton onPress={onUndo} /> : <ReminderBell remindAt={item.remindAt} onPress={onRemind} />}
    </View>
  );
}

function LinkRow({ icon, title, detail, tint, onPress }: {
  icon: keyof typeof Ionicons.glyphMap; title: string; detail?: string; tint?: string; onPress: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, { borderBottomColor: colors.line }, pressed && { backgroundColor: colors.surfaceMuted }]}
    >
      <Ionicons name={icon} size={20} color={tint ?? colors.ink} style={styles.rowIcon} />
      <View style={styles.rowBody}>
        <Text style={[styles.rowTitle, { color: colors.ink }]}>{title}</Text>
        {detail ? <Text style={[styles.rowMeta, { color: colors.muted }]}>{detail}</Text> : null}
      </View>
      <Ionicons name="chevron-forward-outline" size={18} color={colors.faint} />
    </Pressable>
  );
}

export default function TodayScreen() {
  const router = useRouter();
  const meetingPanel = useMeetingPanel();
  const insets = useSafeAreaInsets();
  const clearance = useTabBarClearance();
  const { colors } = useAppTheme();
  const desktop = isDesktop();

  const [promises, setPromises] = useState<CommitmentRecord[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [reviewCount, setReviewCount] = useState(0);
  const [firstReviewId, setFirstReviewId] = useState<string | null>(null);
  const [processingCount, setProcessingCount] = useState(0);
  const [memoryCount, setMemoryCount] = useState(0);
  const [initial, setInitial] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const todayKey = dayKey(new Date());
  const [focusKey, setFocusKey] = useState(todayKey);
  const [meetings, setMeetings] = useState<GoogleMeeting[] | null>(null);
  const [meetingsError, setMeetingsError] = useState<string | null>(null);
  const [showEarlier, setShowEarlier] = useState(false);
  const meetingRequest = useRef(0);

  const authStatus = useAuthStore((state) => state.status);
  const calendarStatus = useAuthStore((state) => state.calendarStatus);
  const calendarConnected = authStatus === "signedIn" && calendarStatus === "connected";
  const lowBalance = useWalletStore((state) => authStatus === "signedIn" && Boolean(state.wallet?.lowBalance));
  const importedIds = useMeetingImports((state) => state.imported);
  const refreshImported = useMeetingImports((state) => state.refreshImported);

  const load = useCallback(async () => {
    const [open, openTotal, reviews, inbox, pending, conversations, profile] = await Promise.all([
      listCommitments("open"),
      countOpenCommitments(),
      countPendingReviews(),
      listPendingReviewConversations(),
      listPendingRecordings(),
      listConversations(),
      getUserProfile(),
    ]);
    setPromises(open.slice(0, PROMISE_LIMIT));
    setOpenCount(openTotal);
    setReviewCount(reviews);
    setFirstReviewId(inbox[0]?.conversationId ?? null);
    setProcessingCount(pending.length);
    setMemoryCount(conversations.length);
    setInitial(profile?.name.trim().slice(0, 1).toUpperCase() ?? "");
    setLoaded(true);
    setRefreshing(false);
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const promiseDone = useCompleteWithUndo(useCallback(() => void load(), [load]));
  const [reminderFor, setReminderFor] = useState<ReminderTarget | null>(null);
  useEffect(() => onMeetingRecordingsSaved(() => void load()), [load]);
  useEffect(() => onMemoriesSynced(() => void load()), [load]);

  // One week of meetings around the focused day.
  const focusDate = useMemo(() => parseDayKey(focusKey), [focusKey]);
  const week = useMemo(() => weekDays(focusDate), [focusDate]);
  const weekStart = week[0]?.key;
  const loadMeetings = useCallback(async () => {
    if (!calendarConnected || !week.length) {
      setMeetings(null);
      return;
    }
    const request = ++meetingRequest.current;
    setMeetingsError(null);
    try {
      const from = week[0]!.date;
      const to = addDays(week[week.length - 1]!.date, 1);
      const [list] = await Promise.all([listGoogleMeetings({ from, to }), refreshImported()]);
      if (request === meetingRequest.current) setMeetings(list);
    } catch (cause) {
      if (request === meetingRequest.current) {
        setMeetings([]);
        setMeetingsError(cause instanceof Error ? cause.message : "Couldn't load meetings.");
      }
    }
    // weekStart identifies the week; `week` itself is a new array every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendarConnected, weekStart, refreshImported]);
  useFocusEffect(useCallback(() => { void loadMeetings(); }, [loadMeetings]));

  const byDay = useMemo(() => groupByStartDay(meetings ?? []), [meetings]);
  const markers = useMemo(() => {
    const result: Record<string, DayMarker> = {};
    for (const [key, list] of byDay) {
      result[key] = list.some((m) => m.transcriptStatus === "available" && !importedIds[m.eventId]) ? "ready" : "meeting";
    }
    return result;
  }, [byDay, importedIds]);

  const dayMeetings = byDay.get(focusKey) ?? [];
  const now = Date.now();
  const earlier = focusKey === todayKey ? dayMeetings.filter((m) => Date.parse(m.end) <= now) : [];
  const later = focusKey === todayKey ? dayMeetings.filter((m) => Date.parse(m.end) > now) : dayMeetings;


  const openMeeting = (meeting: GoogleMeeting) => {
    // Desktop: opens beside the timeline; phone: the full page as before.
    if (!meetingPanel.open(meeting.eventId)) router.push(`/meeting/${encodeURIComponent(meeting.eventId)}` as never);
  };
  const nothingYet = loaded && memoryCount === 0 && processingCount === 0 && promises.length === 0 && !dayMeetings.length;
  // Phone: short form, so it stays on one line beside the tokens and avatar.
  const dateLine = new Date().toLocaleDateString(undefined, desktop
    ? { weekday: "long", day: "numeric", month: "long" }
    : { weekday: "short", day: "numeric", month: "short" });

  return (
    <WithMeetingPanel>
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + (desktop ? spacing.xl : spacing.md), paddingBottom: clearance + spacing.lg }]}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} onRefresh={() => { setRefreshing(true); void load(); void loadMeetings(); }} />}
    >
      <View style={styles.header}>
        <View style={styles.flex}>
          {/* The date opens the full calendar; keeps the header to title, tokens and profile. */}
          {authStatus !== "unavailable" ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${dateLine}. Open calendar`}
              hitSlop={8}
              onPress={() => router.push("/calendar" as never)}
              style={({ pressed }) => [styles.dateLink, pressed && { opacity: 0.6 }]}
            >
              <Text numberOfLines={1} style={[styles.caption, { color: colors.muted }]}>{dateLine}</Text>
              <Ionicons name="chevron-forward" size={13} color={colors.muted} />
            </Pressable>
          ) : (
            <Text numberOfLines={1} style={[styles.caption, { color: colors.muted }]}>{dateLine}</Text>
          )}
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>Today</Text>
        </View>
        {desktop ? null : <TokenChip />}
        {desktop ? null : (
          <View style={styles.avatarWrap}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open settings"
              // No slop below: the plan tag sits there and takes those taps.
              hitSlop={{ top: 8, left: 8, right: 8, bottom: 0 }}
              onPress={() => router.push("/account")}
              style={({ pressed }) => [styles.avatar, { backgroundColor: colors.accentSoft }, pressed && { opacity: 0.7 }]}
            >
              {initial
                ? <Text style={[styles.avatarText, { color: colors.accent }]}>{initial}</Text>
                : <Ionicons name="person-outline" size={18} color={colors.accent} />}
            </Pressable>
            <PlanTag />
          </View>
        )}
      </View>

      {calendarConnected ? (
        <View style={styles.week}>
          <WeekStrip
            days={week}
            selectedKey={focusKey}
            todayKey={todayKey}
            markers={markers}
            onSelect={(day) => { void Haptics.selectionAsync(); setFocusKey(day.key); setShowEarlier(false); }}
            onShiftWeek={(delta) => setFocusKey(dayKey(addDays(focusDate, delta * 7)))}
          />
        </View>
      ) : null}

      {/* Phone: bots you sent, live, with Pause / Resume / Leave (desktop shows this on Record). */}
      {desktop ? null : <BotSessionsPanel />}

      {reviewCount > 0 && firstReviewId ? (
        <LinkRow
          icon="file-tray-outline"
          title={`${reviewCount} ${reviewCount === 1 ? "item" : "items"} to review`}
          detail="Keep or discard what was found"
          tint={colors.accent}
          onPress={() => router.push(`/review/${firstReviewId}` as never)}
        />
      ) : null}
      {processingCount > 0 ? (
        <LinkRow
          icon="hourglass-outline"
          title={`${processingCount} ${processingCount === 1 ? "recording" : "recordings"} processing`}
          onPress={() => router.push("/pending")}
        />
      ) : null}
      {lowBalance ? (
        <LinkRow icon="wallet-outline" title="Tokens are running low" detail="Top up to keep recording" tint={colors.danger} onPress={() => router.push("/wallet" as never)} />
      ) : null}

      <View style={styles.sectionRow}>
        <Text style={[styles.section, styles.flex, { color: colors.muted }]}>
          {calendarConnected ? `Meetings · ${dayHeading(focusKey, todayKey)}` : "Meetings"}
        </Text>
        {/* A meeting that isn't in the calendar: paste its link and send the bot. */}
        <Pressable accessibilityRole="button" accessibilityLabel="Send bot to a meeting that isn't in your calendar" hitSlop={8} onPress={() => useDesktopUi.getState().setBot(true)}>
          <Text style={[styles.textButton, { color: colors.accent }]}>+ Add a meeting link</Text>
        </Pressable>
      </View>
      {!calendarConnected ? (
        authStatus === "unavailable" ? (
          <Text style={[styles.empty, { color: colors.muted }]}>Calendar isn't available in this build.</Text>
        ) : (
          <LinkRow
            icon="calendar-outline"
            title={calendarStatus === "expired" ? "Reconnect Google Calendar" : "Connect Google Calendar"}
            detail="See your meetings here and prepare for them"
            onPress={() => router.push("/calendar" as never)}
          />
        )
      ) : meetings === null ? (
        <Text style={[styles.empty, { color: colors.muted }]}>Loading meetings…</Text>
      ) : meetingsError ? (
        <Text style={[styles.empty, { color: colors.danger }]}>Couldn't load meetings. Pull down to try again.</Text>
      ) : dayMeetings.length === 0 ? (
        <Text style={[styles.empty, { color: colors.muted }]}>No meetings {focusKey === todayKey ? "today" : "this day"}.</Text>
      ) : (
        <View>
          {earlier.length ? (
            showEarlier ? earlier.map((m) => <MeetingRow key={m.eventId} meeting={m} onPress={() => openMeeting(m)} />) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowEarlier(true)}
                style={({ pressed }) => [styles.row, { borderBottomColor: colors.line }, pressed && { backgroundColor: colors.surfaceMuted }]}
              >
                <Ionicons name="time-outline" size={20} color={colors.muted} style={styles.rowIcon} />
                <Text style={[styles.rowTitle, styles.flex, { color: colors.muted }]}>
                  {earlier.length} earlier {earlier.length === 1 ? "meeting" : "meetings"}
                </Text>
                <Ionicons name="chevron-down-outline" size={18} color={colors.faint} />
              </Pressable>
            )
          ) : null}
          {later.map((m) => <MeetingRow key={m.eventId} meeting={m} onPress={() => openMeeting(m)} />)}
        </View>
      )}

      <View style={styles.sectionRow}>
        <Text style={[styles.section, styles.flex, { color: colors.muted }]}>Promises</Text>
        {openCount > PROMISE_LIMIT ? (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push("/commitments" as never)}>
            <Text style={[styles.textButton, { color: colors.accent }]}>See all {openCount}</Text>
          </Pressable>
        ) : null}
      </View>
      {promises.length ? (
        promises.map((item) => (
          <PromiseRow
            key={item.id}
            item={item}
            done={promiseDone.isDone(item.id)}
            onPress={() => router.push(`/conversation/${item.conversationId}`)}
            onToggle={() => void promiseDone.complete(item.id, item.status)}
            onUndo={() => void promiseDone.undo(item.id)}
            onRemind={() => setReminderFor({ id: item.id, text: item.text, remindAt: item.remindAt })}
          />
        ))
      ) : (
        <Text style={[styles.empty, { color: colors.muted }]}>Nothing owed right now.</Text>
      )}

      {nothingYet ? (
        <View style={styles.start}>
          <Text style={[styles.startText, { color: colors.ink }]}>Record a conversation and its promises show up here.</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/record")}
            style={({ pressed }) => [styles.primary, { backgroundColor: pressed ? colors.accentPressed : colors.accent }]}
          >
            <Text style={[styles.primaryText, { color: colors.onAccent }]}>Record</Text>
          </Pressable>
        </View>
      ) : null}
    </ScrollView>
    <ReminderSheet target={reminderFor} onClose={() => setReminderFor(null)} onSaved={() => void load()} />
    </WithMeetingPanel>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20 },
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.md },
  caption: { fontSize: 14, lineHeight: 20 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: "600" },
  avatarWrap: { position: "relative" },
  dateLink: { flexDirection: "row", alignItems: "center", gap: 2, alignSelf: "flex-start" },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 17, fontWeight: "600" },
  week: { marginBottom: spacing.sm, marginHorizontal: -4 },
  sectionRow: { flexDirection: "row", alignItems: "center" },
  section: { fontSize: 12, lineHeight: 16, fontWeight: "500", marginTop: spacing.lg, marginBottom: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", minHeight: 56, paddingVertical: spacing.sm, gap: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  rowIcon: { width: 24, textAlign: "center" },
  rowBody: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, lineHeight: 22, fontWeight: "500" },
  doneText: { textDecorationLine: "line-through" },
  rowMeta: { fontSize: 14, lineHeight: 20 },
  empty: { fontSize: 14, lineHeight: 20, paddingVertical: spacing.sm },
  textButton: { fontSize: 14, fontWeight: "500", marginTop: spacing.lg, marginBottom: spacing.xs },
  start: { marginTop: spacing.xl, gap: spacing.md },
  startText: { fontSize: 16, lineHeight: 24 },
  primary: { height: 52, borderRadius: radii.sm, alignItems: "center", justifyContent: "center" },
  primaryText: { fontSize: 16, fontWeight: "500" },
});
