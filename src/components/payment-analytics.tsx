"use client";

import { useEffect } from "react";
import { trackConfirmedPayment, marketingEnabled } from "@/lib/marketing-analytics";

export function PaymentAnalytics() {
  useEffect(() => {
    if (!marketingEnabled()) return;
    const sessionId = new URLSearchParams(window.location.search).get("session_id");
    if (!sessionId || !/^cs_live_[A-Za-z0-9]{16,220}$/.test(sessionId)) return;
    let cancelled = false;
    void fetch("/api/analytics/payment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    }).then(r => r.ok ? r.json() : null).then(data => {
      if (!cancelled && data?.payment) trackConfirmedPayment(data.payment);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return null;
}
