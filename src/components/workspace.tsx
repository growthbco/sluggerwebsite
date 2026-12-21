"use client";

import { useState, type ReactNode } from "react";
import "./workspace.css";

export function Workspace({ children, admin = false, initialDark }: {
  children: ReactNode; admin?: boolean; initialDark: boolean;
}) {
  const [compact, setCompact] = useState(false);
  const [dark, setDark] = useState(initialDark);
  function changeTheme() {
    document.cookie = "slugger-workspace=" + (dark ? "light" : "dark") + "; Path=/; Max-Age=31536000; SameSite=Lax";
    setDark(!dark);
  }
  return <div className={admin ? "crm admin-shell flex flex-col lg:flex-row min-h-screen" : "crm crm-customer min-h-screen"} data-compact={compact} data-theme={dark ? "dark" : "light"}>
    <div className="crm-toolbar">
      {admin && <button type="button" className="crm-collapse" aria-label={compact ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!compact} onClick={() => setCompact(!compact)}>☰</button>}
      <span>{admin ? "Slugger Athletics  /  Workspace" : "Slugger Athletics  /  Team orders"}</span>
      <button type="button" onClick={changeTheme} aria-label="Dark mode" aria-pressed={dark}>
        {dark ? "☀  Light mode" : "☾  Dark mode"}
      </button>
    </div>
    {children}
  </div>;
}
