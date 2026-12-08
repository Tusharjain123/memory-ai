import { afterEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const refreshSession = vi.fn();

vi.mock("../config/api", () => ({ API_URL: "https://api.test" }));
vi.mock("../platform/desktop", () => ({ isDesktop: () => false, desktopAccount: async () => null }));
vi.mock("./supabase", () => ({ getSupabase: () => ({ auth: { getSession, refreshSession } }) }));

const {
  fetchWithAuth,
  InsufficientBalanceError,
  processingErrorKind,
  SignInRequiredError,
} = await import("./apiFetch");

function session(token: string | null) {
  return { data: { session: token ? { access_token: token } : null }, error: null };
}

function authOf(init: RequestInit | undefined): string | null {
  return new Headers(init?.headers).get("Authorization");
}

describe("fetchWithAuth", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("refreshes an expired token once and retries the request", async () => {
    getSession.mockResolvedValue(session("stale"));
    refreshSession.mockResolvedValue(session("fresh"));
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      new Response("{}", { status: authOf(init) === "Bearer fresh" ? 202 : 401 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await fetchWithAuth("https://api.test/v1/conversations/process", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });

    expect(response.status).toBe(202);
    expect(fetchMock.mock.calls.map(([, init]) => authOf(init))).toEqual(["Bearer stale", "Bearer fresh"]);
    expect(new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get("Content-Type")).toBe("application/json");
  });

  it("returns the 401 when the refresh gives no new token", async () => {
    getSession.mockResolvedValue(session("stale"));
    refreshSession.mockResolvedValue({ data: { session: null }, error: new Error("refresh token revoked") });
    const fetchMock = vi.fn(async () => new Response("{}", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    expect((await fetchWithAuth("https://api.test/x")).status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not refresh on other statuses", async () => {
    getSession.mockResolvedValue(session("ok"));
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 402 })));

    expect((await fetchWithAuth("https://api.test/x")).status).toBe(402);
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it("asks to sign in when there is no session at all", async () => {
    getSession.mockResolvedValue(session(null));
    await expect(fetchWithAuth("https://api.test/x")).rejects.toBeInstanceOf(SignInRequiredError);
  });
});

describe("processingErrorKind", () => {
  it("names billing blockers by type, not by their wording", () => {
    // The sign-in message mentions free tokens; it must still read as sign-in.
    expect(processingErrorKind(new SignInRequiredError())).toBe("signin");
    expect(processingErrorKind(new InsufficientBalanceError("Not enough tokens", 0, 1))).toBe("balance");
    expect(processingErrorKind(new Error("Not enough tokens"))).toBeNull();
  });
});
