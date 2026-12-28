import css from "@/components/shop-help.module.css";
import type { Metadata } from "next";
import { ContactForm } from "@/components/contact-form";

export const metadata: Metadata = {
  alternates: { canonical: "/contact" },
  title: "Contact - Get in Touch",
  description:
    "Reach Slugger Athletics about team orders, custom designs, order status, and returns. Email, call, or send us a message - we reply within one business day.",
};

// Reference the single canonical business entity (defined sitewide in
// layout.tsx) and list both lines under its customer service contact.
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  "@id": "https://sluggerathletics.com/#business",
  contactPoint: {
    "@type": "ContactPoint",
    contactType: "customer service",
    email: "apparel@sluggerathletics.com",
    telephone: ["+1-352-414-7270", "+1-352-660-1232"],
    areaServed: "US",
    availableLanguage: "English",
  },
};

export default async function ContactPage({ searchParams }: { searchParams: Promise<{ topic?: string; order?: string }> }) {
  const { topic, order } = await searchParams;
  const reportingDelivery = topic === "delivery" || topic === "pickup";
  const reportingPickup = topic === "pickup";
  const cleanReference = (order ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  const initialMessage = reportingDelivery
    ? `Order reference: ${cleanReference || ""}\n\nThe order was ${reportingPickup ? "picked up" : "delivered"}, and I need help with:\n\nAffected player/item(s):\n\nPlease attach or send photos of the full item and close-ups of the issue.`
    : undefined;
  return (
    <div className={css.contact}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <header>
        <span className="display text-brand text-sm">Get in Touch</span>
        <h1 className="display">Contact <span>Us</span></h1>
        <p className="mt-3 text-muted">
          Questions about a team order, a custom design, or an existing order? Send us a
          note and we&apos;ll get back to you within one business day.
        </p>
        <a className="mt-3 inline-flex min-h-11 items-center font-semibold text-brand underline underline-offset-4 lg:hidden" href="sms:+13524147270">Text us at (352) 414-7270</a>
      </header>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_320px]">
        <div>
          <ContactForm initialSubject={reportingDelivery ? "Delivery or order problem" : undefined} initialMessage={initialMessage} />
        </div>

        <aside className="space-y-6">
          <div className="bg-steel border border-line p-6">
            <h2 className="display text-lg text-foreground">Fastest way to reach us</h2>
            <a
              href="sms:+13524147270"
              className="mt-4 flex items-center justify-center gap-2 clip-slant bg-brand text-on-brand display text-base px-5 py-3 hover:bg-brand-dark transition-colors"
            >
              Text us (352) 414-7270
            </a>
            <p className="mt-3 text-xs text-muted text-center">
              Text gets you a same-day reply during business hours.
            </p>
            <dl className="mt-5 space-y-3 text-sm border-t border-line pt-4">
              <div>
                <dt className="text-muted">Email</dt>
                <dd>
                  <a href="mailto:apparel@sluggerathletics.com" className="text-brand hover:underline">
                    apparel@sluggerathletics.com
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-muted">Call</dt>
                <dd className="flex flex-col items-start">
                  <a href="tel:+13524147270" className="inline-flex min-h-11 items-center text-brand hover:underline lg:min-h-8">(352) 414-7270</a>
                  <a href="tel:+13526601232" className="inline-flex min-h-11 items-center gap-2 text-brand hover:underline lg:min-h-8">
                    (352) 660-1232 <span className="text-xs text-muted">Alternate</span>
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-muted">Hours</dt>
                <dd className="text-foreground">Mon-Fri, 9am-5pm ET</dd>
              </div>
              <div>
                <dt className="text-muted">Location</dt>
                <dd className="text-foreground">Slugger Athletics LLC · Ocala, Florida</dd>
              </div>
            </dl>
          </div>

          <div className="bg-steel border border-line p-6">
            <h2 className="display text-lg text-foreground">Ready to order?</h2>
            <p className="mt-2 text-sm text-muted">
              Skip the back-and-forth and start your team order - we&apos;ll send a{" "}
              <a href="/design" className="text-brand hover:underline">free design proof</a> before anything goes to production.
            </p>
            <a
              href="/team-order"
              className="inline-block mt-4 clip-slant bg-brand text-on-brand display px-5 py-2.5 hover:bg-brand-dark transition-colors"
            >
              Start a Team Order
            </a>
          </div>
        </aside>
      </div>
    </div>
  );
}
