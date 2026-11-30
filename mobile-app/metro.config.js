// Web (desktop app) builds swap phone-only native modules for small web
// versions; Android/iOS resolve exactly as before.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const webShims = {
  "expo-sqlite": "src/platform/web/sqlite.ts",
  "expo-secure-store": "src/platform/web/secureStore.ts",
  "expo-local-authentication": "src/platform/web/localAuthentication.ts",
  "@react-native-google-signin/google-signin": "src/platform/web/googleSignin.ts",
  "react-native-keyboard-controller": "src/platform/web/keyboardController.tsx",
  // The desktop shows notifications through Tauri; see services/notifications.
  "expo-notifications": "src/platform/web/notifications.ts",
};

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const shim = platform === "web" ? webShims[moduleName] : undefined;
  if (shim) return { type: "sourceFile", filePath: path.join(__dirname, shim) };
  return (upstream ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
