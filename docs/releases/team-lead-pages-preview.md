# Team lead pages — first batch, local review

Branch: codex/team-lead-pages, based on production 1d573c4.
Not approved for deployment. Do not push or publish without Gary's approval.

## Included

- /custom-kickball-jerseys: $28 crewneck starting price from order pricing,
  existing crewneck style example explicitly labeled as another team's artwork,
  sport/product-prefilled existing design intake, source retained in the brief.
- /league-uniform-packages: jersey/polo/hat starting prices from order pricing,
  multi-team coordination and combined-shipment conditions, focused quote form.
- /jersey-samples: stock and custom-color sample options, scope/availability
  confirmation, focused sample inquiry form. No checkout or shipping promises.
- Homepage, footer, sitemap, and cross-page discovery links.

League and sample inquiries reuse /api/contact and its existing email/Discord
delivery. The fixed source path and structured fields are included in the
message. No database migrations, order creation, tracking cookies, discounts,
or new backend notification integrations. Source is captured, but a reporting
dashboard linking these leads to paid orders is not part of this batch.

## Pending owner decision

Asked Gary whether the previously discussed $25 custom-color sample price is
a general policy and what stock samples cost. Until confirmed, the sample page
requests availability and pricing rather than advertising an assumed price.

## Verification

- Production build and TypeScript passed; 13 focused unit/regression tests passed.
- New pages, form, shared helpers, tests, and changed navigation pass targeted lint.
  Existing design-intake-form contact-prefill effect lint finding remains unchanged.
- Three pages verified at 320, 375, 390, 430, 768, 1024, and 1440px: images load,
  no text/control/page overflow, correct canonical URLs; phone/desktop screenshots reviewed.
- League/sample forms: required field validation; retry with values retained after
  network failure, HTTP error, and no successful delivery; successful delivery UI.
- Kickball CTA reaches the prefilled editable form; rewritten brief retains source.
- All seven Halloween/Christmas concept flows and ordinary Bowling design entry
  passed the existing browser regression. No browser runtime errors.
- API writes blocked/intercepted throughout browser checks. No real inquiries,
  notifications, customer records, or orders created.

Run tests/lead-pages.browser.cjs and tests/seasonal-pages.browser.cjs against a
local preview using PLAYWRIGHT_MODULE and optional BROWSER_EXECUTABLE.
Preview: npm run start -- --port 3186.

## Next batches (not implemented)

Tournament jerseys, real customer stories (approved photos/testimonials required),
pink-out/awareness jerseys, bowling-page enhancement, and lead-to-order reporting.
