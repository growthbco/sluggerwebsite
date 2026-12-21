import { and, inArray, isNotNull, or } from "drizzle-orm";
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import { callPhone, type HistoryRow, type Leg } from "./call-state";
import { customerNumber } from "./caller-id";

// Read only the identity fields from Cole's separately managed voice_calls
// table. A missed greeting or failed connection isn't a conversation.
const voice = pgTable("voice_calls", {
  sid: text("call_sid").notNull(),
  caller: text("caller_phone"),
  line: text("line_number"),
  status: text("status").notNull(),
  claimed: timestamp("relay_claimed_at", { withTimezone: true }),
});

export function withColeCaller(row: HistoryRow, leg: Leg, callers: Map<string, string | null> | null, dialFrom?: string): HistoryRow {
  if (row.sid !== leg.sid || leg.parent_call_sid) return row;
  if (!row.inbound) return row.phone && !customerNumber(row.phone) ? { ...row, phone: null } : row;
  const coleFrom = customerNumber(callers?.get(row.sid), leg.to) ?? customerNumber(leg.from, leg.to)
    ?? customerNumber(dialFrom, leg.to);
  const phone = callPhone(coleFrom);
  if (!callers?.has(row.sid)) return row.phone === phone ? row : { ...row, phone };
  // Keep international numbers visible without enabling unsupported contact actions.
  return { ...row, coleFrom, phone };
}

// A null result means Cole's store was unavailable. Keep Twilio history usable.
export async function coleCallers(sids: string[]) {
  const result = new Map<string, string | null>();
  if (!sids.length) return result;
  try {
    const calls = await getDb().select({ sid: voice.sid, caller: voice.caller, line: voice.line })
      .from(voice).where(and(inArray(voice.sid, sids), or(
        inArray(voice.status, ["completed", "transferred"]),
        // A recording can arrive while Cole is still preparing the summary.
        and(inArray(voice.status, ["claimed", "incomplete"]), isNotNull(voice.claimed)),
      )));
    for (const call of calls) {
      result.set(call.sid, customerNumber(call.caller, call.line));
    }
    return result;
  } catch {
    return null;
  }
}
