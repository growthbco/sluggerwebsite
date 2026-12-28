import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import css from "@/components/team-tools.module.css";
import { DesignIntakeForm } from "@/components/design-intake-form";
import { resolveHalloweenConcept } from "@/lib/halloween-designs";
import { resolveChristmasConcept } from "@/lib/christmas-designs";
import { isKickballCampaign } from "@/lib/lead-inquiries";
import { parseExtras, layerKey, rosterCount } from "@/lib/team-estimate";
import { itemPriceCents } from "@/lib/team-order-pricing";
import { minPiecesForItems } from "@/lib/order-items";
import { findTeamJersey } from "@/lib/custom-team-catalog";

export const metadata: Metadata = {
  title: "Start a Design - Custom Jersey & Uniform Design",
  description:
    "Start your custom design with Slugger Athletics. Upload inspiration, describe your look, and our in-house designer creates a free mockup for you to approve. No commitment.",
  alternates: { canonical: "/design" },
};

export default async function DesignPage({ searchParams }: { searchParams: Promise<{ campaign?: string; concept?: string; sport?: string; teamStyle?: string; pieces?: string; extras?: string; outerwear?: string }> }) {
  const params = await searchParams;
  const concept = resolveHalloweenConcept(params.campaign, params.concept);
  const christmasConcept = resolveChristmasConcept(params.campaign, params.concept);
  const kickball = isKickballCampaign(params.campaign);
  // Only catalog entries can supply a cut. Never take an arbitrary style or price from a URL.
  const jersey = concept || christmasConcept || kickball ? undefined : findTeamJersey(params.teamStyle);
  const layer = !params.teamStyle && !params.campaign ? layerKey(params.outerwear) : undefined;
  const extras = jersey ? parseExtras(jersey.sport, params.extras) : [];
  const fromEstimator = !!layer || jersey?.sport === "Baseball" || jersey?.sport === "Flag Football";
  const pieces = jersey
    ? rosterCount(params.pieces, jersey.minimum, extras.reduce((sum, e) => sum + e.cents, jersey.unitCents))
    : layer ? rosterCount(params.pieces, minPiecesForItems([layer]), itemPriceCents(layer)) : undefined;
  const initialSport = jersey?.sport || (layer ? "Team Jackets" : "") || (typeof params.sport === "string" ? params.sport.trim().slice(0, 80) : "") || (kickball ? "Kickball" : "");
  return (
    <div className={`${css.tool} ${css.design}`}>
      <header className={css.intro}>
        <div>
          <p className="shop-label">Free mockup</p>
          <h1 className="display">Start Your <span>Design</span></h1>
          <p>Tell us about your team and our in-house designer will create a custom mockup for you. No design fee or commitment to order.</p>
        </div>
        <Link href="/custom-jersey-maker" className={css.alternate}>
          <svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">
            <path d="m10 4 2.5 6.5L19 13l-6.5 2.5L10 22l-2.5-6.5L1 13l6.5-2.5L10 4ZM19 1v6m-3-3h6m-3 13v4m-2-2h4"/>
          </svg>
          Try the free AI builder
        </Link>
      </header>
      <div id="team-brief" className={css.brief}>
        <DesignIntakeForm
          key={`${concept ? `halloween:${concept}` : christmasConcept ? `christmas:${christmasConcept}` : kickball ? "kickball" : "general"}:${initialSport}:${jersey?.slug ?? ""}:${pieces ?? ""}:${layer ?? ""}:${extras.map(e => e.key).join(",")}`}
          initialSport={initialSport}
          initialStyle={jersey?.style}
          initialPieces={pieces}
          initialPlayers={fromEstimator ? pieces : undefined}
          initialExtras={extras.map(e => e.label)}
          initialLayer={layer}
          halloweenConcept={concept}
          christmasConcept={christmasConcept}
          kickball={kickball}
        />
      </div>
      <aside className={css.nextSteps} aria-labelledby="design-steps">
        <Image src="/sports/teams/sluggers.webp" alt="Matching pinstripe jerseys with individual player names and numbers" width={1440} height={1080} sizes="(max-width: 960px) 90vw, 30vw"/>
        <div>
          <h2 id="design-steps" className="display">How it works</h2>
          <ol>
            <li>Describe your idea or upload a logo, sketch or photo.</li>
            <li>Our designer sends a free proof for your team to review.</li>
            <li>Approve your design when you’re ready, then build your roster and order.</li>
          </ol>
          <Link href="/gallery">Browse team designs</Link>
        </div>
      </aside>
    </div>
  );
}
