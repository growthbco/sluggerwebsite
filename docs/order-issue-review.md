# Order Issue Review

Customer form: `/order-issue` (optional `?order=TO-REFERENCE`). Staff queue:
`/admin/order-issues`. Customer submissions POST multipart data to
`/api/order-issues`; the report is saved before attempting Discord delivery.

## Customer workflow

1. **What's wrong?** Order reference, email, main concern, a single discrepancy
   description, and affected pieces/quantities. Player/size and separate
   before/after details are optional. Contact extras, delivery dates, and earlier
   messages are available without blocking a report when unknown.
2. **Proof & photos.** A short comparison question, relevant coverage and
   evidence guidance, and up to six photos. Ask for a full item and close-up, or
   an explanation when evidence is unavailable. Customers can include details
   of a later agreed change. Browser photo preparation stays local until submit.
3. **Review & submit.** Review all entered details and photos, type a full name
   once, and check two initially unchecked acknowledgments. The same name is
   recorded as the contact and signature. Store the exact acknowledgment copy,
   form version, and server receipt timestamp.

The form does not promise a refund/remake, change the approved order, or
automatically deny a claim. An approved proof does not exclude a manufacturing
defect or substantial production departure, and later changes Slugger agreed to
make must also be considered. A customer's account of a later agreement is
flagged for staff to verify against the message history; it does not itself
change the approved order. Missing purchase matches, contact
discrepancies, and reporting-window concerns are staff review flags only.

Short form version: `2026-09-08-short-v2`. Older open forms using `2026-09-08`
still require their original four acknowledgments and original required fields.
Stored historical copy is never rewritten or silently replaced by the shorter
copy. No database migration is needed for these JSON submission changes.

## Evidence and privacy

`order_issue_reports` stores the report, staff-only order/proof snapshot, photos,
review flags, acknowledgment copy, status, internal notes, and Discord timestamp.
The public response contains only the case receipt and notification-pending flag.
Knowing an order reference does not expose its roster, proof, or contact details.

Photos are decoded with pixel/size limits, stripped of metadata, re-encoded as
JPEG, and encrypted with AES-256-GCM before being placed in Blob storage. The
public Blob URL contains ciphertext, not a viewable image. An authenticated
staff/owner endpoint checks case/photo membership and decrypts the image with
`Cache-Control: no-store`. Do not distribute storage URLs as customer evidence.

Required production configuration:

- `DATABASE_URL` and the additive order issue table migration.
- `BLOB_READ_WRITE_TOKEN` for the existing Blob store.
- `ORDER_ISSUE_PHOTO_KEY`: a dedicated, random, persistent secret. Preserve this
  exact key for the lifetime of the evidence. Do not rotate/remove it without
  migrating existing encrypted photos; the admin password is not a fallback.
- `DISCORD_BOT_TOKEN` and `DISCORD_ORDER_ISSUES_CHANNEL_ID`.
- `NEXT_PUBLIC_SITE_URL` for staff case links.

The Discord channel is `order-issues`, ID `1546879267441213531`, in guild
`1260654140749775060`. The existing guild gives the everyone role Administrator,
so channel overwrites alone cannot make it private. This feature does not change
guild-wide roles. Messages intentionally omit contact details, photo links,
player names/numbers, and the customer's free-form narrative. They include a
case/order reference, team, issue category, piece/quantity summary, review flags,
and authenticated admin link. Do not manually paste private evidence there.

## Operations

Staff may set New, Reviewing, Needs information, Resolved, or Not covered and
save internal notes. Saving a review does not send a customer email, issue a
refund, or create a replacement order. Those are separate deliberate actions.

If Discord is unavailable, the saved case appears as Discord pending in the
queue. The case page has a retry button. Successful notification is recorded;
stable submission IDs prevent duplicate cases on client retries, and Discord
nonces reduce concurrent notification duplicates. There is no automatic
background retry worker.

Deploy the feature against the verified current production source, preserving
unrelated changes. The initial isolated release baseline was Git SHA
`03ac6b3b69323100d3cd9683a084a15241111956`. Apply only the additive issue-table
migration, not unrelated pending migrations in the development checkout.

Initial release on September 8, 2026: deployment
`dpl_8NuWpBYiHLdbniUSPnxh69WGa9f8`, promoted after the isolated production build,
browser checks, and offline workflow tests passed. Live form:
`https://sluggerathletics.com/order-issue`. The isolated release's
`0100_order_issue_reports.sql` was applied transactionally and its hash recorded
in the Drizzle ledger. The development checkout has independent pending
migrations; do not deploy that entire dirty checkout over this release.

The follow-up three-step revision removes duplicate required descriptions,
the separate requested-resolution question, mandatory delivery dates, and two
redundant checkboxes. Optional evidence remains visible in the staff case.

## Verification

Run `npx tsx scripts/test-order-issues.ts`, scoped lint/type checks, and a
production build. Browser-check all three steps, mobile layout, unchecked
acknowledgments, missing-delivery flow, invalid input, and receipt rendering.
Mock the submission response during browser tests; do not create fake customer
cases or post test Discord messages in production. Verify anonymous staff/photo
requests are rejected. Tests must not print secrets or actual customer data.
