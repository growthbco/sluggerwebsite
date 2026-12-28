"use client";

import { useState } from "react";
import Link from "next/link";
import css from "./shopping.module.css";
import { useCart } from "@/lib/cart";

type Props = {
  slug: string;
  name: string;
  image: string;
  priceCents: number;
  sizes: string[];
  inStock: boolean;
  // Customization fields offered for this product (e.g. Player Name, Number).
  customFields?: { label: string; maxLength?: number }[];
};

export function ProductPurchase({
  slug,
  name,
  image,
  priceCents,
  sizes,
  inStock,
  customFields = [],
}: Props) {
  const { add, count } = useCart();
  const [size, setSize] = useState<string>(sizes[0] ?? "");
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);

  const needsSize = sizes.length > 0;
  const canAdd = inStock && (!needsSize || size);

  function handleAdd() {
    add(
      {
        slug,
        name,
        image,
        size: size || undefined,
        customization: Object.keys(custom).length ? custom : undefined,
        unitPriceCents: priceCents,
      },
      qty,
    );
    setAdded(true);
    setTimeout(() => setAdded(false), 2000);
  }

  return (
    <div className="space-y-5">
      {needsSize && (
        <div role="group" aria-label="Size">
          <div className="flex justify-between items-center text-sm font-semibold">
            <span>Size</span>
            <Link className={css.textLink} href="/size-guide">Size guide</Link>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {sizes.map((s) => (
              <button
                type="button"
                key={s}
                aria-pressed={size === s}
                onClick={() => setSize(s)}
                className={`min-w-12 min-h-11 px-3 rounded text-sm font-semibold border transition-colors ${
                  size === s
                    ? "bg-brand text-on-brand border-brand"
                    : "bg-steel border-line text-foreground hover:border-brand"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      {customFields.length > 0 && (
        <div className={customFields.length === 2 ? "grid gap-3 grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]" : "space-y-3"}>
          {customFields.map((f) => (
            <label key={f.label} className="block text-sm font-semibold min-w-0">
              {f.label}
              <input
                type="text"
                maxLength={f.maxLength}
                value={custom[f.label] ?? ""}
                onChange={(e) => setCustom((c) => ({ ...c, [f.label]: e.target.value }))}
                placeholder={`Enter ${f.label.toLowerCase()}`}
                className="mt-2 w-full rounded bg-steel border border-line px-3 py-2.5 text-base font-normal text-foreground placeholder:text-muted/75 focus:border-brand"
              />
            </label>
          ))}
        </div>
      )}
      <div className="flex items-center gap-3">
        <div className={css.stepper} role="group" aria-label="Quantity">
          <button type="button" aria-label="Decrease quantity" onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
          <span aria-live="polite">{qty}</span>
          <button type="button" aria-label="Increase quantity" onClick={() => setQty((q) => q + 1)}>+</button>
        </div>
        <button
          type="button"
          onClick={handleAdd}
          disabled={!canAdd}
          className={`${css.gold} flex-1 disabled:opacity-50 disabled:cursor-not-allowed`}
          aria-live="polite"
        >
          {!inStock ? "Sold out" : added ? "Added ✓" : "Add to cart"}
        </button>
      </div>
      {count > 0 && <Link className={`${css.textLink} inline-block text-sm`} href="/cart">View cart ({count})</Link>}
      {needsSize && !size && <p className="text-xs text-muted">Select a size to continue.</p>}
    </div>
  );
}
