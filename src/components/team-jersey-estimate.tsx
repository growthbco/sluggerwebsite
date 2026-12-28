"use client";

import css from "./sport-catalog.module.css";
import { useState } from "react";
import Link from "next/link";
import { formatDollars } from "@/lib/pricing";

type Props = { slug: string; minimum: number; unitCents: number };

export function TeamJerseyEstimate({ slug, minimum, unitCents }: Props) {
  const [quantity, setQuantity] = useState(String(minimum));
  const count = Number(quantity);
  const valid = /^\d+$/.test(quantity) && count >= minimum && Number.isSafeInteger(count * unitCents);
  return (
    <div className={css.estimate}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <label htmlFor="shirt-count">
          Shirts per design
          <input id="shirt-count" type="number" min={minimum} step="1" inputMode="numeric"
            value={quantity} onChange={(e) => setQuantity(e.target.value)} aria-invalid={!valid}
            aria-describedby="shirt-subtotal" />
        </label>
        <div className="text-right min-w-0">
          <p>Shirt subtotal</p>
          <output id="shirt-subtotal" htmlFor="shirt-count" aria-live="polite">
            {valid ? formatDollars(count * unitCents) : "—"}
          </output>
        </div>
      </div>
      <p className="mt-3">
        {valid ? "Before tax and shipping. Other items and rush service are separate." : `Enter a whole number of at least ${minimum} shirts for one design.`}
      </p>
      <Link href={`/design?teamStyle=${slug}${valid ? "&pieces=" + count : ""}#team-brief`}>
        Start a free design
      </Link>
      <p className="mt-3">Review your proof before ordering. No payment is due today.</p>
    </div>
  );
}
