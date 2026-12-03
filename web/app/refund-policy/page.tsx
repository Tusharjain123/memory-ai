import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { contactEmail } from "@/lib/legal";

const description = "How to cancel Reweave Pro and when you can get a refund for Pro or token packs.";

export const metadata: Metadata = {
  title: "Refund & Cancellation Policy",
  description,
  alternates: { canonical: "/refund-policy" },
  openGraph: { type: "website", url: "/refund-policy", title: "Reweave Refund & Cancellation Policy", description },
};

/** Days after a first Pro charge or a token-pack purchase in which a refund can be requested. */
const REFUND_WINDOW_DAYS = 7;

export default function RefundPolicy() {
  const subject = encodeURIComponent("Reweave refund request");
  const mail = <a href={`mailto:${contactEmail}?subject=${subject}`}>{contactEmail}</a>;
  return (
    <LegalPage label="Billing" title="Refund & Cancellation Policy">
      <p>
        We want paying for Reweave to feel safe. This page explains how to cancel and when you can get your money back.
        Payments are processed by Dodo Payments, our merchant of record, and refunds go back through them.
      </p>

      <h2>Cancelling Reweave Pro</h2>
      <ul>
        <li>Cancel anytime in the app: Settings → Your plan → Manage subscription.</li>
        <li>Pro stays active until the end of the period you&apos;ve already paid for, then your account moves to Free.</li>
        <li>Your memories are kept. Cloud sync and the meeting bot stop when Pro ends.</li>
      </ul>

      <h2>Refunds for Reweave Pro</h2>
      <ul>
        <li>
          <strong>First payment:</strong> if Pro isn&apos;t right for you, ask for a full refund within{" "}
          {REFUND_WINDOW_DAYS} days of your first charge.
        </li>
        <li>
          <strong>Renewals:</strong> we don&apos;t give partial or pro-rated refunds for renewals. Cancel before the
          renewal date to avoid the next charge.
        </li>
      </ul>

      <h2>Refunds for token packs</h2>
      <ul>
        <li>
          A token pack can be refunded within {REFUND_WINDOW_DAYS} days of purchase if none of its tokens have been
          used.
        </li>
        <li>Tokens that have been used to process recordings can&apos;t be refunded.</li>
        <li>
          Deleting your account removes your token balance. Ask for any refund you&apos;re owed before you delete it.
        </li>
      </ul>

      <h2>Mistakes and problems</h2>
      <p>We always refund, whatever the timing, if:</p>
      <ul>
        <li>you were charged twice or charged the wrong amount;</li>
        <li>you paid but your Pro plan or tokens never arrived and we can&apos;t fix it;</li>
        <li>a fault on our side stopped you from using what you paid for.</li>
      </ul>

      <h2>How to ask for a refund</h2>
      <p>
        Email {mail} from the address on your Reweave account. Include the date and amount of the payment, or forward
        the receipt. We reply within 2 business days. Approved refunds go back to your original payment method,
        usually within 5–10 business days, depending on your bank.
      </p>
    </LegalPage>
  );
}
