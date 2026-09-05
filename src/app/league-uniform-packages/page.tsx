import type { Metadata } from "next";
import { LeadInquiryForm } from "@/components/lead-inquiry-form";
import { leadButton, leadContainer, LeadPageLinks, TeamProductionNotes } from "@/components/lead-page-parts";
import { itemPriceCents } from "@/lib/team-order-pricing";
import { moneyFromCents } from "@/lib/customer-policy";

const title = "Custom League Uniform Packages | Multi-Team Quotes";
const description = "Coordinate jerseys, polos, and hats for your league. Get a multi-team quote with custom designs, roster coordination, and combined shipping options.";
export const metadata: Metadata = { title, description, alternates: { canonical: "/league-uniform-packages" }, openGraph: { title, description, url: "/league-uniform-packages" } };

export default function LeaguePage() {
  return <div>
    <section className="border-b border-brand/30 bg-[linear-gradient(120deg,#292216,#101209)]"><div className={`${leadContainer} grid items-center gap-8 lg:grid-cols-[1.2fr_1fr]`}>
      <div><p className="display text-sm tracking-widest text-brand">FOR LEAGUE DIRECTORS & ORGANIZERS</p><h1 className="display mt-4 text-5xl leading-none sm:text-6xl">Different teams.<br /><span className="text-brand">One coordinated look.</span></h1><p className="mt-5 text-lg text-muted">Custom league uniform packages with a shared identity and a distinct look for every team. Plan jerseys, coach polos, and hats together.</p><a href="#league-quote" className={`${leadButton} mt-6`}>Request My League Quote →</a><p className="mt-3 text-sm text-muted">No payment required to request a quote.</p></div>
      <div className="border border-brand/40 bg-steel p-6"><h2 className="display text-2xl">Build your league package</h2><dl className="mt-4 divide-y divide-line">{[["Crewneck jerseys", "jersey"], ["Printed polos", "polo"], ["Embroidered fitted hats", "fitted_hat"]].map(([label, key]) => <div key={key} className="flex flex-wrap justify-between gap-2 py-4"><dt>{label}</dt><dd className="display text-xl text-brand">From {moneyFromCents(itemPriceCents(key))} / piece</dd></div>)}</dl><p className="mt-4 text-sm text-muted">Starting prices per piece. Your complete quote includes selected styles, quantities, applicable setup charges, tax, and delivery. Six-piece minimum per design.</p></div>
    </div></section>
    <section className={leadContainer}><h2 className="display text-3xl sm:text-4xl">Give every team its own identity.</h2><div className="mt-6 grid gap-5 md:grid-cols-3">{[["Coordinated artwork", "League branding and sponsors stay consistent while each team gets its own name, colors, and player details. Every design gets reviewed before production."], ["One complete quote", "Tell us how many jerseys, polos, and hats you need. Polos are printed; embroidery is available on hats, with applicable digitizing charges shown in your quote."], ["Combined league shipment", "Teams can ship together when all designs, roster details, and required payments are ready. We confirm shipment arrangements and timing with your quote."]].map(([heading, text]) => <article key={heading} className="border border-line bg-steel p-5"><h3 className="display text-xl">{heading}</h3><p className="mt-3 text-muted">{text}</p></article>)}</div><p className="mt-6 text-muted">Adding players mid-season? Ask us to match the approved design. Reorder pricing and separate shipping are confirmed before you place the addition.</p></section>
    <TeamProductionNotes />
    <section id="league-quote" className={`${leadContainer} scroll-mt-48 grid gap-8 lg:grid-cols-[0.8fr_1.2fr]`}><div><p className="display text-sm tracking-widest text-brand">LET’S PLAN YOUR LEAGUE</p><h2 className="display mt-3 text-4xl">A few details.<br />A useful quote.</h2><p className="mt-4 text-muted">Rough quantities are fine. Tell us the sport, number of teams, items, destination, and your requested date. We&apos;ll follow up about designs and logos.</p><p className="mt-4 text-sm text-muted">You do not need finished rosters or artwork to ask for a quote.</p></div><div className="border border-line bg-steel p-5 sm:p-7"><LeadInquiryForm kind="league" /></div></section>
    <LeadPageLinks />
  </div>;
}
