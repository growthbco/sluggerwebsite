# Consolidated Discord release — September 11, 2026

This release combines the previously deployed CLI release line with Git branding (`7aba194`), contact attachments (`4111471`), and AI concept approval (`30ec22d`). The Git-only tree did not contain earlier live order-issue, name-placement, revision-lock, shared-Rush, shipping-detail, and payment-state fixes. Those features are retained here rather than replaced by an older Git baseline.

Discord production updates are grouped by physical piece, retain all approved artwork and exact bulk-correction details, and separate in-house hats from factory work. Current pinned summaries use persisted message IDs, per-thread leases, explicit approval/payment evidence, confirmed shipping details, dates, and production holds. Admin staff can preview and refresh existing project summaries. Shared threads use aggregate stages and cannot archive while related work remains active.

The explicitly approved AI concept can also remain an intake reference. The production artwork selectors retain it only when it is explicitly selected and belongs to the current proof-review set; superseded images are always excluded. Inspiration alone never establishes approval or production clearance.

The additive `scripts/migrations/2026-09-11-discord-project-summaries.sql` migration stores Discord integration state only. It was applied before rollout. No financial, roster, customer-message, or permission changes are part of this release.

Verification before deployment: production Next.js build and TypeScript passed; targeted ESLint passed; Discord summary/transport/lease/route/archive/roster suites, AI approval and image parity, contact attachments, name-placement/print QA, order-issue, revision-lock/limit, payment-state, shipping, and Rush regression suites passed. Live pin verification follows deployment through the authenticated staff UI, without bulk historical reposting.
