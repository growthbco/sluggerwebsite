import type { AdminSession } from "./admin-auth";

// These logins are identified by their signed role and name. Keep the
// review preference server-side so a stale composer cannot skip the prompt.
export function needsTextReview(session: AdminSession) {
  return session.role === "designer" && session.name.trim().toLowerCase() === "bonans";
}
