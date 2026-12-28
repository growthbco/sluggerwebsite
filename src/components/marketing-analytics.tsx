"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { Analytics } from "@vercel/analytics/next";
import { analyticsPath, marketingEnabled, recordNavigation } from "@/lib/marketing-analytics";

export function MarketingAnalytics() {
  const pathname = usePathname();
  useEffect(() => {
    if (/^\/(admin|designer)(\/|$)/.test(pathname)) {
      try { localStorage.setItem("slugger_analytics_staff", "1"); } catch {}
    }
    try { recordNavigation(); } catch {}
  }, [pathname]);

  return <Analytics beforeSend={(event) => {
    if (!marketingEnabled()) return null;
    try {
      const url = new URL(event.url);
      const path = analyticsPath(url.pathname);
      return path ? { ...event, url: url.origin + path } : null;
    } catch { return null; }
  }} />;
}
