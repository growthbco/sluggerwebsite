import type { Metadata } from "next";
import Link from "next/link";
import { DesignLab } from "@/components/design-lab";
import css from "@/components/team-tools.module.css";

const FAQS = [
  { q: "Can you make a real jersey from a picture I made in ChatGPT?", a: "Yes. Upload the picture as inspiration in a free design request. Include your team colors, garment style and any original logo files. A designer will check the details and send a proof for you to review. Check spelling, numbers and logo placement on that proof before ordering." },
  { q: "Is the custom jersey maker free?", a: "Your first concept is free, and adding your email unlocks several more. If you want to keep designing, a one-time $10 session lets you generate as much as you like - and that $10 credits toward your order. There's no separate design fee, and you only pay when you place a real order." },
  { q: "How accurate is the AI mockup?", a: "The mockup is a concept to spark ideas and show your colors and layout front and back. Once you like a direction, our in-house designer redraws it into a clean, production-ready proof. What you approve on that proof is exactly what we produce." },
  { q: "What happens after I generate a design?", a: "Save or share your concept, then start a free design request. A Slugger Athletics designer refines it and sends a proof for review. Production starts after final approval, the completed roster and the required payment." },
  { q: "Do I have to place an order to use it?", a: "No purchase required. Your first concept is free, and adding your email unlocks several more. If you want to keep going, a one-time $10 design session lets you design as much as you like - and that $10 comes right off your order when you're ready. Either way there's no commitment to buy; reach out whenever a concept is ready to become real uniforms." },
  { q: "What can I design?", a: "Jerseys for baseball, softball, basketball, soccer, flag football, volleyball, and more - plus fitted Flexfit hats and mesh-back snapbacks built from our real cap samples. Jerseys start at $28 with names, numbers, and unlimited colors included." },
  { q: "Can I upload my own logo or sketch?", a: "Yes. Drop in a logo file or even a hand-drawn sketch and the tool works it into the concept. Our designer then cleans it up for print." },
];

const HOW_IT_WORKS = [
  { n: 1, t: "Describe your gear", d: "Pick a jersey, fitted hat, or snapback; choose your colors; and drop in a logo or sketch if you have one." },
  { n: 2, t: "See a concept in seconds", d: "The AI generates a two-view mockup in your exact colors so you can explore ideas instantly." },
  { n: 3, t: "A real designer makes it real", d: "Like a direction? Start a free design request and our in-house designer turns it into a production-ready proof to approve." },
];

export const metadata: Metadata = {
  title: "Custom Jersey & Hat Maker - Free AI Builder",
  description:
    "Free custom jersey and hat maker: design team jerseys, fitted Flexfit caps, or snapbacks with your colors and logo, then send the concept to a real designer.",
  alternates: { canonical: "/custom-jersey-maker" },
  openGraph: {
    title: "Custom Jersey & Hat Maker - Free AI Builder",
    description:
      "Design a custom jersey, fitted cap, or snapback with your colors and logo, then let our real designer make it production-ready.",
    url: "/custom-jersey-maker",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Custom Jersey & Hat Maker - Free AI Builder",
    description: "See your team's custom jersey or embroidered hat concept in seconds - free to try, made real by our designers.",
  },
};

export default async function DesignLabPage({ searchParams }: { searchParams: Promise<{ key?: string; ladder?: string; paid?: string }> }) {
  const { key, ladder, paid } = await searchParams;
  return (
    <div className={css.tool}>
      <header className={css.intro}>
        <div>
          <p className="shop-label">Design with AI</p>
          <h1 className="display">Custom Jersey &amp; <span>Hat Maker</span></h1>
          <p>Choose your gear and colors, then add a logo or sketch. Your first concept is free.</p>
        </div>
        <Link href="/design" className={css.alternate}>Work with a designer</Link>
      </header>
      <DesignLab testKey={key} ladder={ladder === "1"} paidJustNow={paid === "1"} />

      {/* Explanatory content + FAQ (SEO + AI-answer citability) */}
      <section className={css.guide}>
        <h2 className="display text-3xl text-foreground">Design your own jersey or hat online, free</h2>
        <p className="mt-3 text-muted max-w-3xl">
          Our builder lets you design a <Link href="/team-uniforms" className="text-brand hover:underline">team jersey</Link>, fitted Flexfit cap, or snapback online in
          seconds - no design skills needed. Describe the look, choose your colors, and add a logo
          or sketch, and you&apos;ll see a production-friendly concept instantly. It&apos;s the fastest way to explore ideas
          before a real designer builds your production-ready proof. Try it free, then{" "}
          <Link href="/design" className="text-brand hover:underline">start a free design request</Link>{" "}
          when you&apos;re ready - see <Link href="/pricing" className="text-brand hover:underline">2026 pricing</Link> for
          exact per-item costs.
        </p>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {HOW_IT_WORKS.map((s) => (
            <div key={s.n}>
              <div className="h-11 w-11 grid place-items-center clip-slant bg-brand text-on-brand display text-lg">{s.n}</div>
              <h3 className="display text-lg text-foreground mt-3">{s.t}</h3>
              <p className="mt-1.5 text-sm text-muted">{s.d}</p>
            </div>
          ))}
        </div>

        <div className="mt-14">
          <h2 className="display text-3xl text-foreground">Custom Jersey &amp; Hat Maker FAQ</h2>
          <div className="mt-6 divide-y divide-[color:var(--line)] border-y border-line">
            {FAQS.map((f) => (
              <details key={f.q} className="group py-4">
                <summary className="cursor-pointer list-none flex items-center justify-between gap-3 text-foreground font-semibold">
                  {f.q}
                  <span className="text-muted transition-transform group-open:rotate-45">＋</span>
                </summary>
                <p className="mt-2 text-sm text-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify([
            {
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: FAQS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
            },
            {
              "@context": "https://schema.org",
              "@type": "Service",
              serviceType: "Custom Jersey and Hat Maker",
              provider: { "@id": "https://sluggerathletics.com/#business" },
              areaServed: { "@type": "Country", name: "United States" },
              description: "Free online custom gear maker - design a team jersey, fitted cap, or snapback in seconds, then a real designer makes it production-ready.",
            },
          ]),
        }}
      />
    </div>
  );
}
