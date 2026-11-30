import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { fonts, radii, spacing, useAppTheme } from "../../theme";
import { ReweaveMark } from "../brand/ReweaveMark";
import { floatStyle, SceneGlow, useLoop, useReduceMotion } from "../illustrations/motion";
import { Text } from "../Text";
import { STORY_LEAVES, type StoryLeaf, type Tone } from "./story";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Scene size: fills the column up to a comfortable width. */
export const SCENE_W = 344;
export const SCENE_H = 260;
const LEAF_W = 168;
const LEAF_H = 74;

function useTone() {
  const { colors } = useAppTheme();
  return (tone: Tone) => (tone === "rust" ? colors.accent : tone === "olive" ? colors.sage : colors.ink);
}

function useMotion(): boolean {
  return !useReduceMotion();
}

function tap(): void {
  void Haptics.selectionAsync().catch(() => undefined);
}

/* ---------- Leaf: a conversation card with a leaf glyph ---------- */

/** Small leaf glyph: a pointed leaf with a centre vein. */
function LeafGlyph({ color, size = 22 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 20 C4 10 10 4 20 4 C20 14 14 20 4 20 Z" fill={color} opacity={0.18} stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
      <Path d="M4.5 19.5 C9 15 13 11 17 7" stroke={color} strokeWidth={1.4} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

export function LeafCard({
  leaf,
  woven = false,
  showLine = true,
  dim = false,
  wide = false,
}: {
  leaf: StoryLeaf;
  woven?: boolean;
  showLine?: boolean;
  dim?: boolean;
  /** Full width of the woven column, so the quote sits on one line. */
  wide?: boolean;
}) {
  const { colors, isDark } = useAppTheme();
  const tone = useTone()(leaf.tone);
  return (
    <View
      style={[
        styles.leaf,
        wide && { width: SCENE_W - COLUMN_X, minHeight: 56 },
        {
          backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
          borderColor: woven ? tone : colors.line,
          opacity: dim ? 0.6 : 1,
        },
      ]}
    >
      <View style={styles.leafHead}>
        <LeafGlyph color={tone} size={16} />
        <Text numberOfLines={1} style={[styles.leafWho, { color: colors.ink }]}>{leaf.who}</Text>
        <Text numberOfLines={1} style={[styles.leafWhere, { color: tone }]}>· {leaf.where}</Text>
        {woven ? <Ionicons name="checkmark-circle" size={14} color={tone} style={{ marginLeft: "auto" }} /> : null}
      </View>
      {showLine ? <Text numberOfLines={2} style={[styles.leafLine, { color: colors.muted }]}>{leaf.line}</Text> : null}
    </View>
  );
}

/* ---------- Thread: an SVG path that draws itself ---------- */

function DrawnThread({
  d,
  color,
  drawn,
  width = 2.4,
  dashed = false,
  length = 700,
}: {
  d: string;
  color: string;
  /** 0 = hidden, 1 = fully drawn. */
  drawn: Animated.Value | number;
  width?: number;
  dashed?: boolean;
  length?: number;
}) {
  if (dashed || typeof drawn === "number") {
    return <Path d={d} stroke={color} strokeWidth={width} fill="none" strokeLinecap="round" {...(dashed ? { strokeDasharray: "2 7" } : {})} opacity={typeof drawn === "number" ? drawn : 1} />;
  }
  return (
    <AnimatedPath
      d={d}
      stroke={color}
      strokeWidth={width}
      fill="none"
      strokeLinecap="round"
      strokeDasharray={`${length} ${length}`}
      strokeDashoffset={drawn.interpolate({ inputRange: [0, 1], outputRange: [length, 0] })}
    />
  );
}

function useDraw(delay = 0, duration = 900, enabled = true): Animated.Value {
  const value = useRef(new Animated.Value(enabled ? 0 : 1)).current;
  useEffect(() => {
    if (!enabled) {
      value.setValue(1);
      return undefined;
    }
    const animation = Animated.sequence([
      Animated.delay(delay),
      Animated.timing(value, { toValue: 1, duration, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [delay, duration, enabled, value]);
  return value;
}

/** Wobble on tap (rotation spring). */
function useWobble() {
  const value = useRef(new Animated.Value(0)).current;
  const run = () => {
    value.setValue(0);
    Animated.sequence([
      Animated.timing(value, { toValue: 1, duration: 90, useNativeDriver: true }),
      Animated.timing(value, { toValue: -1, duration: 120, useNativeDriver: true }),
      Animated.spring(value, { toValue: 0, friction: 3, tension: 120, useNativeDriver: true }),
    ]).start();
  };
  const style = { transform: [{ rotate: value.interpolate({ inputRange: [-1, 1], outputRange: ["-5deg", "5deg"] }) }] };
  return { run, style };
}

function Stage({ children, glow }: { children: React.ReactNode; glow?: string }) {
  return (
    <View style={styles.stage}>
      <SceneGlow size={SCENE_H * 1.25} {...(glow ? { color: glow } : {})} />
      {children}
    </View>
  );
}

/* ---------- Chapter 1: leaves, each trailing a loose thread ---------- */

const FLOAT_SPOTS = [
  { x: 0, y: 4, tilt: "-4deg" },
  { x: 176, y: 44, tilt: "3deg" },
  { x: 40, y: 150, tilt: "-2deg" },
];

export function LeavesScene() {
  const motion = useMotion();
  const toneOf = useTone();
  const loops = [useLoop(3600, motion, 0.3), useLoop(4200, motion, 0.7), useLoop(3900, motion, 0.5)];
  const draws = [useDraw(250, 900, motion), useDraw(550, 900, motion), useDraw(850, 900, motion)];
  const [open, setOpen] = useState<string | null>(null);
  const wobbles = [useWobble(), useWobble(), useWobble()];

  return (
    <Stage>
      <Svg width={SCENE_W} height={SCENE_H} style={StyleSheet.absoluteFill} pointerEvents="none">
        {STORY_LEAVES.map((leaf, i) => {
          const spot = FLOAT_SPOTS[i]!;
          const x = spot.x + LEAF_W / 2;
          const y = spot.y + LEAF_H;
          // The bottom leaf's thread trails off to the side so it stays in frame.
          const d = i === 2
            ? `M${spot.x + LEAF_W} ${spot.y + LEAF_H / 2} C${spot.x + LEAF_W + 24} ${spot.y + 20}, ${spot.x + LEAF_W + 40} ${spot.y + 70}, ${spot.x + LEAF_W + 70} ${spot.y + 52} S${spot.x + LEAF_W + 100} ${spot.y + 30}, ${spot.x + LEAF_W + 118} ${spot.y + 64}`
            : `M${x} ${y} C${x + 18} ${y + 18}, ${x - 24} ${y + 26}, ${x - 6} ${y + 42} S${x + 18} ${y + 56}, ${x + 6} ${y + 68}`;
          return <DrawnThread key={leaf.id} d={d} color={toneOf(leaf.tone)} drawn={draws[i]!} length={200} />;
        })}
      </Svg>
      {STORY_LEAVES.map((leaf, i) => {
        const spot = FLOAT_SPOTS[i]!;
        return (
          <Animated.View key={leaf.id} style={[styles.abs, { left: spot.x, top: spot.y }, floatStyle(loops[i]!, 5)]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${leaf.who}, ${leaf.where}: ${leaf.line}`}
              onPress={() => { tap(); wobbles[i]!.run(); setOpen(leaf.id); }}
            >
              <Animated.View style={[{ transform: [{ rotate: spot.tilt }] }, wobbles[i]!.style]}>
                <LeafCard leaf={leaf} woven={open === leaf.id} />
              </Animated.View>
            </Pressable>
          </Animated.View>
        );
      })}
    </Stage>
  );
}

/* ---------- The weave: scattered leaves become one story ---------- */

/** Loose: scattered and tilted under the question. Woven: one column on a single thread. */
const LOOSE = [
  { x: 2, y: 74, tilt: -7 },
  { x: SCENE_W - LEAF_W - 2, y: 98, tilt: 6 },
  { x: 70, y: 176, tilt: -3 },
];
const COLUMN_X = 58;
const WOVEN_Y = (i: number) => 64 + i * 64;
const THREAD_X = COLUMN_X - 22;
/** Vertical middle of a woven (one-line) card. */
const WOVEN_MID = 28;
const QUESTION_H = 38;

/**
 * Before: a question and three scattered conversations, each with a loose
 * thread. `woven` slides them into one line, and a single thread runs from
 * the question through every conversation it came from.
 */
export function WeaveScene({ woven }: { woven: boolean }) {
  const { colors, isDark } = useAppTheme();
  const motion = useMotion();
  const toneOf = useTone();
  const settle = useRef(new Animated.Value(woven ? 1 : 0)).current;
  const thread = useRef(new Animated.Value(woven ? 1 : 0)).current;
  const bob = useLoop(3800, motion && !woven, 0.5);

  useEffect(() => {
    if (!woven) return;
    Animated.sequence([
      Animated.timing(settle, { toValue: 1, duration: motion ? 700 : 1, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }),
      Animated.timing(thread, { toValue: 1, duration: motion ? 900 : 1, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
    ]).start();
  }, [motion, settle, thread, woven]);

  const lastY = WOVEN_Y(2) + WOVEN_MID;
  // From under the question, down the left edge, past a knot on each leaf.
  const spine = `M${SCENE_W / 2} ${QUESTION_H} C${SCENE_W / 2} ${QUESTION_H + 18}, ${THREAD_X} ${QUESTION_H + 4}, ${THREAD_X} ${WOVEN_Y(0) + 8} L${THREAD_X} ${lastY}`;

  return (
    <Stage>
      {/* The question everything answers to. */}
      <View style={[styles.abs, { left: 0, right: 0, top: 0, alignItems: "center" }]}>
        <View style={[styles.question, { backgroundColor: isDark ? colors.surfaceElevated : colors.surface, borderColor: woven ? colors.accent : colors.line }]}>
          <Ionicons name="search-outline" size={14} color={colors.accent} />
          <Text style={[styles.questionText, { color: colors.ink }]}>What did I promise Priya?</Text>
        </View>
      </View>

      <Svg width={SCENE_W} height={SCENE_H} style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* Loose threads: hang off each scattered leaf, gone once woven. */}
        {STORY_LEAVES.map((leaf, i) => {
          const spot = LOOSE[i]!;
          const x = spot.x + LEAF_W / 2;
          const y = spot.y + LEAF_H - 2;
          return (
            <AnimatedPath
              key={leaf.id}
              d={`M${x} ${y} c10 10, -12 16, -2 26 s10 12, 2 20`}
              stroke={toneOf(leaf.tone)}
              strokeWidth={2}
              strokeDasharray="3 5"
              strokeLinecap="round"
              fill="none"
              opacity={settle.interpolate({ inputRange: [0, 0.4], outputRange: [0.9, 0], extrapolate: "clamp" })}
            />
          );
        })}
        <DrawnThread d={spine} color={colors.accent} drawn={thread} width={3} length={320} />
        {/* A short stitch ties each knot to its conversation. */}
        {STORY_LEAVES.map((leaf, i) => (
          <AnimatedPath
            key={`stitch-${leaf.id}`}
            d={`M${THREAD_X} ${WOVEN_Y(i) + WOVEN_MID} L${COLUMN_X} ${WOVEN_Y(i) + WOVEN_MID}`}
            stroke={toneOf(leaf.tone)}
            strokeWidth={2}
            fill="none"
            opacity={thread.interpolate({ inputRange: [i / 3, (i + 1) / 3], outputRange: [0, 1], extrapolate: "clamp" })}
          />
        ))}
        {STORY_LEAVES.map((leaf, i) => (
          <AnimatedCircle
            key={`knot-${leaf.id}`}
            cx={THREAD_X}
            cy={WOVEN_Y(i) + WOVEN_MID}
            r={5}
            fill={toneOf(leaf.tone)}
            opacity={thread.interpolate({ inputRange: [i / 3, (i + 1) / 3], outputRange: [0, 1], extrapolate: "clamp" })}
          />
        ))}
      </Svg>

      {STORY_LEAVES.map((leaf, i) => {
        const from = LOOSE[i]!;
        return (
          <Animated.View
            key={leaf.id}
            style={[
              styles.abs,
              {
                left: settle.interpolate({ inputRange: [0, 1], outputRange: [from.x, COLUMN_X] }),
                top: settle.interpolate({ inputRange: [0, 1], outputRange: [from.y, WOVEN_Y(i)] }),
                transform: [{ rotate: settle.interpolate({ inputRange: [0, 1], outputRange: [`${from.tilt}deg`, "0deg"] }) }],
              },
            ]}
          >
            {/* The bob runs on the native driver, so it gets its own view:
                one node can't mix native and JS-driven animations. */}
            <Animated.View style={woven ? undefined : floatStyle(bob, i % 2 ? 3 : -3)}>
              <LeafCard leaf={leaf} woven={woven} wide={woven} />
            </Animated.View>
          </Animated.View>
        );
      })}
    </Stage>
  );
}

/** The answer card that appears once everything is woven (mirrors the site's Ask preview). */
export function WovenAnswer({ answer, sources }: { answer: string; sources: string }) {
  const { colors, isDark } = useAppTheme();
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(enter, { toValue: 1, friction: 6, tension: 70, useNativeDriver: true }).start();
  }, [enter]);
  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      style={[
        styles.answer,
        { backgroundColor: isDark ? colors.surfaceElevated : colors.surface, borderColor: colors.accent },
        { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] },
      ]}
    >
      <Text style={[styles.answerA, { color: colors.ink }]}>{answer}</Text>
      <View style={styles.answerFoot}>
        <Svg width={34} height={10}>
          <Path d="M1 5 C8 -1, 12 11, 18 5 S28 -1, 33 5" stroke={colors.accent} strokeWidth={2} fill="none" strokeLinecap="round" />
        </Svg>
        <Text style={[styles.answerSrc, { color: colors.accent }]}>{sources}</Text>
      </View>
    </Animated.View>
  );
}

/* ---------- Chapter 4: the loom (a device holding woven threads) ---------- */

export function LoomScene() {
  const { colors, isDark } = useAppTheme();
  const motion = useMotion();
  const bob = useLoop(4200, motion, 0.5);
  const draws = [useDraw(200, 1100, motion), useDraw(450, 1100, motion), useDraw(700, 1100, motion)];
  const rows = [
    { y: 72, color: colors.accent },
    { y: 104, color: colors.sage },
    { y: 136, color: colors.ink },
  ];
  return (
    <Stage>
      <Animated.View style={[styles.abs, styles.center, floatStyle(bob, 5)]}>
        <Svg width={200} height={220} viewBox="0 0 200 220">
          <Rect x={40} y={16} width={120} height={196} rx={22} fill={isDark ? colors.surfaceElevated : colors.surface} stroke={colors.line} strokeWidth={2} />
          <Rect x={84} y={26} width={32} height={6} rx={3} fill={colors.line} />
          {/* warp threads */}
          {[64, 84, 104, 124, 144].map((x) => (
            <Path key={x} d={`M${x} 52 L${x} 160`} stroke={colors.line} strokeWidth={1.4} />
          ))}
          {/* weft threads weaving over and under */}
          {rows.map((row, i) => (
            <DrawnThread
              key={row.y}
              d={`M52 ${row.y} C62 ${row.y - 8}, 70 ${row.y + 8}, 84 ${row.y} S104 ${row.y - 8}, 114 ${row.y} S134 ${row.y + 8}, 148 ${row.y}`}
              color={row.color}
              drawn={draws[i]!}
              width={3}
              length={140}
            />
          ))}
          {/* lock knot */}
          <Circle cx={100} cy={184} r={13} fill={colors.accentSoft} stroke={colors.accent} strokeWidth={1.6} />
          <Path d="M95 183 v-4 a5 5 0 0 1 10 0 v4" stroke={colors.accent} strokeWidth={1.8} fill="none" />
          <Rect x={93} y={183} width={14} height={9} rx={2} fill={colors.accent} />
        </Svg>
      </Animated.View>
    </Stage>
  );
}

/* ---------- Chapter 5: sign in (the mark, circled by a thread) ---------- */

export function SignInScene({ signedIn }: { signedIn: boolean }) {
  const { colors, isDark } = useAppTheme();
  const motion = useMotion();
  const turn = useRef(new Animated.Value(0)).current;
  const draw = useDraw(150, 1200, motion);
  useEffect(() => {
    if (!motion) return undefined;
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 16000, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [motion, turn]);
  const ring = "M100 18 C150 18 182 50 182 100 C182 150 150 182 100 182 C50 182 18 150 18 100 C18 50 50 18 100 18";
  return (
    <Stage>
      <View style={[styles.abs, styles.center]} pointerEvents="none">
      <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }}>
        <Svg width={200} height={200}>
          <DrawnThread d={ring} color={signedIn ? colors.sage : colors.accent} drawn={draw} width={2.4} length={520} />
          <Circle cx={100} cy={18} r={5} fill={colors.accent} />
          <Circle cx={182} cy={100} r={4} fill={colors.sage} />
          <Circle cx={30} cy={140} r={3.5} fill={colors.ink} />
        </Svg>
      </Animated.View>
      </View>
      <View style={[styles.abs, styles.center]}>
        <ReweaveMark size={84} />
      </View>
      <View style={[styles.abs, { left: 0, right: 0, bottom: 2, alignItems: "center" }]}>
        <View style={[styles.badge, { backgroundColor: isDark ? colors.surfaceElevated : colors.surface, borderColor: colors.line }]}>
          <Ionicons name={signedIn ? "checkmark-circle" : "sparkles-outline"} size={14} color={signedIn ? colors.sage : colors.accent} />
          <Text style={[styles.badgeText, { color: colors.ink }]}>{signedIn ? "Signed in" : "New accounts: 5,000 free tokens"}</Text>
        </View>
      </View>
    </Stage>
  );
}

/* ---------- Chapter 6: the name, stitched onto a leaf ---------- */

export function NameLeaf({ name }: { name: string }) {
  const { colors, isDark } = useAppTheme();
  const motion = useMotion();
  const bob = useLoop(4000, motion, 0.5);
  const first = name.trim().split(/\s+/)[0] ?? "";
  const stitch = Math.min(220, 40 + first.length * 16);
  return (
    <Stage>
      <Animated.View style={[styles.nameLeaf, { backgroundColor: isDark ? colors.surfaceElevated : colors.surface, borderColor: colors.line }, floatStyle(bob, 4)]}>
        <View style={styles.leafHead}>
          <LeafGlyph color={colors.accent} size={18} />
          <Text style={[styles.leafWhere, { color: colors.muted }]}>Woven by</Text>
        </View>
        <Text numberOfLines={1} style={[styles.nameText, { color: first ? colors.ink : colors.faint }]}>
          {first || "your name"}
        </Text>
        <Svg width={stitch} height={8}>
          <Path d={`M2 4 L${stitch - 2} 4`} stroke={colors.accent} strokeWidth={2} strokeDasharray="7 5" strokeLinecap="round" />
        </Svg>
        <Text style={[styles.leafLine, { color: colors.muted, marginTop: spacing.xs }]}>
          {first ? `“${first} promised Priya the deck by Friday.”` : "“… promised Priya the deck by Friday.”"}
        </Text>
      </Animated.View>
    </Stage>
  );
}

/* ---------- Finale: thread confetti around the mark ---------- */

const SNIPPETS = Array.from({ length: 14 }, (_, i) => ({
  x: (i * 53) % (SCENE_W - 30),
  delay: (i * 230) % 1800,
  tone: (["rust", "olive", "ink"] as const)[i % 3]!,
  turn: i % 2 ? "28deg" : "-22deg",
  d: i % 3 === 0 ? "M2 10 C8 0, 14 20, 22 8" : i % 3 === 1 ? "M2 4 C10 14, 16 -2, 24 10" : "M2 12 C6 2, 18 2, 22 12",
}));

function Snippet({ x, delay, color, turn, d, motion }: { x: number; delay: number; color: string; turn: string; d: string; motion: boolean }) {
  const fall = useRef(new Animated.Value(motion ? 0 : 0.5)).current;
  useEffect(() => {
    if (!motion) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(fall, { toValue: 1, duration: 2600, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [delay, fall, motion]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.abs,
        {
          left: x,
          top: 0,
          opacity: fall.interpolate({ inputRange: [0, 0.1, 0.85, 1], outputRange: [0, 1, 1, 0] }),
          transform: [
            { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [-10, SCENE_H - 20] }) },
            { rotate: fall.interpolate({ inputRange: [0, 1], outputRange: ["0deg", turn] }) },
          ],
        },
      ]}
    >
      <Svg width={26} height={22}>
        <Path d={d} stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="round" />
      </Svg>
    </Animated.View>
  );
}

export function FinaleScene() {
  const motion = useMotion();
  const toneOf = useTone();
  const pop = useRef(new Animated.Value(motion ? 0.6 : 1)).current;
  useEffect(() => {
    if (motion) Animated.spring(pop, { toValue: 1, friction: 4, tension: 90, useNativeDriver: true }).start();
  }, [motion, pop]);
  return (
    <Stage>
      {SNIPPETS.map((s, i) => (
        <Snippet key={i} x={s.x} delay={s.delay} color={toneOf(s.tone)} turn={s.turn} d={s.d} motion={motion} />
      ))}
      <Animated.View style={[styles.abs, styles.center, { transform: [{ scale: pop }] }]}>
        <ReweaveMark size={96} />
      </Animated.View>
    </Stage>
  );
}

const styles = StyleSheet.create({
  stage: { width: SCENE_W, height: SCENE_H, alignSelf: "center" },
  abs: { position: "absolute" },
  center: { left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  leaf: {
    width: LEAF_W,
    minHeight: LEAF_H,
    borderWidth: 1.5,
    borderRadius: radii.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
  },
  leafHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  leafWho: { fontSize: 12, fontWeight: "600", flexShrink: 0 },
  leafWhere: { fontSize: 10, flexShrink: 1, minWidth: 0 },
  leafLine: { fontSize: 11, lineHeight: 15 },
  question: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1.5, borderRadius: radii.pill, paddingHorizontal: 14, height: QUESTION_H },
  questionText: { fontSize: 13, fontWeight: "600" },
  answer: { borderWidth: 1.5, borderRadius: radii.md, padding: spacing.md, gap: 6 },
  answerA: { fontSize: 15, lineHeight: 22, fontWeight: "600" },
  answerFoot: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
  answerSrc: { fontSize: 11, fontWeight: "600" },
  badge: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: 12, paddingVertical: 6 },
  badgeText: { fontSize: 11, fontWeight: "600" },
  nameLeaf: { alignSelf: "center", marginTop: 30, width: 270, borderWidth: 1.5, borderRadius: radii.lg, padding: spacing.md, gap: 6 },
  nameText: { fontFamily: fonts.display, fontSize: 30, lineHeight: 38 },
});
