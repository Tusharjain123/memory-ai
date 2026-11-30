import type { PersonProfile, PersonProfileRequest } from "../contracts";
import { onConversationSaved } from "../db/conversations";
import { getDatabase } from "../db/database";
import {
  buildProfileMeeting,
  clearPersonProfile,
  getPersonProfile,
  listNamedPeopleIn,
  listPersonConversationIds,
  savePersonProfile,
} from "../db/personProfiles";
import { useAuthStore } from "../store/useAuthStore";
import { authorizedFetch, readApiError } from "./apiFetch";

/**
 * Keeps each person's knowledge base current: every conversation with them is
 * merged into their living profile by the AI, once, oldest first. Runs in the
 * background after a conversation is saved, at launch, and when their page
 * opens. Needs a signed-in account (each merge is charged like an Ask).
 */
export type ProfileStatus =
  | { state: "idle" }
  | { state: "updating"; done: number; total: number }
  | { state: "error"; message: string };

const running = new Map<string, Promise<void>>();
const statuses = new Map<string, ProfileStatus>();
const listeners = new Set<(personId: string, status: ProfileStatus) => void>();

export function profileStatus(personId: string): ProfileStatus {
  return statuses.get(personId) ?? { state: "idle" };
}

export function onProfileStatus(listener: (personId: string, status: ProfileStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setStatus(personId: string, status: ProfileStatus): void {
  statuses.set(personId, status);
  for (const listener of listeners) listener(personId, status);
}

export type ProfileDeps = {
  /** The AI merge; replaced in tests. */
  merge: (request: PersonProfileRequest) => Promise<PersonProfile>;
  signedIn: () => boolean;
};

async function mergeWithApi(request: PersonProfileRequest): Promise<PersonProfile> {
  const response = await authorizedFetch("/v1/ai/person-profile", { method: "POST", body: JSON.stringify(request) });
  if (!response.ok) throw await readApiError(response, "Couldn’t update the knowledge base");
  return (await response.json()) as PersonProfile;
}

const defaultDeps: ProfileDeps = {
  merge: mergeWithApi,
  signedIn: () => useAuthStore.getState().status === "signedIn",
};

/** Bring one person's profile up to date. Concurrent calls share one run. */
export function refreshPersonProfile(personId: string, deps: ProfileDeps = defaultDeps): Promise<void> {
  const existing = running.get(personId);
  if (existing) return existing;
  const run = update(personId, deps).finally(() => running.delete(personId));
  running.set(personId, run);
  return run;
}

async function update(personId: string, deps: ProfileDeps): Promise<void> {
  const database = await getDatabase();
  const person = await database.getFirstAsync<{ name: string; relationship: string | null; is_placeholder: number }>(
    "SELECT name, relationship, is_placeholder FROM people WHERE id=?",
    personId,
  );
  if (!person || person.is_placeholder) return;

  const all = await listPersonConversationIds(personId);
  let stored = await getPersonProfile(personId);
  // A covered meeting was deleted (or moved to someone else): rebuild without it.
  if (stored && stored.covered.some((id) => !all.includes(id))) {
    await clearPersonProfile(personId);
    stored = null;
  }
  const covered = new Set(stored?.covered ?? []);
  const todo = all.filter((id) => !covered.has(id));
  if (!todo.length) {
    setStatus(personId, { state: "idle" });
    return;
  }
  if (!deps.signedIn()) {
    setStatus(personId, { state: "error", message: "Sign in to keep this knowledge base updated." });
    return;
  }

  let profile = stored?.profile ?? null;
  for (let index = 0; index < todo.length; index += 1) {
    setStatus(personId, { state: "updating", done: index, total: todo.length });
    const conversationId = todo[index]!;
    const meeting = await buildProfileMeeting(personId, conversationId);
    if (!meeting) continue;
    try {
      profile = await deps.merge({ personName: person.name, relationship: person.relationship, previous: profile, meeting });
    } catch (cause) {
      setStatus(personId, { state: "error", message: cause instanceof Error ? cause.message : "Couldn’t update the knowledge base" });
      return;
    }
    covered.add(conversationId);
    // Save after every meeting so a later failure doesn't lose earlier work.
    await savePersonProfile(personId, profile, [...covered]);
  }
  setStatus(personId, { state: "idle" });
}

/** Update everyone in a just-saved conversation. */
export async function refreshProfilesForConversation(conversationId: string, deps: ProfileDeps = defaultDeps): Promise<void> {
  for (const personId of await listNamedPeopleIn(conversationId)) {
    await refreshPersonProfile(personId, deps).catch(() => undefined);
  }
}

/** Catch up every named person (launch, sign-in). Sequential to keep load low. */
export async function refreshAllProfiles(deps: ProfileDeps = defaultDeps): Promise<void> {
  if (!deps.signedIn()) return;
  const database = await getDatabase();
  const people = await database.getAllAsync<{ id: string }>(
    `SELECT DISTINCT p.id FROM people p JOIN conversation_people cp ON cp.person_id=p.id WHERE p.is_placeholder=0`,
  );
  for (const person of people) await refreshPersonProfile(person.id, deps).catch(() => undefined);
}

/** Wire background updates: after each saved conversation, and once signed in. */
export function bindPersonProfiles(): () => void {
  const offSaved = onConversationSaved((conversationId) => { void refreshProfilesForConversation(conversationId); });
  let wasSignedIn = useAuthStore.getState().status === "signedIn";
  if (wasSignedIn) void refreshAllProfiles();
  const offAuth = useAuthStore.subscribe((state) => {
    const signedIn = state.status === "signedIn";
    if (signedIn && !wasSignedIn) void refreshAllProfiles();
    wasSignedIn = signedIn;
  });
  return () => { offSaved(); offAuth(); };
}
