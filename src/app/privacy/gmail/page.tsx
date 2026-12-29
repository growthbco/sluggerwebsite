import type { Metadata } from "next";

export const metadata: Metadata = {
  alternates: { canonical: "/privacy/gmail" },
  title: "Slugger Owner Inbox | Gmail privacy",
  description: "How Slugger Athletics uses Gmail in its internal order dashboard.",
};

export default function GmailPrivacyPage() {
  return (
    <article className="shop-policy mx-auto max-w-3xl px-4 py-14 sm:px-6">
      <h1 className="display text-4xl text-foreground">Slugger Owner Inbox</h1>
      <div className="mt-6 space-y-5 leading-relaxed text-muted">
        <p>
          Slugger Athletics uses this internal Gmail connection to help the owner answer customer email.
          Customers do not need to connect a Google account. This notice supplements our{" "}
          <a className="underline" href="/privacy">privacy policy</a>.
        </p>
        <h2 className="display text-xl text-foreground">Mailbox access</h2>
        <p>
          With the owner’s permission, Slugger’s server reads the connected business email address,
          message headers, conversation text, labels and attachments from Gmail. These support search,
          conversation history, reply reminders and file downloads. We compare an email address with
          order and design contacts to show related records to the owner.
          Gmail sends a reply and any selected files when the owner reviews the message and selects Send.
          This integration does not delete messages or change read status.
        </p>
        <h2 className="display text-xl text-foreground">Processing and storage</h2>
        <p>
          Our website host, Vercel, processes requests for the dashboard. The inbox does not store a
          copy of the mailbox in the order database. When the owner loads messages, we may record the date of a matching customer reply on an active design request so staff can pause reminders. This record contains no email content or attachments. Unsent drafts stay in the open page until sent,
          disconnected or reloaded. Sent messages remain in Gmail and downloaded files remain on the
          device until removed. The connection uses an encrypted browser cookie tied to the owner’s
          login for up to 30 days.
        </p>
        <p>
          If the owner chooses Polish with AI, Slugger sends the text entered in the reply box to
          Anthropic for suggested edits. We do not automatically include the conversation, attachments
          or matched records. Anything pasted into the draft may be included. We do not sell Gmail
          data or use it for advertising.
        </p>
        <h2 className="display text-xl text-foreground">Disconnecting Gmail</h2>
        <p>
          Selecting Disconnect or signing out clears the connection in this browser. The owner can
          revoke the app’s access from{" "}
          <a className="underline" href="https://myaccount.google.com/connections">Google Account connections</a>.
          For privacy or deletion requests, contact{" "}
          <a className="underline" href="mailto:apparel@sluggerathletics.com">apparel@sluggerathletics.com</a>.
        </p>
      </div>
    </article>
  );
}
