import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { leadButton, leadContainer, LeadPageLinks, TeamProductionNotes } from "@/components/lead-page-parts";
import { KICKBALL_DESIGN_URL } from "@/lib/lead-inquiries";
import { jerseyPriceCents } from "@/lib/team-order-pricing";
import { moneyFromCents } from "@/lib/customer-policy";

const title = "Custom Kickball Jerseys for Adult & Coed Teams";
const description = "Custom kickball jerseys from $28 with team colors, names, numbers, and a free design mockup. Outfit your adult league, coed team, or tournament squad.";
export const metadata: Metadata = { title, description, alternates: { canonical: "/custom-kickball-jerseys" }, openGraph: { title, description, url: "/custom-kickball-jerseys", images: ["/styles/crew.jpg"] } };

export default function KickballPage() {
  return <div>
    <section className="border-b border-brand/30 bg-[radial-gradient(ellipse_at_top_right,#173f43,#101209_75%)]"><div className={`${leadContainer} grid items-center gap-8 lg:grid-cols-2`}>
      <div className="min-w-0"><p className="display text-sm tracking-widest text-brand">ADULT LEAGUES · COED TEAMS · TOURNAMENTS</p><h1 className="display mt-4 text-5xl leading-none sm:text-6xl">Custom kickball jerseys.<br /><span className="text-brand">Big team energy.</span></h1><p className="mt-5 text-lg text-muted">From your team&apos;s inside joke to its next tournament look, make a jersey that belongs to your crew.</p><p className="mt-4 text-muted">Short-sleeve crewnecks from <strong className="text-foreground">{moneyFromCents(jerseyPriceCents("Standard Crew Neck"))} per jersey</strong>. Custom artwork, team colors, names, and numbers included.</p><Link href={KICKBALL_DESIGN_URL} className={`${leadButton} mt-6`}>Start My Free Kickball Design →</Link><p className="mt-3 text-sm text-muted">Free mockup · 6-piece minimum per design · Ships nationwide</p></div>
      <figure className="overflow-hidden border border-line bg-steel"><div className="relative aspect-[4/3]"><Image src="/styles/crew.jpg" alt="Blue crewneck jersey example, front and back, with team artwork and player number" fill preload sizes="(max-width: 1023px) 92vw, 560px" className="object-contain" /></div><figcaption className="p-4 text-sm text-muted">Crewneck style example in another team&apos;s artwork. We&apos;ll create a separate design for your kickball team.</figcaption></figure>
    </div></section>
    <section className={leadContainer}><h2 className="display text-3xl sm:text-4xl">Your team name is only the beginning.</h2><div className="mt-6 grid gap-5 md:grid-cols-3">{[["Make it your own", "Team names, nicknames, sponsor logos, and player numbers become part of the artwork. Tell us what your league allows."], ["Choose the right fit", "Start with the standard crewneck or ask about another cut. Use our size charts before locking in everyone’s size."], ["Keep ordering organized", "Approve the artwork, then collect sizes and player details through your team-order link. Add coaches’ or supporters’ items as needed."]].map(([heading, text]) => <article key={heading} className="border border-line bg-steel p-5"><h3 className="display text-xl">{heading}</h3><p className="mt-3 text-muted">{text}</p></article>)}</div><p className="mt-5 text-sm text-muted">Starting price is merchandise only, plus applicable tax and Standard shipping. Premium cuts and fabrics may cost more.</p><div className="mt-4 flex flex-wrap gap-x-6"><Link href="/size-guide" className="inline-flex min-h-11 items-center text-brand underline">Check sizing →</Link><Link href="/pricing" className="inline-flex min-h-11 items-center text-brand underline">See all prices →</Link></div></section>
    <section className="border-y border-line bg-brand/5"><div className={leadContainer}><h2 className="display text-3xl">A themed tournament on the calendar?</h2><p className="mt-3 max-w-2xl text-muted">Go spooky, festive, or completely original. Explore seasonal inspiration, then tell us how you want to adapt it for your kickball team.</p><div className="mt-5 flex flex-wrap gap-4"><Link href="/halloween-jerseys" className={leadButton}>Halloween Jerseys →</Link><Link href="/christmas-jerseys" className={leadButton}>Christmas Jerseys →</Link></div></div></section>
    <TeamProductionNotes />
    <section className={`${leadContainer} text-center`}><h2 className="display text-4xl">Get your team out of plain tees.</h2><p className="mt-3 text-muted">Share your colors, estimated quantity, and next game date. We&apos;ll take it from there.</p><Link href={KICKBALL_DESIGN_URL} className={`${leadButton} mt-6`}>Start My Free Kickball Design →</Link></section>
    <LeadPageLinks />
  </div>;
}
