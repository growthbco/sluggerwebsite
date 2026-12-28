"use client";

import { useState } from "react";
import { carrierFor, trackingUrlForCarrier } from "@/lib/tracking";

/** Admin-side tracking display: carrier badge + clickable carrier link + a
 *  copy button, plus the reprint-label link when a Shippo PDF is on file. */
export function TrackingInfo({
  trackingNumber,
  labelUrl,
  carrier,
  panel = false,
}: {
  trackingNumber: string;
  labelUrl?: string | null;
  carrier?: string | null;
  panel?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const service = carrier?.trim() || carrierFor(trackingNumber);

  async function copy() {
    try {
      await navigator.clipboard.writeText(trackingNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <span className={panel ? "flex min-w-0 flex-wrap items-center gap-2" : "inline-flex flex-wrap items-center gap-1.5"}>
      <a
        href={trackingUrlForCarrier(trackingNumber, service)}
        target="_blank"
        rel="noopener noreferrer"
        title={`Track on ${service}`}
        className={panel ? "w-full text-xs text-foreground underline decoration-dotted underline-offset-4 [overflow-wrap:anywhere] hover:text-brand" : "text-xs display text-sky-400 underline decoration-dotted underline-offset-2 hover:text-sky-300"}
      >
        {service} {trackingNumber}
      </a>
      <button
        type="button"
        onClick={copy}
        title="Copy tracking number"
        className={panel ? "min-h-8 text-xs text-muted hover:text-foreground" : "text-[10px] display text-muted border border-line px-1.5 py-0.5 hover:border-brand/50 hover:text-foreground"}
      >
        {copied ? "Copied" : panel ? "Copy tracking" : "⧉ copy"}
      </button>
      {labelUrl && (
        <a
          href={labelUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Reprint the shipping label"
          className={panel ? "ml-auto inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-brand hover:underline" : "text-[10px] display text-brand border border-brand/40 px-1.5 py-0.5 hover:bg-brand/10"}
        >
          {panel ? "Reprint label ↗" : "Label"}
        </a>
      )}
    </span>
  );
}
