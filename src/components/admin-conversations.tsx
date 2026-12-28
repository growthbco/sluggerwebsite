"use client";

import { useState } from "react";
import { AdminTextsInbox } from "@/components/admin-texts-inbox";
import { AdminEmailInbox } from "@/components/admin-email-inbox";
import dynamic from "next/dynamic";

const GmailInbox = dynamic(() => import("./gmail-inbox").then(module => module.GmailInbox));
type Tab = "texts" | "email" | "gmail";

/** Keep private Gmail separate from the shared shop line and design threads. */
export function AdminConversations({
  initialTab = "texts",
  showGmail = false,
  gmailError,
  initialPhone,
  initialName,
  initialEmail,
  initialOpen,
  currentUserName,
  reviewTexts = false,
  restricted = false,
}: {
  initialTab?: Tab;
  showGmail?: boolean;
  gmailError?: string;
  initialPhone?: string;
  initialName?: string;
  initialEmail?: string;
  initialOpen?: string;
  currentUserName: string;
  reviewTexts?: boolean;
  restricted?: boolean;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [visitedGmail, setVisitedGmail] = useState(initialTab === "gmail");
  const tabs: Tab[] = showGmail ? ["texts", "email", "gmail"] : ["texts", "email"];

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3 border-b border-line">
        <div className="flex items-center gap-3 sm:gap-6">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tab === t}
              onClick={() => { setTab(t); if (t === "gmail") setVisitedGmail(true); }}
              className={`relative min-h-[44px] px-1 pb-3 pt-2 text-sm outline-none transition-colors focus-visible:ring-1 focus-visible:ring-brand ${tab === t ? "text-brand" : "text-muted hover:text-foreground"}`}
            >
              <span className="display">
                {t === "texts" ? "Text messages" : t === "gmail" ? "Gmail" : showGmail ? "Design email" : "Email"}
              </span>
              {tab === t && (
                <span
                  className="absolute inset-x-0 bottom-[-1px] h-0.5 bg-brand"
                  aria-hidden="true"
                />
              )}
            </button>
          ))}
        </div>
        <p className="hidden text-xs text-muted md:block">
          {tab === "texts"
            ? "(352) 414-7270 · SMS, WhatsApp and internal notes"
            : tab === "gmail" ? "Private · Owner only" : "Design-request email threads"}
        </p>
      </div>

      {showGmail && visitedGmail && <div hidden={tab !== "gmail"}>
        <GmailInbox active={tab === "gmail"} connectionError={gmailError} />
      </div>}
      <div className={tab === "texts" ? "" : "hidden"}>
        <AdminTextsInbox
          reviewTexts={reviewTexts}
          initialPhone={initialPhone}
          initialName={initialName}
          restricted={restricted}
        />
      </div>
      <div className={tab === "email" ? "" : "hidden"}>
        <AdminEmailInbox
          reviewReplies={reviewTexts}
          initialOpen={initialOpen}
          initialEmail={initialEmail}
          currentUserName={currentUserName}
          restricted={restricted}
        />
      </div>
    </div>
  );
}
