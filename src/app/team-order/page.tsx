import { approvedDesignOptions } from "@/lib/approved-design-options";
import type { Metadata } from "next";
import Link from "next/link";
import css from "@/components/team-tools.module.css";
import { TeamOrderForm } from "@/components/team-order-form";
import { dbEnabled } from "@/db";
import { getByStatusToken, approvedMockupImages } from "@/lib/design-requests";
import { itemsForDesignRequest } from "@/lib/team-orders";

export const metadata: Metadata = {
  alternates: { canonical: "/team-order" },
  title: "Team Order - Outfit Your Whole Team",
  description:
    "Start a custom team order with Slugger Athletics. Pick your jersey style and add your roster - name, number, and size. Free design, fast turnaround.",
};

type Prefill = {
  designToken: string;
  teamName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  approvedDesignUrl: string | null;
  /** Item keys derived from what the design actually covers - pre-selected on
   *  the form so the order can't drift from the design (e.g. a hoodie design
   *  accidentally ordered as crew-neck jerseys). */
  items: string[];
  sport: string | null;
  designJerseyStyle: string | null;
  rush: boolean;
  whiteLabel: boolean;
  neededBy: string | null;
  /** Every approved colorway/design a player can pick from. When there's more
   *  than one (e.g. "Pin Daddy" / "Pin Mommy"), the roster form shows a design
   *  picker per row so each size ties to the right artwork. */
  designs: { label: string; image: string; sku: string | null }[];
};

export default async function TeamOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ design?: string }>;
}) {
  const { design } = await searchParams;

  // If the user arrived from an approved design, pre-fill the form so they
  // don't have to retype team/contact and the order is auto-linked.
  let prefill: Prefill | null = null;
  if (design && dbEnabled()) {
    const req = await getByStatusToken(design);
    if (req && (req.status === "approved" || req.status === "ordered")) {
      // Every approved colorway players can pick from, labeled from proofLabels
      // when set (matches how the "Add to this order" flow builds its picker).
      const designs = approvedDesignOptions(approvedMockupImages(req), req.proofLabels, req.designSkus);
      if (designs.length > 0) {
        prefill = {
          designToken: design,
          teamName: req.teamName,
          contactName: req.contactName,
          contactEmail: req.contactEmail,
          contactPhone: req.contactPhone ?? "",
          approvedDesignUrl: req.approvedDesignUrl,
          items: itemsForDesignRequest(req),
          sport: req.sport,
          designJerseyStyle: req.jerseyStyle,
          rush: req.rush,
          whiteLabel: req.whiteLabel,
          neededBy: req.neededBy?.toISOString().slice(0, 10) ?? null,
          designs,
        };
      }
    }
  }

  return (
    <div className={`${css.tool} ${css.order}`}>
      <header className={css.intro}>
        <div>
          <p className="shop-label">For coaches &amp; teams</p>
          <h1 className="display">Start a <span>Team Order</span></h1>
          <p>Enter your roster or share a link so players can add their own sizes. For gear like socks and hats, just enter the total for each size.</p>
        </div>
        <Link className={css.alternate} href="/size-guide" target="_blank" rel="noopener">
          <svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">
            <path d="m2 16 14-14 6 6L8 22zM6 12l2 2m1-5 3 3m0-6 2 2"/>
          </svg>
          Size guide<span className="sr-only"> (opens in new tab)</span>
        </Link>
      </header>
      {prefill && (
        <div className={css.approval}>
          <strong>✓ Design approved and attached to this order</strong>
          <p>Your team and contact info are pre-filled. Just add your roster below.</p>
        </div>
      )}
      <div className={css.roster}>
        <TeamOrderForm prefill={prefill ?? undefined} />
      </div>
    </div>
  );
}
