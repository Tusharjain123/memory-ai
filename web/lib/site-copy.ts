/* Single source of truth for how the site names the two kinds of
   conversation Reweave captures. Keep the wording generic (not tied to one
   setting like a coffee chat) and change it here only; the hero, the flow
   film, section titles and metadata all read from these values. */
import { Users, Video, type LucideIcon } from "lucide-react";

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
    a: "Not unless you choose one. In person, Reweave records from your phone. On a computer, it records your microphone and the computer’s audio, so nothing joins the call. For Google Meet you can also import the meeting’s transcript afterwards, or send a bot that joins as a visible participant.",
  },
  {
    q: "Which online meetings does it work with?",
    a: "Google Meet, for now. Meet saves transcripts on Google Workspace plans with transcription turned on, and a transcript can be imported for 30 days after the meeting.",
  },
  {
    q: "Where do my conversations live?",
    a: "On your device. Audio and imported transcripts go to cloud services for transcription and AI, and are deleted from our servers as soon as processing finishes. Recordings made on your phone keep their audio on your phone. If you turn on cloud sync, transcripts and summaries (never audio) are stored on our servers so they appear on your other devices.",
  },
  {
    q: "How much does it cost?",
    a: "You pay for what you use. Your account starts with 5,000 free tokens, and you can top up with a prepaid pack. No subscription.",
  },
];
