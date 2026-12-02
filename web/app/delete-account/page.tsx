import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { contactEmail } from "@/lib/legal";

const description = "How to delete your Reweave account and data.";

export const metadata: Metadata = {
  title: "Delete your account",
  description,
  alternates: { canonical: "/delete-account" },
  /* Required by Google Play and linked from the app, but not something to rank for. */
  robots: { index: false, follow: true },
  openGraph: { type: "website", url: "/delete-account", title: "Delete your Reweave account", description },
};

export default function DeleteAccount() {
  const subject = encodeURIComponent("Delete my Reweave account");
  return (
    <LegalPage label="Account" title="Delete your account">
      <p>You can delete your Reweave data yourself in the app, or ask us to delete your whole account.</p>

      <h2>Delete data in the app</h2>
      <ul>
        <li><strong>A single memory:</strong> open it and choose Delete. It is removed from the device and, with sync on, from the cloud.</li>
        <li><strong>Everything in the cloud:</strong> Settings → Cloud sync → turn it off and choose &ldquo;Delete cloud copy&rdquo;. Memories on your devices are kept.</li>
        <li><strong>Everything on a device:</strong> uninstall the app. Recordings and memories stored only on that device are removed with it.</li>
      </ul>

      <h2>Delete your whole account</h2>
      <p>
        Email <a href={`mailto:${contactEmail}?subject=${subject}`}>{contactEmail}</a> from the email address you
        sign in with, with the subject &ldquo;Delete my Reweave account&rdquo;. We will confirm and delete your
        account within 30 days.
      </p>
      <p>This deletes:</p>
      <ul>
        <li>your account and profile (name, email, Google account link);</li>
        <li>cloud-synced memories, folders and profile details;</li>
        <li>meeting recordings and results stored on our servers, and Google Calendar/Meet connections;</li>
        <li>your token wallet balance and push notification registrations.</li>
      </ul>
      <p>
        We keep only what the law requires: records of purchases and payments, for accounting and tax purposes.
        An active Reweave Pro subscription is cancelled as part of deletion; unused tokens are not refunded.
      </p>
    </LegalPage>
  );
}
