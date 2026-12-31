"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

// Only the owner browser can verify the latest Gmail activity. Skip refreshes
// and repeated visits in the same hour. The server always selects the records.
export function DesignCleanupStatus() {
  const router = useRouter();
  const [status, setStatus] = useState<"connect" | "paused" | null>(null);
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const key = "slugger.designCleanup.checkedAt";
        const last = Number(sessionStorage.getItem(key));
        if (last > 0 && Date.now() - last < 3_600_000) return;
        const res = await fetch("/api/admin/gmail/design-cleanup", { method: "POST" });
        const result = await res.json();
        if (cancelled) return;
        if (result.connect) setStatus("connect");
        else if (!res.ok || result.paused || result.unavailable) setStatus("paused");
        else sessionStorage.setItem(key, String(Date.now()));
        if (result.archived > 0) router.refresh();
      } catch {
        if (!cancelled) setStatus("paused");
      }
    };
    const timer = window.setTimeout(check, 750);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [router]);
  if (!status) return null;
  return (
    <p role="status" className="mb-3 text-sm text-muted">
      {status === "connect"
        ? <>Automatic archiving is paused. <Link href="/admin/texts?tab=gmail" className="text-brand underline">Connect Gmail</Link> to check for customer replies.</>
        : "Some activity checks were unavailable. Those requests stayed open."}
    </p>
  );
}
