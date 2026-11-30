/**
 * The onboarding story, told with the site's vocabulary
 * ("The stories woven through your conversations"): each conversation is a
 * leaf with a loose thread, threads get lost, Reweave weaves them back.
 * Copy lives here so wording can change without touching the scenes.
 */

export type Tone = "rust" | "olive" | "ink";

export type StoryLeaf = { id: string; who: string; where: string; line: string; tone: Tone };

/** The three conversation leaves that run through the whole story. */
export const STORY_LEAVES: StoryLeaf[] = [
  { id: "call", who: "Priya", where: "Tue call", line: "“Can you send the revised deck?”", tone: "rust" },
  { id: "coffee", who: "Arjun", where: "Coffee", line: "“Priya needs it before the board.”", tone: "olive" },
  { id: "sync", who: "You", where: "Planning", line: "“I'll have it out by Friday.”", tone: "ink" },
];

/** What Reweave answers once the three leaves are woven together. */
export const WOVEN_ANSWER = {
  question: "What did I promise Priya?",
  answer: "The revised deck, by Friday, before her board meeting.",
  sources: "Woven from 3 conversations",
};

export type ChapterId = "leaves" | "weave" | "loom" | "signin" | "name" | "ear" | "finale";

export const CHAPTERS: Record<ChapterId, { title: string; body: string }> = {
  leaves: {
    title: "Every conversation leaves a thread.",
    body: "A promise on a call, a name over coffee, a decision in a meeting. Days later the threads are loose, and the story is hard to find.",
  },
  weave: {
    title: "Reweave weaves them into one story.",
    body: "Ask a question and Reweave pulls the threads from every conversation that answers it.",
  },
  loom: {
    title: "Your loom stays with you.",
    body: "The weaving happens on your terms.",
  },
  signin: {
    title: "Sign in to start weaving.",
    body: "Your Google account keeps your threads yours, and the tokens that turn conversations into memories.",
  },
  name: {
    title: "What should we call you?",
    body: "We'll stitch it into your memories, so the people and promises read naturally.",
  },
  ear: {
    title: "Give your loom an ear.",
    body: "Reweave only listens when you press record.",
  },
  finale: {
    title: "Your first thread is waiting.",
    body: "Record a conversation and watch Reweave weave it into a memory: the people, the promises and the story.",
  },
};

/** Title for someone who finished the story before but is signed out now. */
export const SIGN_IN_AGAIN = {
  eyebrow: "Welcome back",
  title: "Sign in to keep weaving.",
  body: "Your memories are still on this device. Sign in with Google to pick up the thread.",
};
