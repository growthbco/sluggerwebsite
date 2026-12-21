"use client";

import { useRef, useState } from "react";
import { DESIGN_REPLY_LIMIT } from "@/lib/customer-text-review";
import { CustomerTextReview } from "./customer-text-review";

type Reply = {
  enabled: boolean;
  requestKey: string;
  recipient: string;
  draft: string;
  attachments: string[];
  busy: boolean;
  error: string;
  setError: (value: string) => void;
  deliver: (text: string, reviewed: boolean) => Promise<boolean>;
};

// Both the design page and the inbox (including Enter) use this same send gate.
// Never apply an edited suggestion to a different request, draft or file set.
export function useDesignReplyReview({
  enabled, requestKey, recipient, draft, attachments, busy, error, setError, deliver,
}: Reply) {
  const [review, setReview] = useState<string | null>(null);
  const sending = useRef(new Set<string>());
  const text = draft.trim();
  const required = enabled && !!text;
  const key = required ? JSON.stringify([requestKey, draft, attachments]) : null;
  const reviewing = !!key && review === key;

  async function submit(confirmed?: string) {
    if (busy || sending.current.has(requestKey) || (!text && !attachments.length)) return;
    if (confirmed !== undefined) {
      if (!reviewing || !confirmed.trim() || confirmed.length > DESIGN_REPLY_LIMIT) return;
    } else if (required) {
      if (text.length > DESIGN_REPLY_LIMIT) {
        setError("Please shorten your reply to 2,000 characters before review.");
        return;
      }
      setError("");
      setReview(key);
      return;
    }

    sending.current.add(requestKey);
    try {
      const sent = await deliver(confirmed ?? text, confirmed !== undefined);
      if (sent && reviewing) setReview(current => current === key ? null : current);
    } finally {
      sending.current.delete(requestKey);
    }
  }

  const dialog = reviewing && (
    <CustomerTextReview
      original={text}
      channel="Design reply"
      recipient={recipient}
      attachments={attachments.length}
      busy={busy}
      error={error}
      onCancel={() => { setReview(null); setError(""); }}
      onSend={submit}
    />
  );
  return { required, dialog, send: () => submit() };
}
