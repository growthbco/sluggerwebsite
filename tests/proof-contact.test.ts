import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { toE164 } from "../src/lib/sms";
import { loadModule } from "./load-module";

const id = "1a000000-1234-4711-8765-000000000001";
const email = "coach@example.com";
const proofSentAt = new Date("2025-01-01T19:00:00.000Z");
const at = Date.parse("2025-01-02T20:00:00Z");
const MAILBOX = "owner@example.com";

test("Gmail uses the actual incoming sender even when the owner replied last", () => {
  const { proofReplies } = loadModule<typeof import("../src/lib/gmail/messages")>("src/lib/gmail/messages.ts", {
    "./session": { MAILBOX },
  });
  function mail(sender: string, labelIds: string[], subject = "Re: DR-123456") {
    return { id:"test",threadId:"id",internalDate:String(at),labelIds,payload:{ headers: [
      {name:"From",value:sender},{name:"Subject",value:subject},{name:"Reply-To",value:"other@example.com"},
    ]}};
  }
  const automated = mail(email, ["INBOX"]);
  automated.payload.headers.push({name:"Auto-Submitted",value:"auto-replied"});
  const result = proofReplies({ id:"id", messages:[
    mail("Coach <Coach@example.com>", ["INBOX"]), mail(email, ["TRASH"]), mail(email, ["DRAFT"]),
    mail(email, ["SPAM"]), automated, mail(MAILBOX, ["SENT"]),
  ]});
  assert.deepEqual(result,[{email,reference:"DR-123456",at}]);
});

test("inbound SMS and matching Gmail dates hold only the relevant proof, with no message copy", async t => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = drizzle(pg);
  await pg.exec(`
    create table crm_activity(id uuid default gen_random_uuid(),email text, actor text, action text,detail jsonb,created_at timestamptz default now());
    create table sms_messages(phone text, direction text, created_at timestamptz);
    create table design_requests(id uuid,reference text,contact_email text,status text,proof_sent_at timestamptz,archived_at timestamptz);
    insert into design_requests values('${id}','DR-123456',' Coach@example.com ','proof_sent','${proofSentAt.toISOString()}',null);
    insert into sms_messages values('+13525550100','in','2024-12-15'),('+13525550100','out','2025-01-03'),
      ('+13525550100','note','2025-01-03'),('+13525550111','in','2025-01-02');`);
  const access = { getDb: () => db, dbEnabled: () => true };
  const { protectedProofIds, recordGmailReplies } = loadModule<typeof import("../src/lib/proof-contact")>(
    "src/lib/proof-contact.ts", { "@/db":access, "@/lib/sms":{ toE164 } });
  const row = { id, contactPhone:"(352) 555-0100",contactEmail:email,proofSentAt };
  const held = async () => (await protectedProofIds([row])).has(id);
  await recordGmailReplies([{email,at,reference:"DR-999999"},{email,at:proofSentAt.getTime()-1}]);
  assert.equal(await held(), false);
  assert.ok((await protectedProofIds([{...row,contactPhone:"3525550111"}])).has(id));
  for(let i=0;i<2;i++) await recordGmailReplies([{email,at,reference:"DR-123456"}]);
  assert.equal(await held(),true);
  assert.deepEqual((await pg.query("select detail from crm_activity")).rows,[{ detail:{designRequestId:id} }]);
  assert.equal((await protectedProofIds([{...row,proofSentAt:new Date(at+1)}])).size,0);
  await pg.exec("delete from crm_activity");
  let allowed=false;
  let closes=0;
  const {POST} = loadModule<typeof import("../src/app/api/admin/design-request/review/route")>(
    "src/app/api/admin/design-request/review/route.ts", {
      "next/cache": { revalidatePath: () => {} }, "@/db":access,
      "@/lib/admin-auth":{requireApiRole:async (area:string)=>({ok:allowed && area==="customer",status:403})},
      "@/lib/design-requests":{markDesignUnresponsive:async()=>{closes++;return {ok:true};}},
      "@/lib/follow-ups":{findProofCloseoutCandidates:async()=>await held()?[]:[row]},
    });
  async function review(action:string,proofAt=proofSentAt.toISOString()){
    return (await POST(new Request("https://example.com",{method:"POST",body:JSON.stringify({ id,proofAt,action })}))).status;
  }
  assert.equal(await review("record_reply"),403);
  allowed=true;
  assert.equal(await review("record_reply",new Date(at).toISOString()),409);
  assert.equal(await review("reviewed_archive",new Date(at).toISOString()),409);
  assert.equal(await review("record_reply"),200);
  assert.equal(await held(),true);
  assert.equal(await review("reviewed_archive"),409);
  assert.equal(closes,0);
});
