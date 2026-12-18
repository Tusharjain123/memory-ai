/* Single source of truth for how the site names the two kinds of
   conversation Reweave captures. Keep the wording generic (not tied to one
   setting like a coffee chat) and change it here only; the hero, the flow
   film, section titles and metadata all read from these values. */
import { BotOff, Smartphone, Users, Video, type LucideIcon } from "lucide-react";

export type Channel = {
  /** One or two words, used on icons and tags. */
  label: string;
  /** Example shown on the flow-film card. */
  example: string;
  /** Small meta line under the example. */
  meta: string;
  icon: LucideIcon;
};

export const channels = {
  online: {
    label: "Online",
    example: "Product sync on Google Meet",
    meta: "Transcript imported",
    icon: Video,
  },
  inPerson: {
    label: "In person",
    example: "Client meeting, recorded on your phone",
    meta: "No bot needed",
    icon: Users,
  },
} satisfies Record<string, Channel>;

export const tagline = {
  /** Hero supporting line. */
  lede: "Ask what was decided, what you promised, or why a plan changed. Reweave brings together the relevant moments from your meetings and in-person conversations.",
  /** Used in the page title and description. */
  summary: "The stories woven through your conversations",
};

/* Quick proof points under the hero signup. */
export const heroProof: { label: string; icon: LucideIcon }[] = [
  { label: "No bot joins", icon: BotOff },
  { label: "Stored on your device", icon: Smartphone },
  { label: "Google Meet + in person", icon: Users },
];

/* The example the hero artwork and the story section both tell: five
   conversations from a team working on customer onboarding, and two threads
   that share one of them. */
export type LeafId = "customer" | "support" | "sync" | "planning" | "guide";

export const leaves: Record<LeafId, { title: string; detail: string }> = {
  customer: {
    title: "Customer call",
    detail: "“I got stuck setting up my account.”",
  },
  support: {
    title: "Support call",
    detail: "“We keep walking people through this step.”",
  },
  sync: {
    title: "Team sync",
    detail: "“The same step keeps coming up. There’s a workaround.”",
  },
  planning: {
    title: "Product planning",
    detail: "“Let’s fix the setup step.”",
  },
  guide: {
    title: "Help guide review",
    detail: "“Add the workaround to the guide.”",
  },
};

export type StoryThread = {
  id: "rust" | "olive";
  question: string;
  answer: string;
  path: [LeafId, LeafId, LeafId];
};

export const storyThreads: StoryThread[] = [
  {
    id: "rust",
    question: "Why are we fixing account setup?",
    answer:
      "Customers kept getting stuck at the same step. The team decided to fix the setup flow so people wouldn’t have to rely on a workaround.",
    path: ["customer", "sync", "planning"],
  },
  {
    id: "olive",
    question: "What are we adding to the help guide?",
    answer:
      "The team decided to document the setup workaround, so customers can find it without asking support to walk them through it.",
    path: ["support", "sync", "guide"],
  },
];

/* Shown in the FAQ section and sent to search engines as FAQPage data. */
export const faqs = [
  {
    q: "Does a bot join my meeting?",
    a: "Not unless you choose one. In person, Reweave records from your phone. On a computer, it records your microphone and the computer’s audio, so nothing joins the call. For Google Meet you can also import the meeting’s transcript afterwards, or, on Reweave Pro, send a bot that joins as a visible participant.",
  },
  {
    q: "Which online meetings does it work with?",
    a: "Google Meet, for now. Meet saves transcripts on Google Workspace plans with transcription turned on, and a transcript can be imported for 30 days after the meeting.",
  },
  {
    q: "Where do my conversations live?",
    a: "On your device. Audio and imported transcripts go to cloud services for transcription and AI, and are deleted from our servers as soon as processing finishes. Recordings made on your phone keep their audio on your phone. If you turn on cloud sync (part of Reweave Pro), transcripts and summaries (never audio) are stored on our servers so they appear on your other devices.",
  },
  {
    q: "How much does it cost?",
    a: "Reweave is free to start. Every account gets 5,000 free tokens for transcription and AI. An hour-long meeting uses about 400 tokens, so that covers about 12 hours of conversation, and you can top up with a prepaid pack. Reweave Pro is an optional subscription that adds cloud sync across your devices, the Google Meet bot, MCP connections for AI agents and unlimited folders (Free has 3). You can try Pro free for 7 days without a card, then pick a plan or stay on Free. Recording is never limited, and tokens work the same on both plans. Cancel Pro anytime, and see the refund policy for when you can get your money back.",
  },
];

/* "The weave": the scroll story under the hero. Five everyday conversations
   that only make sense together; the thread links them, ties off what matters,
   and answers one question from all of them. */
export type WeaveConversation = {
  id: string;
  who: string;
  where: string;
  when: string;
  /** Exact substring of quote that lights up when the thread reaches it. */
  quote: string;
  highlight: string;
  /** What Reweave ties off from this conversation. */
  knot:
    | "Promise"
    | "They promised"
    | "Date"
    | "Decision"
    | "Follow-up"
    | "Deadline"
    | "Insight"
    | "Pain point"
    | "Idea";
  /** Card icon. Falls back to one picked by id (the home hero's cards). */
  icon?: MomentIcon;
};

/** Icon keys for conversation cards; mapped to Lucide icons in the component. */
export type MomentIcon = "call" | "coffee" | "meet" | "note" | "person" | "users" | "laptop";

export const weaveConversations: WeaveConversation[] = [
  { id: "priya", who: "Priya", where: "Call", when: "Tue", quote: "Can you send me the revised deck before the board meets?", highlight: "send me the revised deck", knot: "Promise" },
  { id: "arjun", who: "Arjun", where: "Coffee", when: "Wed", quote: "Heads up: the board moved to Thursday, 10 am.", highlight: "Thursday, 10 am", knot: "Date" },
  { id: "sync", who: "Team sync", where: "Meet", when: "Wed", quote: "Decision: we open the deck with the new pricing.", highlight: "open the deck with the new pricing", knot: "Decision" },
  { id: "note", who: "You", where: "Voice note", when: "Wed", quote: "Ask Arjun for the final pricing numbers tonight.", highlight: "Ask Arjun for the final pricing numbers", knot: "Follow-up" },
  { id: "client", who: "Client", where: "In person", when: "Thu", quote: "The budget works if you can launch by March.", highlight: "launch by March", knot: "Deadline" },
];

export const weaveAnswer = {
  question: "What do I owe Priya before Thursday?",
  answer: "The revised deck, opening with the new pricing, by Thursday 10 am. Get the final numbers from Arjun first, and note the client's March launch.",
};

export const weaveBeats = [
  { title: "Every conversation leaves a thread.", body: "A call on Tuesday, coffee on Wednesday, a voice note on the way home." },
  { title: "Reweave follows it from one to the next.", body: "Over and under, through every meeting and chat, online or in person." },
  { title: "It ties off what matters.", body: "Promises, decisions, dates and follow-ups, caught where they were said." },
  { title: "The knots weave into one memory.", body: "Scattered moments become a knowledge base you never had to write." },
  { title: "Ask, and the thread leads back.", body: "One question, answered from every conversation it touched." },
];
