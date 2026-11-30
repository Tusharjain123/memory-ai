import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  Dimensions,
  Easing,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { isDesktop } from "../platform/desktop";
import { radii, shadows, spacing, useAppTheme } from "../theme";
import { SIDEBAR_WIDTH } from "./desktop/desktopUi";

const SCREEN_HEIGHT = Dimensions.get("window").height;
const DISMISS_DISTANCE = 110;
/** Desktop: the sheet becomes a centred dialog this wide (a full-width drawer looks lost on a big window). */
const DESKTOP_WIDTH = 460;

/**
 * Drawer that slides up from the bottom. Drag the handle (or the header) down,
 * tap the backdrop, or press back to close. No native gesture library needed.
 * In the desktop app it is a small centred dialog instead (Esc or a click
 * outside closes it).
 */
export function BottomSheet({
  visible,
  onClose,
  header,
  children,
  maxHeightRatio = 0.72,
  footer,
  selfScrolling = false,
}: {
  visible: boolean;
  onClose: () => void;
  /** Draggable area above the scrollable content. */
  header?: ReactNode;
  children: ReactNode;
  maxHeightRatio?: number;
  /** Stays visible below the content (e.g. the main action), never scrolls away. */
  footer?: ReactNode;
  /** The content brings its own scrolling (e.g. a virtualised list); don't wrap it. */
  selfScrolling?: boolean;
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  // Live window height: the desktop window can be resized after launch.
  const { height: windowHeight } = useWindowDimensions();
  const translateY = useRef(new Animated.Value(SCREEN_HEIGHT)).current;
  const backdrop = useRef(new Animated.Value(0)).current;
  // Keep the Modal mounted while the close animation runs.
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      translateY.setValue(SCREEN_HEIGHT);
      Animated.parallel([
        Animated.timing(backdrop, { toValue: 1, duration: 200, useNativeDriver: true }),
        Animated.spring(translateY, { toValue: 0, damping: 22, stiffness: 220, mass: 0.9, useNativeDriver: true }),
      ]).start();
    } else if (mounted) {
      Animated.parallel([
        Animated.timing(backdrop, { toValue: 0, duration: 180, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: SCREEN_HEIGHT, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      ]).start(() => setMounted(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => gesture.dy > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderMove: (_, gesture) => {
        translateY.setValue(Math.max(0, gesture.dy));
      },
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dy > DISMISS_DISTANCE || gesture.vy > 1.1) {
          onCloseRef.current();
        } else {
          Animated.spring(translateY, { toValue: 0, damping: 20, stiffness: 240, useNativeDriver: true }).start();
        }
      },
    }),
  ).current;

  /* Phone: lift the sheet above the keyboard. A translucent Modal on Android
     doesn't resize for the keyboard (and edge-to-edge apps never do), so a
     focused field at the bottom of the sheet would sit under it. */
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    if (!visible || isDesktop()) return;
    const ios = Platform.OS === "ios";
    // Android (edge-to-edge) reports the keyboard without the navigation bar under it; add it back.
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (event) =>
      setKeyboard(event.endCoordinates.height + (ios ? 0 : insets.bottom)));
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => setKeyboard(0));
    return () => { show.remove(); hide.remove(); setKeyboard(0); };
  }, [visible, insets.bottom]);

  // Desktop: Esc closes the dialog.
  useEffect(() => {
    if (!visible || !isDesktop()) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onCloseRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible]);

  if (!mounted) return null;

  if (isDesktop()) {
    // Slide just a little and fade, like a popover, rather than travelling the full screen height.
    const lift = translateY.interpolate({ inputRange: [0, SCREEN_HEIGHT], outputRange: [0, 24], extrapolate: "clamp" });
    return (
      <Modal transparent visible animationType="none" onRequestClose={onClose}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay, opacity: backdrop }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={onClose} />
        </Animated.View>
        <View pointerEvents="box-none" style={styles.desktopCenter}>
          <Animated.View
            accessibilityViewIsModal
            style={[
              styles.dialog,
              shadows.floating,
              {
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.line,
                // Most of the window; anything taller scrolls instead of being cut off.
                maxHeight: windowHeight * Math.max(maxHeightRatio, 0.86),
                opacity: backdrop,
                transform: [{ translateY: lift }],
              },
            ]}
          >
            <View style={styles.dialogHeader}>{header}</View>
            {selfScrolling ? <View style={styles.dialogScroll}>{children}</View> : (
              <ScrollView style={styles.dialogScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                {children}
              </ScrollView>
            )}
            {footer}
            {/* Visible way out (Esc and clicking outside also close it). */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={8}
              onPress={onClose}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.close, hovered && { backgroundColor: colors.surfaceMuted }]}
            >
              <Ionicons name="close-outline" size={18} color={colors.muted} />
            </Pressable>
          </Animated.View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal transparent visible statusBarTranslucent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay, opacity: backdrop }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View
        style={[
          styles.sheet,
          {
            backgroundColor: colors.surface,
            // With the keyboard up, sit on top of it and never run past the status bar.
            bottom: keyboard,
            maxHeight: Math.min(SCREEN_HEIGHT * maxHeightRatio, SCREEN_HEIGHT - keyboard - insets.top - spacing.lg),
            paddingBottom: keyboard ? spacing.md : Math.max(insets.bottom, spacing.md),
            transform: [{ translateY }],
          },
          !isDark && shadows.floating,
        ]}
      >
        <View {...pan.panHandlers} style={styles.dragArea}>
          <View style={[styles.handle, { backgroundColor: colors.line }]} />
          {header}
        </View>
        {selfScrolling ? <View style={styles.dialogScroll}>{children}</View> : children}
        {footer}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
  },
  dragArea: { paddingTop: spacing.xs, paddingHorizontal: spacing.lg },
  desktopCenter: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", padding: spacing.xl, paddingLeft: SIDEBAR_WIDTH + spacing.xl },
  dialog: { width: "100%", maxWidth: DESKTOP_WIDTH, borderWidth: 1, borderRadius: radii.xl, paddingBottom: spacing.lg, overflow: "hidden" },
  dialogScroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  // Full width, so fields line up with the list below; titles keep clear of the ✕ themselves.
  dialogHeader: { paddingTop: spacing.lg, paddingHorizontal: spacing.lg },
  close: { position: "absolute", top: 18, right: 14, width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  handle: { alignSelf: "center", width: 44, height: 5, borderRadius: 3, marginBottom: spacing.sm },
});
