import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {generateDrizzleJson,generateMigration} from "drizzle-kit/api";
import {PgDialect} from "drizzle-orm/pg-core";
import {sql, type SQL} from "drizzle-orm";
import * as schema from "../src/db/schema";
import {readCustomer, type CustomerSnapshot} from "../src/lib/admin-customer-edit";
import {activity,conversations,ledger,mergeCustomers,paused,saveCost,setPaused,type LedgerRow} from "../src/lib/customer-crm";

async function main(){
  const db=new PGlite();
  const pg=new PgDialect();
  async function run<T=Record<string,unknown>>(query:SQL) {
    const {sql,params}=pg.sqlToQuery(query);
    return (await db.query<T>(sql,params)).rows;
  }
  const base=Object.fromEntries(Object.entries(schema).filter(([key])=>!key.startsWith("crm")));
  const init=await generateMigration(generateDrizzleJson({}),generateDrizzleJson(base));
  for(const line of init) await db.exec(line);
  await db.exec(readFileSync("drizzle/0101_customer_crm.sql","utf8"));
  await db.exec(`
    INSERT INTO customers(email,name,phone,referral_code,referral_credit_cents,password_hash)
      VALUES ('one@example.org','A','3525550101','ONE',500,'first'),('two@example.org','B','3525550102','TWO',200,'second');
    INSERT INTO customers(email,referral_code,referred_by_code) VALUES ('ref@example.org','REF','ONE');
    INSERT INTO team_orders(reference,team_name,contact_name,contact_email,deposit_paid_at,deposit_cents,
      invoice_paid_at,quoted_total_cents,shipping_charged_cents,designer_cost_cents)
      VALUES ('A','Cats','A','one@example.org',now()-interval '6 days',3000,now(),6000,900,1500);
    INSERT INTO team_order_addons(team_order_id,rows,status,paid_at,total_cents)
      SELECT id,'[]','paid',now(),2000 FROM team_orders;
    INSERT INTO design_requests(reference,team_name,contact_name,contact_email,messages) VALUES
      ('B','Cats','A','one@example.org','[{"from":"client","text":"Ready","at":"2026-01-02T00:00:00Z"}]');
    INSERT INTO orders(reference,status,customer_email,subtotal_cents,shipping_cents) VALUES ('C','paid','two@example.org',3000,500);
    INSERT INTO custom_invoices(reference,status,customer_name,customer_email,lines,subtotal_cents,total_cents,tax_cents)
      VALUES ('D','paid','A','one@example.org','[]',200,214,14);
    INSERT INTO sms_messages(phone,direction,body) VALUES ('+13525550101','in','Hello');
  `);
  const source="one@example.org", email="two@example.org";
  const [a]=await run<CustomerSnapshot>(readCustomer(source)),[b]=await run<CustomerSnapshot>(readCustomer(email));
  const order=(await run<LedgerRow>(ledger(source))).find(x=>x.kind==="team")!;
  assert.equal(order.revenue,8900);
  assert.equal(order.payments.length,3);
  const cost={action:"cost",kind:"team",email:source,id:order.id,revision:null,production:1700,shipping:600,other:250} as const;
  assert.equal((await run(saveCost(cost,"Owner"))).length,1);
  assert.equal((await run(saveCost(cost,"Staff"))).length,0);
  assert.equal((await run(saveCost({...cost,email},"Staff"))).length,0);
  await run(setPaused(source,true,"Staff"));
  const merge={action:"merge", source,email,sourceVersion:a.version,version:b.version,confirmed:true} as const;
  assert.equal((await run(mergeCustomers({...merge,version:"stale"},"Owner"))).length,0);
  assert.equal((await run(mergeCustomers(merge,"Owner"))).length,1);
  assert.equal((await run(mergeCustomers(merge,"Owner"))).length,0);
  assert.equal((await run(readCustomer(source))).length,0);
  assert.deepEqual(await run(sql`SELECT password_hash,referral_credit_cents FROM customers WHERE email=${email}`),[{password_hash:"second",referral_credit_cents:700}]);
  assert.equal((await run(sql`SELECT referred_by_code FROM customers WHERE referral_code='REF'`))[0].referred_by_code,"TWO");
  assert.equal((await run(sql`SELECT ${paused(email)} AS stop`))[0].stop,true);
  await run(setPaused(email,false,"Owner"));
  assert.equal((await run(sql`SELECT ${paused(email)} AS stop`))[0].stop,false);
  assert.equal((await run(conversations(email))).length,2);
  const rows=await run<LedgerRow>(ledger(email));
  assert.equal(rows.length,4);
  assert.equal(rows.reduce((n,r)=>n+r.revenue,0),12600);
  assert.equal(rows.find(r=>r.kind==="team")?.shipping,600);
  assert((await run(activity(email))).some(r=>r.action==="Customer merged"));
  await db.close();
  console.log("CRM migration, account merge, costs, history, ledger, messages and reminder controls passed.");
}
main().catch(e=>{console.error(e.message,e.position);process.exitCode=1});
