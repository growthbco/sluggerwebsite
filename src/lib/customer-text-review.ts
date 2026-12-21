import type { AdminSession } from "./admin-auth";

export const DESIGN_REPLY_LIMIT = 2000;
export const TEXT_LIMIT = 1500;

// These logins are identified by their signed role and name. Keep the
// review preference server-side so a stale composer cannot skip the prompt.
export function needsTextReview(session: AdminSession) {
  return session.role === "designer" && session.name.trim().toLowerCase() === "bonans";
}
