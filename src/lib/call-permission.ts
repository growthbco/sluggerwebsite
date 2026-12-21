import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { smsContacts } from "@/db/schema";
import { blocked, callPhone } from "./call-state";

export async function callPermission(phone: string) {
  const number = callPhone(phone);
  if (!number) return "Invalid phone number.";
  try {
    const [contact] = await getDb().select({
      doNotCallAt: smsContacts.doNotCallAt, followUpStatus: smsContacts.followUpStatus,
    }).from(smsContacts).where(eq(smsContacts.phone, number)).limit(1);
    return blocked(contact) ? "This number is on the do-not-call list." : null;
  } catch {
    return "Unable to verify calling permission. Try again later.";
  }
}
