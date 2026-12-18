"use client";
import { useSyncExternalStore } from "react";
import { type Device, detectDevice } from "@/lib/downloads";

/* The device never changes while the page is open, so there is nothing to subscribe to.
   The server snapshot is "other" so the first paint matches the server HTML. */
const noSubscribe = () => () => {};
function readDevice(): Device {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return detectDevice({
    userAgent: nav.userAgent,
    platform: nav.userAgentData?.platform || nav.platform,
    maxTouchPoints: nav.maxTouchPoints,
  });
}

export function useDevice(): Device {
  return useSyncExternalStore(noSubscribe, readDevice, () => "other");
}
