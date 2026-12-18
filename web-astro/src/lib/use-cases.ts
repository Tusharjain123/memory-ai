/* Use-case pages: who Reweave is for, one page per situation. Stored as typed
   data (like lib/blog.ts) so the index, the detail pages, the sitemap and the
   structured data all read from one place.

   Every claim here must match what the apps actually do today: Android, Mac and
   Linux (no iOS); cloud sync off by default and never carries audio; a bot
   only joins a Google Meet call if you send one. */
import type { WeaveConversation } from "./site-copy";

/** Icon keys, mapped to Lucide icons in components (keeps this data serialisable). */
export type UseCaseIcon =
  | "rocket"
  | "briefcase"
  | "handshake"
  | "languages"
  | "laptop"
  | "users"
  | "coffee"
  | "lightbulb"
  | "bot";

export type UseCaseVisualKind =
  | "themes"
  | "ledger"
  | "deal-path"
  | "transcript"
  | "desktop-sync"
  | "prep-brief"
  | "who-is-this"
  | "idea-board"
  | "send-bot";

export type UseCase = {
  slug: string;
  /** Card and breadcrumb name. */
  name: string;
  /** Who it's for, shown as the eyebrow. */
  audience: string;
  icon: UseCaseIcon;
  /** Page H1. Carries the main search phrase. */
  title: string;
  /** <title> (under ~60 characters; the site appends "| Reweave"). */
  metaTitle: string;
  /** Meta description (under ~155 characters). */
  metaDescription: string;
  /** Main search phrase this page answers. */
  keyword: string;
  /** One line for the index card. */
  hook: string;
  /** Hero supporting paragraph. */
  lede: string;
  /** The situation without Reweave, then with it. */
  before: string;
  after: string;
  /** Five conversations for the page's animation (same shape as the home hero). */
  moments: WeaveConversation[];
  /** Which hero visual the page shows (components/use-case-visuals). */
  visual: UseCaseVisualKind;
  question: string;
  answer: string;
  features: { title: string; body: string }[];
  faqs: { q: string; a: string }[];
  related: string[];
};

export const useCases: UseCase[] = [
  {
    slug: "founder-customer-discovery",
    visual: "themes",
    name: "Customer discovery",
    audience: "Founders",
    icon: "rocket",
    title: "Customer discovery interview notes that connect every conversation",
    metaTitle: "Customer Discovery Interview Notes for Founders",
    metaDescription:
      "Record user interviews in person or online, keep the exact quotes, and ask what people said about pricing across every interview at once.",
    keyword: "customer discovery interview notes",
    hook: "Ask what twenty interviews said about pricing, not just one.",
    lede: "Talk to users over chai, on calls, at their desk. Reweave keeps the quotes, pains and promises from each interview, then answers questions across all of them.",
    before:
      "You run twenty interviews in three weeks. Half happen in person, so nothing records them. The notes you do take are shorthand, and by the time you sit down to find patterns, the best quotes are gone and you remember the loudest person, not the most common pain.",
    after:
      "Every interview is captured, in person or on Meet. Reweave pulls out pains, quotes and anything you promised to send back. When it's time to decide, you ask “what did people say about pricing?” and get an answer with the conversations it came from.",
    moments: [
      { id: "riya", who: "Riya", where: "In person", when: "Mon", quote: "I'd pay for this if it saved me the Monday reconciliation.", highlight: "saved me the Monday reconciliation", knot: "Pain point", icon: "person" },
      { id: "dev", who: "Dev", where: "Call", when: "Tue", quote: "Pricing per seat would kill it for a team our size.", highlight: "Pricing per seat would kill it", knot: "Insight", icon: "call" },
      { id: "kabir", who: "Kabir", where: "Coffee", when: "Wed", quote: "Send me the beta link and I'll try it with my team.", highlight: "Send me the beta link", knot: "Promise", icon: "coffee" },
      { id: "meera", who: "Meera", where: "Meet", when: "Thu", quote: "We already tried a spreadsheet for this. Nobody kept it up.", highlight: "Nobody kept it up", knot: "Pain point", icon: "meet" },
      { id: "you", who: "You", where: "Voice note", when: "Thu", quote: "Two people now said per-seat pricing is a dealbreaker.", highlight: "per-seat pricing is a dealbreaker", knot: "Insight", icon: "note" },
    ],
    question: "What did people say about pricing?",
    answer: "Per-seat pricing is a blocker: Dev said it would kill it for small teams, and you heard it twice. Riya would pay if it saves her Monday reconciliation. You owe Kabir a beta link.",
    features: [
      { title: "Interviews anywhere", body: "Record in person on your phone, or capture Google Meet calls. The interview doesn't have to happen on a screen to count." },
      { title: "Quotes you can trust", body: "Every answer links back to the conversation it came from, so a pattern is backed by what people actually said." },
      { title: "Ask across interviews", body: "Question twenty conversations at once: objections, prices people mentioned, tools they use today." },
      { title: "Promises don't slip", body: "“Send me the beta link” becomes a commitment you can see, so early users hear back from you." },
    ],
    faqs: [
      { q: "Can I record interviews that happen in person?", a: "Yes. Reweave records from your phone, so a conversation at a café or someone's office is captured the same way as a call. Always tell people you're recording." },
      { q: "Does a bot join my interview calls?", a: "Not unless you choose one. On a Mac or Linux computer, Reweave records your microphone and the computer's audio. For Google Meet you can also import the transcript afterwards, or send a bot that joins as a visible participant." },
      { q: "Can I search across all my interviews?", a: "Yes. Ask a question in plain words and Reweave answers from every relevant conversation, showing which ones the answer came from." },
      { q: "What happens to the audio?", a: "Recordings made on your phone keep their audio on your phone. Audio sent for transcription is deleted from our servers once processing finishes." },
    ],
    related: ["client-meetings-consultants", "networking-in-person-meetings", "voice-notes-ideas"],
  },
  {
    slug: "client-meetings-consultants",
    visual: "ledger",
    name: "Client meetings",
    audience: "Consultants, freelancers and agencies",
    icon: "briefcase",
    title: "Client meeting notes that remember who promised what",
    metaTitle: "Client Meeting Notes App for Consultants & Agencies",
    metaDescription:
      "Keep track of what you promised each client and what they promised you, across calls and in-person meetings. Get a brief before the next one.",
    keyword: "client meeting notes app",
    hook: "Walk into every client meeting knowing what you owe them.",
    lede: "Scope changes in a hallway. Deadlines move on a call. Reweave keeps each client's promises, decisions and changes in one thread, so the next meeting starts where the last one ended.",
    before:
      "A client mentions a new requirement over lunch. Another call moves the deadline. A week later there's a disagreement about what was agreed, and your notes from three different places don't line up.",
    after:
      "Every client conversation lands in one memory. Reweave separates what you promised from what they promised, keeps the decisions, and gives you a short brief on the client before you meet them again.",
    moments: [
      { id: "anita", who: "Anita", where: "Call", when: "Mon", quote: "Can you add the Hindi version of the landing page too?", highlight: "add the Hindi version of the landing page", knot: "Promise", icon: "call" },
      { id: "lunch", who: "Anita", where: "Lunch", when: "Tue", quote: "Legal needs the copy by the 18th, not the 25th.", highlight: "by the 18th, not the 25th", knot: "Deadline", icon: "coffee" },
      { id: "team", who: "Team", where: "Meet", when: "Wed", quote: "Decision: Hindi page ships after English, same sprint.", highlight: "Hindi page ships after English", knot: "Decision", icon: "meet" },
      { id: "rahul", who: "Rahul", where: "In person", when: "Thu", quote: "I'll send the brand assets by Friday.", highlight: "I'll send the brand assets by Friday", knot: "They promised", icon: "person" },
      { id: "you", who: "You", where: "Voice note", when: "Thu", quote: "Quote the Hindi page as extra scope before starting.", highlight: "Quote the Hindi page as extra scope", knot: "Follow-up", icon: "note" },
    ],
    question: "What's open with Anita's team?",
    answer: "You owe a Hindi landing page, quoted as extra scope first. Legal's deadline moved to the 18th. Rahul owes you brand assets by Friday.",
    features: [
      { title: "You promised, they promised", body: "Commitments are split by who made them, so you can chase what's owed to you as easily as what you owe." },
      { title: "A brief before every meeting", body: "Open a client's page to see open promises, recent decisions and what changed since you last spoke." },
      { title: "Folders per client", body: "Group each client's conversations in a folder, so an engagement's history is in one place." },
      { title: "Calls and in-person, one thread", body: "A lunch and a Meet call about the same project end up in the same memory, not two different apps." },
    ],
    faqs: [
      { q: "Will my client see a bot in our meeting?", a: "No, unless you choose to send one to a Google Meet call. In person, Reweave records from your phone; on a Mac or Linux computer it records your mic and the computer's audio." },
      { q: "Where are client conversations stored?", a: "On your device. Cloud sync (a Reweave Pro feature) is off until you turn it on, and even then only transcripts and summaries sync, never audio." },
      { q: "Can I keep each client separate?", a: "Yes. Put a client's conversations in a folder, and open the client's person page for a brief before you meet." },
      { q: "Do I need consent to record clients?", a: "Recording laws differ by country and state. Tell people you're recording and follow the rules where you work." },
    ],
    related: ["sales-field-meetings", "one-on-one-meetings", "founder-customer-discovery"],
  },
  {
    slug: "sales-field-meetings",
    visual: "deal-path",
    name: "Sales meetings",
    audience: "Field and B2B sales",
    icon: "handshake",
    title: "Sales meeting notes without a bot in the room",
    metaTitle: "Sales Meeting Notes Without a Bot | Field & B2B Sales",
    metaDescription:
      "Capture client visits and sales calls without a bot joining. Reweave keeps commitments, objections and next steps across every conversation.",
    keyword: "sales meeting notes without bot",
    hook: "Client visits, site meetings and calls, in one memory, with no bot.",
    lede: "Half of sales still happens across a table. Reweave records client visits on your phone and calls on your laptop, then keeps the objections, commitments and next steps from all of them.",
    before:
      "You visit four clients a day. Notes go into WhatsApp, a diary, or nowhere. A bot in the call makes buyers guarded. When the deal reaches the decision-maker, you're piecing together what each person said.",
    after:
      "Every visit and call is captured without a bot. Reweave keeps the objections, prices and promises, and answers “what does this account still need from us?” in one line.",
    moments: [
      { id: "visit", who: "Mr. Sharma", where: "Site visit", when: "Mon", quote: "If delivery is under two weeks, we'll order 400 units.", highlight: "under two weeks, we'll order 400 units", knot: "Insight", icon: "person" },
      { id: "procure", who: "Procurement", where: "Call", when: "Tue", quote: "We need a GST invoice sample before we raise the PO.", highlight: "GST invoice sample", knot: "Follow-up", icon: "call" },
      { id: "chai", who: "Neha", where: "Chai", when: "Wed", quote: "The last vendor's support was the real problem.", highlight: "support was the real problem", knot: "Pain point", icon: "coffee" },
      { id: "mgr", who: "Your manager", where: "Meet", when: "Wed", quote: "Decision: we can offer 8% if they sign this month.", highlight: "offer 8% if they sign this month", knot: "Decision", icon: "meet" },
      { id: "you", who: "You", where: "Voice note", when: "Thu", quote: "Promised Sharma a delivery timeline by Monday.", highlight: "delivery timeline by Monday", knot: "Promise", icon: "note" },
    ],
    question: "What does Sharma's account need from us?",
    answer: "A delivery timeline by Monday (they order 400 units if it's under two weeks) and a GST invoice sample for the PO. You're cleared to offer 8% if they sign this month. Lead with support.",
    features: [
      { title: "No bot, no awkwardness", body: "Record visits on your phone and calls on your computer. Nothing joins the meeting unless you send a Meet bot." },
      { title: "Commitments that don't slip", body: "Every “I'll send it by Monday” becomes an open commitment you can see and tick off." },
      { title: "The whole account in one answer", body: "Ask what an account needs and get one reply drawn from the visit, the call and the internal discussion." },
      { title: "Hindi, English, or both", body: "Conversations that switch between Hindi and English mid-sentence are transcribed as spoken." },
    ],
    faqs: [
      { q: "Does it work for in-person client visits?", a: "Yes. That's what the phone app is built for: record the visit, and Reweave transcribes it and picks out what matters." },
      { q: "Does it update my CRM?", a: "Not yet. Reweave is your memory of the conversations; you can copy or export what you need." },
      { q: "Which platforms does it run on?", a: "Android phones, and Mac and Linux computers." },
      { q: "Can it handle Hinglish?", a: "Yes. Conversations that mix Hindi and English are transcribed in the language they were spoken." },
    ],
    related: ["client-meetings-consultants", "hinglish-meeting-notes", "networking-in-person-meetings"],
  },
  {
    slug: "hinglish-meeting-notes",
    visual: "transcript",
    name: "Hinglish conversations",
    audience: "Teams that speak Hindi and English",
    icon: "languages",
    title: "Hinglish meeting notes that keep the conversation as it was spoken",
    metaTitle: "Hinglish Transcription & Hindi-English Meeting Notes",
    metaDescription:
      "Transcribe conversations that switch between Hindi and English mid-sentence, then ask what was decided or promised. Works in person and on calls.",
    keyword: "Hinglish transcription",
    hook: "For conversations that switch languages mid-sentence.",
    lede: "“Jo package pe amount hai, woh final hai?” Most note-takers expect one language per meeting. Reweave transcribes Hindi and English as they're actually spoken, then finds the decisions and promises inside.",
    before:
      "Your meetings move between Hindi and English in the same sentence. Transcription tools force you to pick one language, and the result is garbled. So nobody trusts the notes, and decisions live in people's heads.",
    after:
      "Reweave keeps mixed Hindi-English speech as it was said, labels the speakers, and still picks out what was decided and who promised what, so you can ask about it later in plain words.",
    moments: [
      { id: "vendor", who: "Vendor", where: "Call", when: "Mon", quote: "Jo package pe amount hai, woh final hai, GST extra.", highlight: "woh final hai, GST extra", knot: "Decision", icon: "call" },
      { id: "ops", who: "Ops lead", where: "In person", when: "Tue", quote: "Delivery Friday tak ho jayegi, I'll confirm by evening.", highlight: "I'll confirm by evening", knot: "They promised", icon: "person" },
      { id: "team", who: "Team", where: "Meet", when: "Wed", quote: "Theek hai, launch next Monday, no more changes.", highlight: "launch next Monday", knot: "Decision", icon: "meet" },
      { id: "client", who: "Client", where: "Chai", when: "Wed", quote: "Budget thoda tight hai, can you do it in two phases?", highlight: "can you do it in two phases", knot: "Follow-up", icon: "coffee" },
      { id: "you", who: "You", where: "Voice note", when: "Thu", quote: "Client ko phase-wise quote bhejna hai by Friday.", highlight: "phase-wise quote bhejna hai by Friday", knot: "Promise", icon: "note" },
    ],
    question: "What did we agree with the vendor and client?",
    answer: "The vendor's package price is final, GST extra. Launch is next Monday, no more changes. The client wants two phases, and you owe them a phase-wise quote by Friday.",
    features: [
      { title: "Code-switching, handled", body: "Hindi and English in the same sentence are transcribed together, not forced into one language." },
      { title: "Speaker labels", body: "See who said what, then name speakers once and Reweave remembers them." },
      { title: "Decisions in any language", body: "Promises and decisions are picked out whether they were said in Hindi, English, or both." },
      { title: "Ask in plain words", body: "Ask your question in English and get the answer, with the conversation it came from." },
    ],
    faqs: [
      { q: "Does Reweave support Hinglish?", a: "Yes. Conversations that switch between Hindi and English mid-sentence are transcribed as they were spoken." },
      { q: "Can I record in person?", a: "Yes, on your Android phone. On a Mac or Linux computer, Reweave records your microphone and the computer's audio for calls." },
      { q: "Which languages can I ask questions in?", a: "Ask in plain English; Reweave answers from conversations in Hindi, English or a mix of both." },
      { q: "Is my audio kept on your servers?", a: "No. Audio sent for transcription is deleted from our servers as soon as processing finishes." },
    ],
    related: ["sales-field-meetings", "client-meetings-consultants", "networking-in-person-meetings"],
  },
  {
    slug: "bot-free-meeting-notes-mac-linux",
    visual: "desktop-sync",
    name: "Bot-free notes on Mac & Linux",
    audience: "Remote workers and engineers",
    icon: "laptop",
    title: "Bot-free meeting notes for Mac and Linux",
    metaTitle: "AI Meeting Notes Without a Bot, for Mac and Linux",
    metaDescription:
      "Reweave's desktop app records your mic and your computer's audio, so no bot joins the call. Runs on Mac and Linux, and syncs with your phone.",
    keyword: "AI note taker without bot",
    hook: "No bot in the call. Runs on Mac and Linux. Syncs to your phone.",
    lede: "A bot in the participant list changes how people talk. Reweave's desktop app listens from your own computer instead, so you can stay in the conversation and still keep every decision.",
    before:
      "You either type notes and half-listen, or invite a bot that everyone notices. On Linux, most note-takers don't run at all. And the meeting notes live on your laptop while the follow-ups happen on your phone.",
    after:
      "Reweave records your microphone and whatever your computer plays, so nothing joins the call. Turn on cloud sync (Reweave Pro) and the memory shows up on your phone; leave it off and it stays on that computer.",
    moments: [
      { id: "standup", who: "Standup", where: "Meet", when: "Mon", quote: "Decision: freeze the API until the migration lands.", highlight: "freeze the API until the migration lands", knot: "Decision", icon: "meet" },
      { id: "lead", who: "Tech lead", where: "Call", when: "Tue", quote: "Can you write up the rollback plan by Wednesday?", highlight: "write up the rollback plan by Wednesday", knot: "Promise", icon: "laptop" },
      { id: "design", who: "Design review", where: "Call", when: "Tue", quote: "We're dropping the onboarding carousel.", highlight: "dropping the onboarding carousel", knot: "Decision", icon: "laptop" },
      { id: "pm", who: "PM", where: "Meet", when: "Wed", quote: "Release moved to the 14th because of the migration.", highlight: "Release moved to the 14th", knot: "Date", icon: "meet" },
      { id: "you", who: "You", where: "Voice note", when: "Wed", quote: "Ask Sam for staging credentials before the write-up.", highlight: "Ask Sam for staging credentials", knot: "Follow-up", icon: "note" },
    ],
    question: "What do I need to do before the release?",
    answer: "Write the rollback plan by Wednesday; get staging credentials from Sam first. The API is frozen until the migration lands, and the release moved to the 14th.",
    features: [
      { title: "Nothing joins the call", body: "The desktop app records your microphone and the computer's audio, so the participant list stays the same." },
      { title: "Mac and Linux", body: "Native recorder for macOS 13+ and Linux, so the whole team can use the same tool." },
      { title: "Starts with the meeting", body: "Pick a meeting or paste its link and choose “Record on this computer”. The recorder starts and stops on its own, and you can pause any time." },
      { title: "Your phone has it too", body: "With cloud sync on (Reweave Pro), transcripts and summaries appear on your phone. With it off, everything stays on that computer." },
    ],
    faqs: [
      { q: "How does Reweave record without a bot?", a: "The desktop app captures your microphone and the audio your computer plays during the meeting. Nothing is added to the call." },
      { q: "Does it work on Linux?", a: "Yes. Reweave's desktop recorder runs on Mac (macOS 13 or later) and Linux." },
      { q: "Does it work with Zoom or Teams?", a: "The desktop recorder captures your computer's audio, so it doesn't depend on the call app. Calendar scheduling and transcript import are built around Google Meet today." },
      { q: "What syncs to my phone?", a: "Cloud sync is part of Reweave Pro. With it on, transcripts and summaries sync between devices. Audio never does. On Free, everything stays on the device that recorded it." },
    ],
    related: ["send-notetaker-to-meetings", "one-on-one-meetings", "hinglish-meeting-notes"],
  },
  {
    slug: "send-notetaker-to-meetings",
    visual: "send-bot",
    name: "Meetings you can't attend",
    audience: "People with more meetings than hours",
    icon: "bot",
    title: "Send Reweave to the meetings you can't attend",
    metaTitle: "Send an AI Notetaker to Meetings You Can't Attend",
    metaDescription:
      "Double-booked? Send Reweave to a Google Meet in your place. It records the whole call and tells you what was decided and what's expected of you.",
    keyword: "AI notetaker that attends meetings for you",
    hook: "Double-booked? Send Reweave and catch up in two minutes.",
    lede: "Two meetings at 3 pm and you can only be in one. Send Reweave to the other. It joins the Google Meet, records the whole conversation, and leaves you a memory of what was discussed, what was decided and what's now on your plate.",
    before:
      "You skip the vendor review to make the design review. Afterwards you ask around for what happened, get three different versions, and find out on Friday that someone expected an answer from you by Wednesday.",
    after:
      "Reweave Notes joins the meeting you can't make, as a visible participant. When the call ends, the memory is on your phone: the summary, the decisions, who said what, and anything someone asked of you.",
    moments: [
      { id: "priya", who: "Priya", where: "Meet", when: "3:04", quote: "Let's go with the annual contract, it's 12% cheaper.", highlight: "go with the annual contract", knot: "Decision", icon: "meet" },
      { id: "arjun", who: "Arjun", where: "Meet", when: "3:11", quote: "Can Tushar confirm the user count by Wednesday?", highlight: "confirm the user count by Wednesday", knot: "Follow-up", icon: "meet" },
      { id: "vendor", who: "Vendor", where: "Meet", when: "3:18", quote: "We'll send the revised quote tomorrow morning.", highlight: "send the revised quote tomorrow", knot: "They promised", icon: "meet" },
      { id: "priya2", who: "Priya", where: "Meet", when: "3:26", quote: "Security review has to finish before we sign.", highlight: "Security review has to finish", knot: "Deadline", icon: "meet" },
      { id: "arjun2", who: "Arjun", where: "Meet", when: "3:35", quote: "Let's regroup next Tuesday once we have the quote.", highlight: "regroup next Tuesday", knot: "Date", icon: "meet" },
    ],
    question: "What happened in the vendor review?",
    answer: "The team chose the annual contract (12% cheaper), pending a security review. The vendor sends a revised quote tomorrow. Arjun needs the user count from you by Wednesday.",
    features: [
      { title: "Be in two places", body: "Paste a Google Meet link, or pick the meeting from your calendar, and send “Reweave Notes” in your place." },
      { title: "Visible, never sneaky", body: "The bot asks to join like any guest and shows up in the participant list. Someone in the meeting admits it." },
      { title: "Who said what", body: "Speakers are named from the meeting, so the transcript reads like a conversation, not “Speaker 1, Speaker 2”." },
      { title: "What it means for you", body: "Decisions, deadlines and anything asked of you are pulled out, so a 40-minute call becomes a two-minute read." },
    ],
    faqs: [
      { q: "Do I need to be in the meeting?", a: "No. Send Reweave Notes to the Google Meet and it records the meeting without you. The memory appears in your app after the call." },
      { q: "Will people see the bot?", a: "Yes. It joins as a visible participant named “Reweave Notes”, and someone in the meeting has to admit it. Tell people it's there to take notes." },
      { q: "Which meeting apps does the bot join?", a: "Google Meet, for now. For other call apps, record from your Mac or Linux computer instead; nothing joins the call that way." },
      { q: "Is the bot included on the free plan?", a: "Sending the bot is a Pro feature. Recording on your phone or computer stays free to start, with 5,000 free tokens." },
      { q: "Can it join my calendar meetings automatically?", a: "You choose per meeting, and you can set a default. It never joins a meeting unless you've picked it." },
    ],
    related: ["bot-free-meeting-notes-mac-linux", "client-meetings-consultants", "one-on-one-meetings"],
  },
  {
    slug: "one-on-one-meetings",
    visual: "prep-brief",
    name: "1:1 meetings",
    audience: "Managers and team leads",
    icon: "users",
    title: "1:1 meeting notes that carry over to the next one",
    metaTitle: "1:1 Meeting Notes for Managers That Carry Over",
    metaDescription:
      "Keep each report's goals, concerns and open promises across 1:1s, hallway chats and calls. Get a brief before your next one-on-one.",
    keyword: "1:1 meeting notes",
    hook: "Start every 1:1 with what you both promised last time.",
    lede: "The most important things in a 1:1 are easy to forget: a worry mentioned in passing, a promise you made about a project. Reweave keeps each person's thread so you start the next one where you left off.",
    before:
      "You run eight 1:1s a week. Someone mentions they're stretched thin; you promise to look at their workload. Two weeks later, neither of you remembers whether it happened.",
    after:
      "Every 1:1, hallway chat and call with a person builds their page. Before you meet, open a brief with their open promises, recent concerns and what changed.",
    moments: [
      { id: "aisha1", who: "Aisha", where: "1:1", when: "Mon", quote: "I'm stretched across two projects and it's showing.", highlight: "stretched across two projects", knot: "Insight", icon: "person" },
      { id: "you1", who: "You", where: "1:1", when: "Mon", quote: "I'll talk to Vikram about moving the billing work.", highlight: "talk to Vikram about moving the billing work", knot: "Promise", icon: "person" },
      { id: "vikram", who: "Vikram", where: "Hallway", when: "Wed", quote: "Billing can move to my team from next sprint.", highlight: "Billing can move to my team", knot: "Decision", icon: "coffee" },
      { id: "aisha2", who: "Aisha", where: "Meet", when: "Thu", quote: "I'd like to lead the next customer workshop.", highlight: "lead the next customer workshop", knot: "Insight", icon: "meet" },
      { id: "you2", who: "You", where: "Voice note", when: "Fri", quote: "Check with Neha if Aisha can run the March workshop.", highlight: "if Aisha can run the March workshop", knot: "Follow-up", icon: "note" },
    ],
    question: "What should I bring to my 1:1 with Aisha?",
    answer: "Tell her billing moves to Vikram's team next sprint, which you promised to sort out. She wants to lead a customer workshop; check with Neha about March first.",
    features: [
      { title: "A page for every person", body: "Everything someone said across 1:1s, meetings and chats builds up on their person page." },
      { title: "Brief before you meet", body: "Open a prep brief: open promises both ways, recent concerns, and what's changed since last time." },
      { title: "Promises both ways", body: "See what you promised your report and what they promised you, so follow-through is visible." },
      { title: "Private by default", body: "Stored on your device. Cloud sync is off until you turn it on." },
    ],
    faqs: [
      { q: "Can I prepare for a 1:1 with Reweave?", a: "Yes. Open the person's page for a brief with open promises, recent decisions and what's changed since you last spoke." },
      { q: "Is it okay to record 1:1s?", a: "Only with the other person's agreement. Tell them you're recording and why; many managers record only the parts they agree on." },
      { q: "Where are these conversations stored?", a: "On your device. If you turn on cloud sync (Reweave Pro), transcripts and summaries (never audio) sync to your other devices." },
      { q: "Do I have to tag or file anything?", a: "No. Reweave works out who was in the conversation and what matters; you just approve what it keeps." },
    ],
    related: ["client-meetings-consultants", "send-notetaker-to-meetings", "networking-in-person-meetings"],
  },
  {
    slug: "networking-in-person-meetings",
    visual: "who-is-this",
    name: "Networking & in-person meetings",
    audience: "People who meet a lot of people",
    icon: "coffee",
    title: "Remember what people told you, long after the coffee",
    metaTitle: "Remember What People Told You | In-Person Conversations",
    metaDescription:
      "Record in-person conversations on your phone, remember who said what, and get a brief before you meet someone again. No bot, no typing.",
    keyword: "remember what people told you",
    hook: "Meet someone twice and pick up exactly where you left off.",
    lede: "Events, coffee chats, introductions. The details people share (a launch date, a name to call, a favour you offered) fade fast. Reweave remembers them for you, person by person.",
    before:
      "You meet someone great at an event and promise an intro. A month later they message you, and you can't remember their company, what they needed, or who you said you'd connect them with.",
    after:
      "Each conversation is captured on your phone and tied to the person. Before you meet again, Reweave reminds you what they told you and what you offered.",
    moments: [
      { id: "event", who: "Karan", where: "Meetup", when: "Sat", quote: "We're hiring our first designer in January.", highlight: "hiring our first designer in January", knot: "Insight", icon: "users" },
      { id: "you1", who: "You", where: "Meetup", when: "Sat", quote: "I'll introduce you to Tara, she's looking for exactly that.", highlight: "introduce you to Tara", knot: "Promise", icon: "person" },
      { id: "coffee", who: "Karan", where: "Coffee", when: "Tue", quote: "Our seed round closes end of February.", highlight: "seed round closes end of February", knot: "Date", icon: "coffee" },
      { id: "tara", who: "Tara", where: "Call", when: "Wed", quote: "Happy to talk, but only for remote roles.", highlight: "only for remote roles", knot: "Follow-up", icon: "call" },
      { id: "you2", who: "You", where: "Voice note", when: "Wed", quote: "Ask Karan if the designer role can be remote.", highlight: "Ask Karan if the designer role can be remote", knot: "Follow-up", icon: "note" },
    ],
    question: "What do I owe Karan?",
    answer: "An intro to Tara for his first designer hire in January. Tara only wants remote roles, so ask Karan if it can be remote first. His seed round closes end of February.",
    features: [
      { title: "Record on your phone", body: "Tap record when the conversation starts. Reweave transcribes it and works out who you spoke with." },
      { title: "People, not files", body: "Conversations attach to the person, so you see everything someone told you on one page." },
      { title: "“Who is this?”", body: "Name an unknown speaker once and Reweave links them to the right person from then on." },
      { title: "Ask before you meet", body: "“What do I owe Karan?” gets you the intro you offered and the context around it." },
    ],
    faqs: [
      { q: "Is it legal to record conversations in person?", a: "It depends on where you are. Many places require everyone's consent. Tell people you're recording, and don't record where it isn't allowed." },
      { q: "Do I need to take notes too?", a: "No. Reweave picks out promises, dates and follow-ups for you; you review and approve what it keeps." },
      { q: "Where are my recordings stored?", a: "Recordings made on your phone keep their audio on your phone. Transcripts stay on your device unless you turn on cloud sync." },
      { q: "Is there an iPhone app?", a: "Not yet. Reweave runs on Android phones and on Mac and Linux computers." },
    ],
    related: ["founder-customer-discovery", "one-on-one-meetings", "voice-notes-ideas"],
  },
  {
    slug: "voice-notes-ideas",
    visual: "idea-board",
    name: "Voice notes & ideas",
    audience: "Anyone who thinks on the move",
    icon: "lightbulb",
    title: "Voice notes that turn into organised ideas and follow-ups",
    metaTitle: "Voice Notes to Organised Ideas & Follow-ups",
    metaDescription:
      "Record ideas while walking or driving. Reweave turns voice notes into follow-ups and connects them to your meetings, so nothing stays buried.",
    keyword: "voice notes to organized ideas",
    hook: "Say it on the walk home. Find it when it matters.",
    lede: "Ideas show up when you're walking, driving or between meetings. Reweave turns your voice notes into ideas and follow-ups, and connects them to the conversations they're about.",
    before:
      "You record a voice note with a great idea. It sits in a list of forty untitled recordings. When you need it, you remember having the idea, but not what it was.",
    after:
      "Every voice note is transcribed and woven in with your meetings. Ask “what was that idea about onboarding?” and get it back, along with the meeting that sparked it.",
    moments: [
      { id: "walk", who: "You", where: "Voice note", when: "Mon", quote: "What if onboarding started with one question, not a form?", highlight: "onboarding started with one question", knot: "Idea", icon: "note" },
      { id: "sync", who: "Team", where: "Meet", when: "Tue", quote: "Half of new users drop off at the signup form.", highlight: "drop off at the signup form", knot: "Insight", icon: "meet" },
      { id: "drive", who: "You", where: "Voice note", when: "Wed", quote: "Remind Leela to pull the signup funnel numbers.", highlight: "pull the signup funnel numbers", knot: "Follow-up", icon: "note" },
      { id: "coffee", who: "Leela", where: "Coffee", when: "Thu", quote: "I'll have the funnel numbers by Monday.", highlight: "funnel numbers by Monday", knot: "They promised", icon: "coffee" },
      { id: "night", who: "You", where: "Voice note", when: "Thu", quote: "Prototype the one-question onboarding this weekend.", highlight: "Prototype the one-question onboarding", knot: "Promise", icon: "note" },
    ],
    question: "Where did my onboarding idea get to?",
    answer: "You want onboarding to start with one question, because half of new users drop off at the signup form. Leela is sending funnel numbers by Monday, and you planned a prototype this weekend.",
    features: [
      { title: "Record in a tap", body: "Capture a thought in seconds on your phone; Reweave transcribes it and finds the idea or task inside." },
      { title: "Connected to your meetings", body: "A voice note about onboarding sits next to the meeting about onboarding, not in a separate list." },
      { title: "Follow-ups you'll see", body: "“Remind Leela…” becomes a follow-up you can track, not a buried recording." },
      { title: "Ask, don't scroll", body: "Search by meaning: ask about the idea and get it back with where it came from." },
    ],
    faqs: [
      { q: "How is this different from my phone's voice recorder?", a: "A recorder saves audio. Reweave transcribes it, finds the ideas and follow-ups, and connects them to your other conversations so you can ask about them later." },
      { q: "Can I record while driving or walking?", a: "Yes, tap record on your phone. Please keep your eyes on the road and use it hands-free where required." },
      { q: "Do voice notes stay private?", a: "Yes. They're stored on your device, and the audio stays on your phone." },
      { q: "What does it cost?", a: "Recording and your ideas are free to start, with 5,000 free tokens and prepaid top-ups after that. Reweave Pro adds sync between your phone and computer, and unlimited folders." },
    ],
    related: ["founder-customer-discovery", "networking-in-person-meetings", "one-on-one-meetings"],
  },
];

export function listUseCases(): UseCase[] {
  return useCases;
}

export function getUseCase(slug: string): UseCase | undefined {
  return useCases.find((useCase) => useCase.slug === slug);
}

/** Audience mid-sentence ("For founders"), keeping acronyms like B2B intact. */
export function audienceInSentence(useCase: UseCase): string {
  return useCase.audience.charAt(0).toLowerCase() + useCase.audience.slice(1);
}

/** <title>: brand suffix only while the whole title still fits in a search result. */
export function pageTitle(useCase: UseCase): string {
  const branded = `${useCase.metaTitle} | Reweave`;
  return branded.length <= 65 ? branded : useCase.metaTitle;
}

/** Share card rendered by scripts/og/render.sh (1200×630). */
export function shareImageFor(useCase: UseCase) {
  return {
    url: `/og/use-cases/${useCase.slug}.png`,
    width: 1200,
    height: 630,
    alt: `${useCase.name}: ${useCase.hook}`,
  };
}
