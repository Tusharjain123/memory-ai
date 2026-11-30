import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { ActivityIndicator, Animated, Pressable, StyleSheet, View, type PressableProps } from "react-native";
import { Text } from "./Text";
import { radii, shadows, spacing, type AppColors, typeScale, useAppTheme } from "../theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

export function PrivacyPill({ compact = false }: { compact?: boolean }) {
  const { colors } = useAppTheme();
  return (
    <View
      style={styles.privacyPill}
      accessibilityLabel="Stored on this device"
    >
      <Ionicons name="lock-closed-outline" size={compact ? 14 : 16} color={colors.muted} />
      <Text style={[styles.privacyText, { color: colors.muted }]}>
        {compact ? "On this device" : "Stored on this device"}
      </Text>
    </View>
  );
}

export function SectionHeader({
  title,
  action,
  onAction,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.sectionHeader}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.ink }]}>
        {title}
      </Text>
      {action && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action}
          hitSlop={10}
          onPress={onAction}
          style={({ pressed }) => [styles.headerAction, pressed && { opacity: 0.55 }]}
        >
          <Text style={[styles.headerActionText, { color: colors.accent }]}>{action}</Text>
          <Ionicons name="chevron-forward-outline" size={15} color={colors.accent} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function IconButton({
  icon,
  label,
  ...props
}: PressableProps & { icon: IconName; label: string }) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      {...props}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      style={({ pressed }) => [
        styles.iconButton,
        { backgroundColor: colors.surfaceElevated },
        pressed && { opacity: 0.62, transform: [{ scale: 0.96 }] },
      ]}
    >
      <Ionicons name={icon} size={21} color={colors.ink} />
    </Pressable>
  );
}

export function AvatarStack({ names, max = 3 }: { names: string[]; max?: number }) {
  const { colors } = useAppTheme();
  const visible = names.slice(0, max);
  return (
    <View style={styles.avatarStack} accessibilityLabel={names.length ? `People: ${names.join(", ")}` : "No named people"}>
      {visible.map((name, index) => (
        <View
          key={`${name}:${index}`}
          style={[
            styles.avatar,
            {
              backgroundColor: index % 2 ? colors.accentSoft : colors.sageSoft,
              borderColor: colors.surface,
              marginLeft: index ? -7 : 0,
            },
          ]}
        >
          <Text style={[styles.avatarText, { color: index % 2 ? colors.accent : colors.sage }]}>
            {name.trim().slice(0, 1).toUpperCase()}
          </Text>
        </View>
      ))}
      {names.length > max ? (
        <Text style={[styles.avatarMore, { color: colors.muted }]}>+{names.length - max}</Text>
      ) : null}
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
  onAction,
}: {
  icon: IconName;
  title: string;
  body: string;
  action?: string;
  onAction?: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.emptyState}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.accentSoft }]}>
        <Ionicons name={icon} size={30} color={colors.accent} />
        <View style={[styles.emptyLock, { backgroundColor: colors.sageSoft, borderColor: colors.background }]}>
          <Ionicons name="lock-closed-outline" size={10} color={colors.sage} />
        </View>
      </View>
      <Text accessibilityRole="header" style={[styles.emptyTitle, { color: colors.ink }]}>{title}</Text>
      <Text style={[styles.emptyBody, { color: colors.muted }]}>{body}</Text>
      {action && onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={({ pressed }) => [
            styles.emptyAction,
            { backgroundColor: colors.accent },
            pressed && { opacity: 0.78, transform: [{ scale: 0.98 }] },
          ]}
        >
          <Ionicons name="mic-outline" size={18} color={colors.onAccent} />
          <Text style={[styles.emptyActionText, { color: colors.onAccent }]}>{action}</Text>
        </Pressable>
      ) : null}
      <PrivacyPill compact />
    </View>
  );
}

export function InlineState({
  icon,
  title,
  body,
  loading = false,
}: {
  icon: IconName;
  title: string;
  body?: string;
  loading?: boolean;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.inlineState}>
      {loading ? (
        <ActivityIndicator color={colors.accent} />
      ) : (
        <Ionicons name={icon} size={20} color={colors.sage} />
      )}
      <View style={styles.inlineCopy}>
        <Text style={[styles.inlineTitle, { color: colors.ink }]}>{title}</Text>
        {body ? <Text style={[styles.inlineBody, { color: colors.muted }]}>{body}</Text> : null}
      </View>
    </View>
  );
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  const { colors, isDark } = useAppTheme();
  // The selected segment must stand out from the track in both themes. In dark
  // mode the raised surface equals the track colour, so use the page colour
  // there (darker than the track), with a hairline edge.
  const selectedBackground = isDark ? colors.background : colors.surfaceElevated;
  return (
    <View accessibilityRole="tablist" style={[styles.segmented, { backgroundColor: colors.surfaceMuted }]}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.segment,
              selected && [styles.segmentSelected, { backgroundColor: selectedBackground, borderColor: colors.line }],
              !selected && hovered && { backgroundColor: colors.line },
              pressed && { opacity: 0.65 },
            ]}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.9}
              style={[styles.segmentText, { color: selected ? colors.ink : colors.muted }]}
            >
              {option.label}
            </Text>
            {/* The rust thread under the active tab, as in the desktop sidebar. */}
            {selected ? <View style={[styles.segmentThread, { backgroundColor: colors.accent }]} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function SoftCard({ children }: { children: ReactNode }) {
  const { colors, isDark } = useAppTheme();
  return (
    <View
      style={[
        styles.softCard,
        { backgroundColor: colors.surface },
        !isDark && shadows.card,
      ]}
    >
      {children}
    </View>
  );
}

export function MemoryListSkeleton({ rows = 2 }: { rows?: number }) {
  const { colors } = useAppTheme();
  const opacity = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.85, duration: 650, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.45, duration: 650, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [opacity]);

  return (
    <View accessibilityLabel="Loading memories" accessibilityRole="progressbar" style={styles.skeletonList}>
      {Array.from({ length: rows }, (_, index) => (
        <Animated.View key={index} style={[styles.skeletonCard, { backgroundColor: colors.surface, opacity }]}>
          <View style={[styles.skeletonShort, { backgroundColor: colors.surfaceMuted }]} />
          <View style={[styles.skeletonTitle, { backgroundColor: colors.surfaceMuted }]} />
          <View style={[styles.skeletonLine, { backgroundColor: colors.surfaceMuted }]} />
          <View style={[styles.skeletonLineLast, { backgroundColor: colors.surfaceMuted }]} />
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  privacyPill: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28 },
  privacyText: { fontSize: typeScale.caption, fontWeight: "600" },
  sectionHeader: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.xxl, marginBottom: spacing.sm },
  sectionTitle: { fontSize: typeScale.title3, fontWeight: "700", letterSpacing: -0.3 },
  headerAction: { minHeight: 44, flexDirection: "row", alignItems: "center", paddingLeft: spacing.md },
  headerActionText: { fontSize: 14, fontWeight: "700" },
  iconButton: { width: 46, height: 46, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  avatarStack: { flexDirection: "row", alignItems: "center", minHeight: 28 },
  avatar: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 11, fontWeight: "800" },
  avatarMore: { marginLeft: 6, fontSize: typeScale.caption, fontWeight: "700" },
  emptyState: { alignItems: "center", paddingHorizontal: spacing.xl, paddingVertical: spacing.xxxl },
  emptyIcon: { width: 76, height: 76, borderRadius: 26, alignItems: "center", justifyContent: "center", marginBottom: spacing.xl },
  emptyLock: { position: "absolute", right: -4, bottom: -4, width: 25, height: 25, borderRadius: 13, borderWidth: 3, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: typeScale.title2, fontWeight: "700", textAlign: "center", letterSpacing: -0.5 },
  emptyBody: { maxWidth: 300, fontSize: typeScale.body, lineHeight: 22, textAlign: "center", marginTop: spacing.sm, marginBottom: spacing.xl },
  emptyAction: { minHeight: 54, borderRadius: radii.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, paddingHorizontal: spacing.xl, marginBottom: spacing.md },
  emptyActionText: { fontSize: typeScale.bodyLarge, fontWeight: "700" },
  inlineState: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.md },
  inlineCopy: { flex: 1 },
  inlineTitle: { fontSize: typeScale.body, fontWeight: "700" },
  inlineBody: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  segmented: { flexDirection: "row", borderRadius: radii.md, padding: 4, gap: 3 },
  // Every segment has the hairline edge (transparent when unselected) so selecting one never shifts the layout.
  segment: { flex: 1, minHeight: 42, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: "transparent" },
  segmentSelected: { ...shadows.card },
  segmentThread: { position: "absolute", bottom: 5, width: 18, height: 2, borderRadius: 1 },
  // Monospace is wide: 12 px keeps "Transcript" whole in a four-way control on a phone.
  segmentText: { fontSize: 12, fontWeight: "600", letterSpacing: -0.2 },
  softCard: { borderRadius: radii.lg, padding: spacing.lg },
  skeletonList: { gap: spacing.md },
  skeletonCard: { borderRadius: radii.lg, padding: spacing.lg, gap: spacing.sm },
  skeletonShort: { width: "35%", height: 11, borderRadius: radii.sm },
  skeletonTitle: { width: "72%", height: 20, borderRadius: 7, marginTop: spacing.xs },
  skeletonLine: { width: "100%", height: 13, borderRadius: 6 },
  skeletonLineLast: { width: "58%", height: 13, borderRadius: 6 },
});
