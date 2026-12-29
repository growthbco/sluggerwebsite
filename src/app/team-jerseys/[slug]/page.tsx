import css from "@/components/sport-catalog.module.css";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TeamEstimate } from "@/components/team-estimate";
import { TeamJerseyEstimate } from "@/components/team-jersey-estimate";
import { teamJerseys, findTeamJersey } from "@/lib/custom-team-catalog";
import { STANDARD_PRODUCTION_COPY } from "@/lib/customer-policy";
import { formatDollars } from "@/lib/pricing";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return teamJerseys.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const item = findTeamJersey((await params).slug);
  if (!item) notFound();
  const title = `Custom ${item.name.toLowerCase()} · ${formatDollars(item.unitCents)} each`;
  return {
    title, description: item.description, alternates: { canonical: item.path },
    openGraph: { title, description: item.description, url: item.path, images: [{ url: item.image, alt: item.example }] },
    twitter: { card: "summary_large_image", title, description: item.description, images: [item.image] },
  };
}

export default async function TeamJersey({ params }: Props) {
  const item = findTeamJersey((await params).slug);
  if (!item) notFound();
  const related = teamJerseys.filter((other) => other.sport === item.sport && other.slug !== item.slug);
  const photoShape = ["hardballers", "bowling-pin-pals", "flag-unicorns"].includes(item.photo)
    ? "aspect-[4/3]" : item.photo === "rockets" ? "aspect-square" :
      ["football-palms", "football", "hockey-all-night-grooves", "bowling-misfits"].includes(item.photo)
        ? "aspect-[3/4]" : "aspect-[9/10]";
  const site = "https://sluggerathletics.com";
  const product = {
    "@context": "https://schema.org", "@type": "Product",
    name: item.title,
    description: item.description, image: site + item.image, url: site + item.path,
    brand: { "@type": "Brand", name: "Slugger Athletics" },
    offers: {
      "@type": "Offer", url: site + item.path, price: (item.minimumCents / 100).toFixed(2),
      priceCurrency: "USD", seller: { "@id": site + "/#business" },
    },
  };

  return (
    <div className="py-8 sm:py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(product).replace(/</g, "\\u003c") }} />
      <nav aria-label="Breadcrumb" className={`${css.inner} mb-6 text-sm text-muted`}>
        <Link href="/team-uniforms" className="hover:underline">Team uniforms</Link>
        <span aria-hidden="true" className="px-3">/</span>
        <Link href={item.sportPath} className="text-brand hover:underline">{item.sport}</Link>
      </nav>
      <div className={css.detail}>
        <figure>
          <div className={`relative ${photoShape} bg-steel overflow-hidden rounded-md`}>
            <Image src={item.image} alt={item.example} fill unoptimized preload className="object-cover" />
          </div>
          <figcaption className="mt-3 text-sm text-muted">{item.photo === "football-palms" ? "Football artwork example. We’ll confirm your fit before production." : "A finished Slugger order. Your shirts use your own team colors and artwork."}</figcaption>
        </figure>
        <section>
          <div className={css.eyebrow}>Custom team order</div>
          <h1 className={css.title}>{item.name.slice(0, item.name.lastIndexOf(" "))}<span>{item.name.slice(item.name.lastIndexOf(" "))}</span></h1>
          <p className="mt-5 text-lg"><strong>{formatDollars(item.unitCents)} per shirt</strong> · {item.minimum} minimum per design</p>
          <p className="mt-3 leading-relaxed text-muted">{item.detail}</p>
          <p className="mt-3 leading-relaxed">
            Mix sizes on one roster. Sublimated artwork, player names and numbers are included. See our{" "}
            <Link href={item.sportPath + "#sport-faq"} className="text-brand hover:underline">{item.sport.toLowerCase()} ordering FAQs</Link>.
          </p>
          {item.sport === "Baseball" || item.sport === "Flag Football" ? (
            <TeamEstimate sport={item.sport} cuts={[{ slug: item.slug, style: item.style, unitCents: item.unitCents, minimum: item.minimum }]}
              defaultSlug={item.slug} defaultCount={item.minimum} />
          ) : (
            <TeamJerseyEstimate slug={item.slug} minimum={item.minimum} unitCents={item.unitCents} />
          )}
          <h2 className="display mt-6 text-xl">After you approve the design</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Use your approval link to submit the roster. Find your invoice in the{" "}
            <Link href="/portal" className="text-brand hover:underline">order portal</Link>. {STANDARD_PRODUCTION_COPY} Allow additional time for shipping.
          </p>
          <div className={css.more}>
            <Link href="/size-guide" className="hover:underline">Size guide</Link>
            <Link href="/shipping" className="hover:underline">Production and shipping</Link>
            <Link href="/contact" className="hover:underline">Request a team quote</Link>
          </div>
        </section>
      </div>
      {related.length > 0 && <nav aria-label="Compare styles" className={`${css.inner} mt-9 border-t pt-5 border-line flex flex-wrap gap-5`}>
        {related.map((other) => <Link className="text-brand hover:underline" key={other.slug} href={other.path}>
          {other.name} · {formatDollars(other.unitCents)} each
        </Link>)}
      </nav>}
    </div>
  );
}
