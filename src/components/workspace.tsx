"use client";

import { createContext, useState, type ReactNode } from "react";
import "./workspace.css";

export const WorkspaceControls = createContext<{
  compact: boolean; dark: boolean; toggleRail: () => void; changeTheme: () => void;
} | null>(null);

export function Workspace({ children, admin = false, initialDark }: {
  children: ReactNode; admin?: boolean; initialDark: boolean;
}) {
  const [compact, setCompact] = useState(false);
  const [dark, setDark] = useState(initialDark);
  function changeTheme() {
    document.cookie = "slugger-workspace=" + (dark ? "light" : "dark") + "; Path=/; Max-Age=31536000; SameSite=Lax";
    setDark(!dark);
  }
  return <div className={admin ? "crm admin-shell min-h-screen" : "crm crm-customer min-h-screen"} data-compact={compact} data-theme={dark ? "dark" : "light"}>
    {admin ? <WorkspaceControls.Provider value={{ compact, dark, changeTheme, toggleRail: () => setCompact(c => !c) }}>
      {children}
    </WorkspaceControls.Provider> : <>
      <div className="crm-toolbar">
        <span>Slugger Athletics  /  Team orders</span>
        <button type="button" onClick={changeTheme} aria-label="Dark mode" aria-pressed={dark}>
          {dark ? "☀  Light mode" : "☾  Dark mode"}
        </button>
      </div>
      {children}
    </>}
  </div>;
}
