import { describe, expect, it, vi } from "vitest";

vi.mock("expo-secure-store", () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn() }));

const { onboardingNeed } = await import("./onboarding");

describe("onboardingNeed", () => {
  it("waits until the flag and the auth status are known", () => {
    expect(onboardingNeed(null, "signedIn")).toBe("wait");
    expect(onboardingNeed(true, "loading")).toBe("wait");
  });

  it("tells the whole story the first time, signed in or not", () => {
    expect(onboardingNeed(false, "signedOut")).toBe("story");
    expect(onboardingNeed(false, "signedIn")).toBe("story");
  });

  it("makes sign-in compulsory after the story", () => {
    expect(onboardingNeed(true, "signedOut")).toBe("signin");
    expect(onboardingNeed(true, "signedIn")).toBe("none");
  });

  it("doesn't require sign-in in builds without cloud config", () => {
    expect(onboardingNeed(true, "unavailable")).toBe("none");
    expect(onboardingNeed(false, "unavailable")).toBe("story");
  });
});
