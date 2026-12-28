"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Isolate the customer palette, typography and controls from staff tools.
 * Private stores and customer accounts keep their dedicated navigation. */
export function StorefrontFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (/^\/(admin|designer)(\/|$)/.test(path)) return <>{children}</>;
  const mode = path === "/" ? "home" :
    /^\/(store|portal)\//.test(path) ? "private" : "public";
  return <div className="storefront" data-view={mode}>{children}</div>;
}
