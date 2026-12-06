import { UpgradeSheet } from "../src/components/UpgradeSheet";
import { OnboardingGate } from "../src/components/onboarding/OnboardingGate";
import { AlertHost } from "../src/components/ConfirmDialog";
import {
  IBMPlexMono_400Regular,
  IBMPlexMono_400Regular_Italic,
  IBMPlexMono_500Medium,
  IBMPlexMono_600SemiBold,
  IBMPlexMono_600SemiBold_Italic,
} from "@expo-google-fonts/ibm-plex-mono";
import { Sora_600SemiBold } from "@expo-google-fonts/sora";
import { useFonts } from "expo-font";
import { Stack, usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { AppState, View } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useAppTheme } from "../src/theme";
import { AppLock } from "../src/components/AppLock";
import { useThemeStore } from "../src/store/useThemeStore";
import { bindProcessingAppState } from "../src/services/processingOrchestrator";
import { hydrateCloudAccount, refreshDesktopAccount } from "../src/services/cloudAuth";
import { isDesktop } from "../src/platform/desktop";
import { Sidebar } from "../src/components/desktop/Sidebar";
import { MemoriesPane } from "../src/components/desktop/MemoriesPane";
import { PeoplePane } from "../src/components/desktop/PeoplePane";
import { AskChatsPane } from "../src/components/desktop/AskChatsPane";
import { CommandPalette } from "../src/components/desktop/CommandPalette";
import { ShortcutsSheet } from "../src/components/desktop/ShortcutsSheet";
import { SendBotDialog } from "../src/components/SendBotDialog";
import { identifyUser, initTelemetry, track } from "../src/services/telemetry";
import { initCrashReporting, withCrashReporting } from "../src/services/crashReporting";
import { useAuthStore } from "../src/store/useAuthStore";
import { useDesktopShortcuts } from "../src/components/desktop/useDesktopShortcuts";
import { installDesktopFonts } from "../src/platform/desktopFonts";
import { bindFolderSync } from "../src/services/folderSync";
import { bindMemorySync } from "../src/services/memorySync";
import { bindPersonProfiles } from "../src/services/personProfileSync";
import { bindNotifications } from "../src/services/notificationBindings";
import { processKnowledgeQueue } from "../src/db/knowledge";
import { APP_NAME } from "../src/config/brand";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);
// Before anything renders, so startup crashes are reported too.
initCrashReporting();

/** Desktop: screens opened from a list pane don't need a back arrow; the list is beside them. */
const paneDetail = isDesktop() ? { headerBackVisible: false, headerLeft: () => null } : {};

function RootLayout() {
  const { colors, isDark } = useAppTheme();
  // Reweave type (IBM Plex Mono, Sora for the wordmark); if it fails we fall back to the system font.
  // The desktop registers the same names from woff2 instead (platform/desktopFonts).
  const [fontsLoaded, fontError] = useFonts(isDesktop() ? {} : {
    // Keep in sync with LOADED_FONTS in src/utils/typography.ts.
    IBMPlexMono_400Regular,
    IBMPlexMono_400Regular_Italic,
    IBMPlexMono_500Medium,
    IBMPlexMono_600SemiBold,
    IBMPlexMono_600SemiBold_Italic,
    Sora_600SemiBold,
  });
  // Desktop type is registered from woff2 files bundled with the app.
  const [desktopFontsReady, setDesktopFontsReady] = useState(!isDesktop());
  useEffect(() => {
    if (isDesktop()) void installDesktopFonts().finally(() => setDesktopFontsReady(true));
  }, []);
  const fontsReady = (fontsLoaded || fontError !== null) && desktopFontsReady;
  const hydrateTheme = useThemeStore((state) => state.hydrate);

  useEffect(() => {
    void hydrateTheme();
  }, [hydrateTheme]);

  useEffect(() => bindProcessingAppState(), []);

  // Usage metrics (opt-in; nothing is sent without consent and a configured key).
  useEffect(() => {
    void initTelemetry().then(() => {
      track("app_opened", { cold: true });
      const auth = useAuthStore.getState();
      void identifyUser(auth.status === "signedIn" ? auth.userId : null);
    });
    const unsubscribe = useAuthStore.subscribe((state, prev) => {
      // Only real transitions; hydrating a saved session (loading → signedIn) isn't a sign-in.
      if (prev.status === "signedOut" && state.status === "signedIn") track("signed_in");
      if (prev.status === "signedIn" && state.status === "signedOut") track("signed_out");
      if (state.userId !== prev.userId) void identifyUser(state.status === "signedIn" ? state.userId : null);
    });
    const foreground = AppState.addEventListener("change", (state) => {
      if (state === "active") track("app_opened", { cold: false });
    });
    return () => {
      unsubscribe();
      foreground.remove();
    };
  }, []);

  // Backfill/repair the search knowledge index (existing memories after an
  // update, or anything interrupted by a crash). Runs in the background.
  useEffect(() => {
    void processKnowledgeQueue().catch(() => undefined);
  }, []);

  // Optional cloud account: restores a saved session, never blocks the app.
  useEffect(() => {
    void hydrateCloudAccount();
    const unbindFolders = bindFolderSync();
    const unbindMemories = bindMemorySync();
    const unbindProfiles = bindPersonProfiles();
    const unbindNotifications = bindNotifications();
    // Desktop: the recorder window can sign in or out; pick that up on focus.
    const focus = isDesktop()
      ? AppState.addEventListener("change", (state) => { if (state === "active") void refreshDesktopAccount(); })
      : null;
    return () => {
      unbindFolders();
      unbindMemories();
      unbindProfiles();
      unbindNotifications();
      focus?.remove();
    };
  }, []);

  useEffect(() => {
    if (fontsReady) void SplashScreen.hideAsync().catch(() => undefined);
  }, [fontsReady]);

  if (!fontsReady) return null;

  return (
    <SafeAreaProvider>
      <KeyboardProvider
        statusBarTranslucent
        navigationBarTranslucent
        preserveEdgeToEdge
      >
        <AppLock>
          <StatusBar style={isDark ? "light" : "dark"} />
          <DesktopFrame>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.background },
              headerShadowVisible: false,
              headerTintColor: colors.ink,
              headerTitleStyle: isDesktop() ? { fontFamily: "IBMPlexMono_600SemiBold", fontSize: 14 } : { fontFamily: "IBMPlexMono_600SemiBold", fontSize: 16 },
              headerBackButtonDisplayMode: "minimal",
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="record" options={isDesktop() ? { headerShown: false } : { title: "Record", presentation: "modal", gestureEnabled: false }} />
            <Stack.Screen name="conversation/[id]" options={{ ...paneDetail, title: "Memory" }} />
            <Stack.Screen name="review/index" options={{ title: "Review" }} />
            <Stack.Screen name="review/[id]" options={{ title: "Review" }} />
            <Stack.Screen name="commitments" options={{ title: "Promises" }} />
            <Stack.Screen name="search" options={{ title: "Ask" }} />
            <Stack.Screen name="settings" options={{ title: "Privacy" }} />
            <Stack.Screen name="person/[id]" options={{ ...paneDetail, title: "Person" }} />
            <Stack.Screen name="person/[id]/prep" options={{ title: "Brief" }} />
            <Stack.Screen name="pending" options={{ title: "Saved recordings" }} />
            <Stack.Screen name="profile" options={{ title: "Your profile" }} />
            <Stack.Screen name="account" options={{ title: "Settings" }} />
            <Stack.Screen name="terms" options={{ title: "Terms of use" }} />
            <Stack.Screen name="about" options={{ title: `About ${APP_NAME}` }} />
            <Stack.Screen name="feedback" options={{ title: "Send feedback" }} />
            <Stack.Screen name="cloud" options={{ title: "Cloud & account" }} />
            <Stack.Screen name="agents" options={{ title: "Connected agents" }} />
            <Stack.Screen name="folders" options={{ ...paneDetail, title: "Folders" }} />
            <Stack.Screen name="folder/[id]" options={{ ...paneDetail, title: "Folder" }} />
            <Stack.Screen name="meeting/[id]" options={{ title: "Meeting" }} />
            <Stack.Screen name="wallet" options={{ title: "Wallet" }} />
            <Stack.Screen name="plan" options={{ title: "Your plan" }} />
            <Stack.Screen name="add-to-folder" options={{ title: "Add to folder", presentation: "modal" }} />
          </Stack>
          </DesktopFrame>
          {/* "Upgrade to Pro", opened from any Pro feature (useUpgrade / allowPro). */}
          <UpgradeSheet />
          {/* Story onboarding + compulsory sign-in, over everything until done. */}
          <OnboardingGate />
        </AppLock>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}

/**
 * Desktop: sidebar | list pane | detail. Memories and People get a list pane
 * (the detail opens beside it); Today, Ask and Settings use the full width.
 * Phone: the screens as they are, plus the shared send-bot sheet.
 */
function DesktopFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (!isDesktop()) {
    // Phone: the send-bot sheet is opened from Today, meeting details and Settings.
    return (
      <>
        {children}
        <SendBotDialog />
        {/* Confirmations and choices, styled like the app (appAlert). */}
        <AlertHost />
      </>
    );
  }
  return <DesktopShell pathname={pathname}>{children}</DesktopShell>;
}

/** Split out so the shortcut hooks only ever run in the desktop app. */
function DesktopShell({ pathname, children }: { pathname: string; children: React.ReactNode }) {
  const { colors } = useAppTheme();
  useDesktopShortcuts();
  const pane = desktopPaneFor(pathname);
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: colors.background }}>
      <Sidebar />
      {pane === "memories" ? <MemoriesPane /> : pane === "people" ? <PeoplePane /> : pane === "ask" ? <AskChatsPane /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flex: 1, width: "100%", maxWidth: desktopMaxWidth(pathname, pane), alignSelf: "center", paddingHorizontal: desktopMaxWidth(pathname, pane) === "100%" ? 16 : 0 }}>{children}</View>
      </View>
      <CommandPalette />
      <ShortcutsSheet />
      <SendBotDialog />
      {/* Confirmations and messages (styled like the app; also on the phone). */}
      <AlertHost />
    </View>
  );
}

/**
 * How wide the main column may grow. Today and the calendar are timelines that
 * use the whole window; reading screens keep a comfortable line length but no
 * longer leave half a large window empty.
 */
function desktopMaxWidth(pathname: string, pane: DesktopPane): number | "100%" {
  if (pathname === "/" || /^\/(calendar|meeting)(\/|$)/.test(pathname)) return "100%";
  return pane ? 1040 : 1120;
}

type DesktopPane = "memories" | "people" | "ask" | null;

function desktopPaneFor(pathname: string): DesktopPane {
  if (/^\/(ask|search)(\/|$)/.test(pathname)) return "ask";
  if (/^\/(memories|conversation)(\/|$)/.test(pathname)) return "memories";
  if (/^\/(people|person)(\/|$)/.test(pathname)) return "people";
  return null;
}

export default withCrashReporting(RootLayout);
