import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { contactEmail } from "@/lib/legal";

const description = "How Reweave handles your recordings, memories and account data.";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description,
  alternates: { canonical: "/privacy" },
  openGraph: { type: "website", url: "/privacy", title: "Reweave Privacy Policy", description },
};

export default function PrivacyPolicy() {
  const mail = <a href={`mailto:${contactEmail}`}>{contactEmail}</a>;
  return (
    <LegalPage label="Privacy" title="Privacy Policy">
      <p>
        Reweave turns your conversations into memories you can search and ask about. This policy explains what we
        collect when you use the Reweave apps for Android, macOS, Linux and the web, why, who helps us process it,
        and the choices you have. Questions: {mail}.
      </p>

      <h2>The short version</h2>
      <ul>
        <li>Your memories live on your devices. Cloud sync is off unless you turn it on.</li>
        <li>Recordings are sent to our servers only to be transcribed and turned into a memory.</li>
        <li>We don&apos;t sell your data, show ads, or use your conversations to train AI models.</li>
        <li>You can delete your data at any time; see <a href="/delete-account">Delete your account</a>.</li>
      </ul>

      <h2>What we collect</h2>
      <h3>Account information</h3>
      <p>
        You sign in with Google. We receive your name, email address and Google account ID, and use them to identify
        your account. You can also add optional profile details, such as a phone number, which stay on your device
        unless cloud sync is on.
      </p>

      <h3>Recordings and memories</h3>
      <p>
        When you record, Reweave captures audio from your microphone and, on a computer, the audio your computer
        plays (for example, the other side of a call). Recordings are stored on your device. To create a memory, the
        recording is uploaded to our servers, transcribed, and summarized into notes, people, promises and other
        details. The finished memory is delivered back to your device. Original audio stays on the device that
        recorded it and is not synced.
      </p>

      <h3>Meetings and the meeting bot</h3>
      <p>
        If you connect Google Calendar, we read your upcoming events and Google Meet links (read-only) so you can
        choose how to record them. If you send the Reweave meeting bot to a Google Meet, it joins as a visible
        participant, records the meeting audio, and the recording is processed into a memory the same way. Please
        tell the other participants you are recording; the bot also shows that it is taking notes. When you connect
        Google Meet, we may also read transcripts of your meetings, which we keep for up to 30 days.
      </p>

      <h3>Cloud sync (optional)</h3>
      <p>
        If you turn on cloud sync (a Reweave Pro feature), your memories, folders and profile details are stored on
        our servers so they appear on all your devices. Turning it off stops syncing; you can also delete the cloud
        copy from the app.
      </p>

      <h3>Purchases</h3>
      <p>
        Reweave Pro and token top-ups are paid through Dodo Payments, which acts as the merchant of record and
        handles your card or UPI details. We receive a record of the purchase (what was bought, amount, status), not
        your full payment details.
      </p>

      <h3>Device and technical data</h3>
      <p>
        We store a device identifier and device name so recordings and notifications reach the right device, and a
        push notification token if you allow notifications. Our servers keep standard logs (such as IP address and
        request times) for security and troubleshooting. We do not use advertising trackers.
      </p>

      <h3>Crash reports</h3>
      <p>
        When the app crashes or hits an unexpected error, it sends a technical report (the error, where in the code
        it happened, the app version and device type) so we can fix it. Reports never include your recordings,
        transcripts, questions, memories, account details or IP address, and we don&rsquo;t record what was on your
        screen. You can turn crash reports off in Settings &rarr; Privacy.
      </p>

      <h3>Usage data (optional, off until you allow it)</h3>
      <p>
        The app asks whether you want to share anonymous usage data, and sends none unless you say yes. If you do,
        it sends counts of what you use, such as &ldquo;a recording finished&rdquo;, &ldquo;a question was
        answered&rdquo; or &ldquo;cloud sync was turned on&rdquo;, with coarse details like the app version, the
        platform, a duration range or whether an answer was found. It never sends your recordings, transcripts,
        questions, answers, memories, or the names, titles or links in them. Usage data is linked to a random
        identifier, or to a one-way hash of your account id when you are signed in, never to your email. You can
        turn it off anytime in Settings &rarr; Privacy, and nothing more is sent after that.
      </p>

      <h2>How we use your data</h2>
      <ul>
        <li>To record, transcribe and summarize your conversations into memories, and answer your questions about them.</li>
        <li>To sync your memories across devices when you turn cloud sync on.</li>
        <li>To run your account, wallet, subscription and purchases.</li>
        <li>To send notifications you allowed, such as &ldquo;Memory ready&rdquo;.</li>
        <li>To keep the service secure, prevent abuse, and fix problems.</li>
      </ul>
      <p>We do not sell your personal data and do not use your recordings or memories to train AI models.</p>

      <h2>Who processes your data for us</h2>
      <p>We use these service providers, which process data only to provide their service to us:</p>
      <ul>
        <li><strong>Deepgram</strong>: speech-to-text transcription of recordings.</li>
        <li><strong>OpenAI</strong>: summarizing transcripts into memories and answering questions (API data is not used to train their models).</li>
        <li><strong>Supabase</strong>: account sign-in and database, including cloud-synced data.</li>
        <li><strong>Oracle Cloud</strong>: our servers, including the meeting bot.</li>
        <li><strong>Google</strong>: sign-in, and Calendar/Meet access when you connect them.</li>
        <li><strong>Dodo Payments</strong>: payments and subscriptions.</li>
        <li><strong>Expo and Firebase Cloud Messaging</strong>: delivering push notifications.</li>
        <li><strong>PostHog</strong> (EU region): usage data, only if you allow it in the app.</li>
        <li><strong>Sentry</strong> (EU region): crash reports, unless you turn them off in the app.</li>
      </ul>
      <p>
        We may also disclose information if required by law, or to protect the rights and safety of our users and
        Reweave.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Data on your devices stays until you delete it or remove the app.</li>
        <li>Recordings sent for processing are kept only as long as needed to create and deliver the memory. A finished memory waits on our servers for up to 72 hours until your device saves it.</li>
        <li>Cloud-synced data stays until you delete it, delete the cloud copy, or delete your account.</li>
        <li>Google Meet transcripts are kept for up to 30 days.</li>
        <li>Purchase records are kept as long as required for accounting and tax law.</li>
      </ul>

      <h2>Your choices and rights</h2>
      <ul>
        <li>Delete any memory in the app; it is removed from your device and, with sync on, from the cloud.</li>
        <li>Turn cloud sync off, and delete the cloud copy, in Settings.</li>
        <li>Disconnect Google Calendar and Meet at any time in Settings.</li>
        <li>Ask for a copy of your data, a correction, or deletion of your account by writing to {mail}.</li>
      </ul>
      <p>
        Depending on where you live (for example under India&apos;s Digital Personal Data Protection Act or the GDPR),
        you may have further rights, including to object to processing or complain to a data protection authority.
        Write to us and we will respond within 30 days.
      </p>

      <h2>Security</h2>
      <p>
        Data is encrypted in transit (HTTPS). Access to our servers and databases is restricted, and payment details
        are handled by Dodo Payments, not by us. No system is perfectly secure, but we work to protect your data.
      </p>

      <h2>Children</h2>
      <p>Reweave is not intended for children under 16, and we do not knowingly collect their data.</p>

      <h2>Changes</h2>
      <p>
        If we change this policy, we will update the date above and, for significant changes, let you know in the
        app.
      </p>

      <h2>Contact</h2>
      <p>For privacy questions or requests, write to {mail}.</p>
    </LegalPage>
  );
}
