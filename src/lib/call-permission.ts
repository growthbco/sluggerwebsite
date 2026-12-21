import { inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { smsContacts } from "@/db/schema";
import { callbackNumber } from "./caller-id";

export async function deniedPhones(numbers: string[]) {
  if (!numbers.length) return new Set<string>();
  const contacts = await getDb().select({
    phone: smsContacts.phone, doNotCallAt: smsContacts.doNotCallAt, followUpStatus: smsContacts.followUpStatus,
  }).from(smsContacts).where(inArray(smsContacts.phone, numbers));
  return new Set(contacts.filter(c => c.doNotCallAt || c.followUpStatus === "do_not_call").map(c => c.phone));
}

export async function callPermission(phone: string) {
  const number = callbackNumber(phone);
  if (!number) return "Choose a valid customer number.";
  try {
    return (await deniedPhones([number])).has(number) ? "This number is on the do-not-call list." : null;
  } catch {
    return "Unable to verify calling permission. Try again later.";
  }
}
