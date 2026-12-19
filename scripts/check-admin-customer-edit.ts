import { strict as assert } from "node:assert";
import { PGlite } from "@electric-sql/pglite";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { changes, readCustomer, saveCustomer, type CustomerSnapshot } from "../src/lib/admin-customer-edit";

async function main() {
  const db = new PGlite();
  const dialect = new PgDialect();
  async function query<T>(statement: SQL) {
    const { sql, params } = dialect.sqlToQuery(statement);
    return (await db.query<T>(sql, params)).rows[0];
  }
  const row = "id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz DEFAULT now()";
  const coach = "contact_name text, contact_email text, contact_phone text, sms_opt_in_at timestamptz DEFAULT now()";
  const ship = "status text DEFAULT 'paid', reference text, shipping_address jsonb, archived_at timestamptz, shipped_at timestamptz, delivered_at timestamptz, label_url text, tracking_number text, ship_transaction_id text, additional_shipments jsonb";
  const original = "coach@example.com";
  await db.exec(`
    CREATE TABLE crm_activity (email text, actor text, action text, detail jsonb, created_at timestamptz default now());
    CREATE TABLE customers (${row}, email text unique, name text, phone text, password_hash text, referral_code text unique, updated_at timestamptz);
    CREATE TABLE team_orders (${row}, ${coach}, ${ship}, local_pickup boolean DEFAULT false, amount int DEFAULT 3500);
    CREATE TABLE design_requests (${row}, ${coach});
    CREATE TABLE orders (${row}, ${ship}, customer_name text, customer_email text, customer_phone text);
    CREATE TABLE custom_invoices (${row}, customer_name text, customer_email text);
    INSERT INTO customers(email,name,password_hash,referral_code) VALUES ('coach@example.com','Pat','old','KEEP');
    INSERT INTO team_orders(reference,contact_name,contact_email,shipping_address)
      SELECT ref,'Coach','COACH@example.com','{"line1":"Old","confirmationSource":"stripe_checkout_shipping","checkoutSessionId":"test"}'
      FROM unnest(ARRAY['A','B','Sent','Label','Pickup','Void','Tracked','Archived']) AS ref;
    UPDATE team_orders SET shipped_at=now() WHERE reference='Sent';
    UPDATE team_orders SET label_url='pdf' WHERE reference='Label';
    UPDATE team_orders SET local_pickup=true WHERE reference='Pickup';
    UPDATE team_orders SET status='cancelled' WHERE reference='Void';
    UPDATE team_orders SET tracking_number='123' WHERE reference='Tracked';
    UPDATE team_orders SET archived_at=now() WHERE reference='Archived';
    INSERT INTO orders(reference,customer_email,shipping_address) VALUES ('Store','coach@example.com','{"line1":"Store"}');
    INSERT INTO design_requests(contact_email) VALUES ('coach@example.com'),('other@example.com');
    INSERT INTO custom_invoices(customer_email) VALUES ('coach@example.com'), ('used@example.com');
  `);
  const before = await query<CustomerSnapshot>(readCustomer(original));
  assert.equal(before.name,"Pat");
  assert.deepEqual(before.destinations.map(d=>d.reference).sort(),["A","B","Store"]);
  const { version } = before;
  const target = before.destinations.find(d=>d.reference==="A")!;
  const shipping = { id: target.id, kind: target.kind, line1: "1 New Street", line2: "", city:"Ocala", state:"fl",postalCode:"34474" };
  const update = { original, version, shipping, name:"Sam", phone:"3525550100", email:"new@example.com", confirmEmail:true };
  const save = async (data: unknown) => (await query<{result:string}>(saveCustomer(changes.parse(data),true)!)).result;
  assert(!changes.safeParse({...update,phone:"not a number"}).success);
  assert(!changes.safeParse({...update,email:"broken"}).success);
  assert(!changes.safeParse({...update,shipping:{...shipping,postalCode:"1"}}).success);
  assert(!changes.safeParse({...update,amount:0}).success);
  assert(!saveCustomer(changes.parse(update),false));
  assert(!saveCustomer(changes.parse({...update,confirmEmail:false}),true));
  assert.equal(await save({...update,email:"used@example.com"}),"duplicate");
  const locked = (await db.query<{id:string}>("SELECT id FROM team_orders WHERE reference='Label'")).rows[0].id;
  assert.equal(await save({...update,shipping:{...shipping,id:locked}}),"locked");
  assert.equal(await save(update),"ok");
  assert.equal(await save(update),"stale");
  assert.equal(await query(readCustomer(original)),undefined);
  const current = await query<CustomerSnapshot>(readCustomer(update.email));
  assert.deepEqual(current.counts,{team:8,invoice:1,design:1,shop:1});
  const one = async (s:string) => (await db.query(s)).rows[0];
  assert.deepEqual(await one("SELECT name, phone, referral_code, password_hash FROM customers"),{name:"Sam",phone:update.phone,referral_code:"KEEP",password_hash:null});
  assert.deepEqual(await one("SELECT amount,shipping_address->>'line1' AS street, shipping_address->>'confirmationSource' AS source, sms_opt_in_at FROM team_orders WHERE reference='A'"),{amount:3500,street:"1 New Street",source:null,sms_opt_in_at:null});
  assert.deepEqual(await one("SELECT count(*)::int AS n FROM team_orders WHERE shipping_address->>'line1'='Old'"),{n:7});
  assert.deepEqual(await one("SELECT customer_phone,customer_name FROM orders"),{customer_phone:update.phone,customer_name:"Sam"});
  await db.exec("UPDATE team_orders SET label_url='new' WHERE reference='B'");
  assert.equal(await save({original:update.email,version:current.version,name:"Late"}),"stale");
  assert.deepEqual(await one("SELECT name FROM customers"),{name:"Sam"});
  const lead = await query<CustomerSnapshot>(readCustomer("other@example.com"));
  assert.equal(await save({original:"other@example.com",version:lead.version,name:"Lead"}),"ok");
  assert.deepEqual(await one("SELECT name FROM customers WHERE email='other@example.com'"),{name:"Lead"});
  const after = await query<CustomerSnapshot>(readCustomer(update.email));
  const store = after.destinations.find(d=>d.kind==="shop")!;
  assert.equal(await save({original:update.email,version:after.version,shipping:{...shipping,kind:"shop",id:store.id}}),"ok");
  assert.deepEqual(await one("SELECT shipping_address->>'line1' AS street FROM orders"),{street:"1 New Street"});
  await db.close();
  console.log("Customer edit integration checks passed.");
}
main().catch(e=>{ console.error(e.message, e.position); process.exitCode=1; });

