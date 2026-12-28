import Link from "next/link";
import { RUSH_PRICE_COPY } from "@/lib/customer-policy";

export const leadButton = "display inline-flex min-h-12 w-full items-center justify-center bg-brand px-5 py-3 text-center text-on-brand hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand sm:w-auto";
export const leadContainer = "mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16";

export function TeamProductionNotes() {
  return <section className="border-y border-line bg-steel"><div className={`${leadContainer} grid gap-6 md:grid-cols-2`}>
    <div><h2 className="display text-3xl">Plan around your first game.</h2><p className="mt-3 text-muted">Tell us your requested in-hand date. Production begins after final artwork, order details, and the required payment. Carrier transit follows production; dates require our confirmation.</p><Link href="/shipping" className="mt-3 inline-flex min-h-11 items-center text-brand underline">Shipping and delivery details</Link></div>
    <div className="space-y-4"><p className="text-muted"><strong className="text-foreground">Standard: 3-week production.</strong> 50% deposit required. Shipping quoted separately, or free Ocala pickup.</p><p className="text-muted"><strong className="text-foreground">Rush: 2-week production.</strong> {RUSH_PRICE_COPY}, with shipping included. Full payment and availability confirmation required. Full team orders only—not individual team-store purchases.</p></div>
  </div></section>;
}

export function LeadPageLinks({ className }: { className?: string }) {
  return <nav aria-label="More team ordering options" className={className ?? `${leadContainer} grid gap-3 sm:grid-cols-3`}>
    {[["/custom-kickball-jerseys", "Custom Kickball Jerseys"], ["/league-uniform-packages", "League Uniform Packages"], ["/jersey-samples", "Request a Jersey Sample"]].map(([href, label]) => (
      <Link key={href} href={href} className={className ? undefined : "display flex min-h-14 items-center justify-between gap-3 border border-line bg-steel p-4 hover:border-brand"}>
        {label}
      </Link>
    ))}
  </nav>;
}
