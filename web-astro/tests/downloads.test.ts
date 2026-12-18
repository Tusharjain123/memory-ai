import { test } from "node:test";
import assert from "node:assert/strict";
import { detectDesktopOS, detectDevice } from "../src/lib/downloads.ts";

const macSafari =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const linuxChrome = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const linuxFirefox = "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";
const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const chromeOS = "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

test("suggests the Mac build on a Mac", () => {
  assert.equal(detectDesktopOS({ userAgent: macSafari, platform: "MacIntel" }), "mac");
  assert.equal(detectDesktopOS({ userAgent: macSafari, platform: "macOS" }), "mac");
});

test("suggests the Linux build on desktop Linux", () => {
  assert.equal(detectDesktopOS({ userAgent: linuxChrome, platform: "Linux" }), "linux");
  assert.equal(detectDesktopOS({ userAgent: linuxFirefox, platform: "Linux x86_64" }), "linux");
});

test("makes no suggestion on phones, tablets, ChromeOS or Windows", () => {
  assert.equal(detectDesktopOS({ userAgent: android, platform: "Linux armv8l" }), "other");
  assert.equal(detectDesktopOS({ userAgent: android, platform: "Android" }), "other");
  assert.equal(detectDesktopOS({ userAgent: chromeOS, platform: "Chrome OS" }), "other");
  assert.equal(detectDesktopOS({ userAgent: windows, platform: "Windows" }), "other");
  // iPadOS requests desktop sites with a Mac user agent.
  assert.equal(detectDesktopOS({ userAgent: macSafari, platform: "MacIntel", maxTouchPoints: 5 }), "other");
});

test("detects the device to lead with", () => {
  assert.equal(detectDevice({ userAgent: android, platform: "Linux armv8l" }), "android");
  assert.equal(detectDevice({ userAgent: android, platform: "Android" }), "android");
  assert.equal(detectDevice({ userAgent: iphone, platform: "iPhone" }), "ios");
  // iPadOS requests desktop sites with a Mac user agent; the touch screen gives it away.
  assert.equal(detectDevice({ userAgent: macSafari, platform: "MacIntel", maxTouchPoints: 5 }), "ios");
  assert.equal(detectDevice({ userAgent: macSafari, platform: "MacIntel" }), "mac");
  assert.equal(detectDevice({ userAgent: linuxChrome, platform: "Linux" }), "linux");
  assert.equal(detectDevice({ userAgent: chromeOS, platform: "Chrome OS" }), "other");
  assert.equal(detectDevice({ userAgent: windows, platform: "Windows" }), "windows");
  assert.equal(detectDevice({ userAgent: windows, platform: "Win32" }), "windows");
});
