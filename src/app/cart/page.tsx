"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import css from "@/components/shopping.module.css";
import { useCart } from "@/lib/cart";
import { formatPrice } from "@/lib/catalog";

export default function CartPage() {
  const { items, count, subtotalCents, setQuantity, remove } = useCart();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function checkout() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.map((i) => ({
            slug: i.slug,
            size: i.size,
            customization: i.customization,
            quantity: i.quantity,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Checkout failed");
      window.location.href = data.url;
    } catch (e) {
      setError((e as Error).message);
      setLoading(false);
    }
  }

  return (
    <div className={css.shop}>
      <div className={`${css.wrap} ${css.block}`}>
        <p className={css.kicker}>Slugger Athletics</p>
        <h1 className={css.title}>Your Cart</h1>

        {items.length === 0 ? (
          <div className="mt-6">
            <p className={css.intro}>Your cart is empty.</p>
            <div className={css.actions}>
              <Link href="/team-uniforms" className={css.gold}>Shop uniforms</Link>
              <Link href="/custom-jersey-maker" className={css.outline}>Design with AI</Link>
            </div>
          </div>
        ) : (
          <div className="mt-8 grid gap-8 lg:gap-14 lg:grid-cols-[minmax(0,1fr)_minmax(320px,32%)]">
            <div>
              <ul className="border-t border-line">
                {items.map((i) => (
                  <li key={i.key} className={css.cartLine}>
                    <Link href={`/product/${i.slug}`} aria-label={i.name}>
                      <Image src={i.image} alt={i.name} width={96} height={96} unoptimized />
                    </Link>
                    <div className="min-w-0 wrap-anywhere">
                      <h2 className="font-bold text-base sm:text-lg leading-tight">
                        <Link href={`/product/${i.slug}`} className="hover:text-brand">{i.name}</Link>
                      </h2>
                      {i.size && <p className="mt-1 text-sm text-muted">Size {i.size}</p>}
                      {i.customization && Object.entries(i.customization).map(([k, v]) =>
                        v ? <p key={k} className="text-sm text-muted">{k} · {v}</p> : null,
                      )}
                    </div>
                    <p className="font-semibold">{formatPrice(i.unitPriceCents * i.quantity)}</p>
                    <div className={css.cartControls}>
                      <div className={css.stepper} role="group" aria-label={`Quantity for ${i.name}`}>
                        <button type="button" onClick={() => setQuantity(i.key, i.quantity - 1)} aria-label="Decrease quantity">−</button>
                        <span aria-live="polite">{i.quantity}</span>
                        <button type="button" onClick={() => setQuantity(i.key, i.quantity + 1)} aria-label="Increase quantity">+</button>
                      </div>
                      <button type="button" onClick={() => remove(i.key)} className={`${css.textLink} min-h-11 text-sm text-muted`}>Remove</button>
                    </div>
                  </li>
                ))}
              </ul>
              <Link href="/team-uniforms" className={`${css.textLink} inline-block mt-6 text-sm`}>Continue shopping</Link>
            </div>

            <aside className={css.summary}>
              <h2 className={css.minor}>Order summary</h2>
              <div className="mt-5 pt-4 border-t border-black/20 flex justify-between gap-3 text-base">
                <span>Subtotal ({count} {count === 1 ? "item" : "items"})</span>
                <strong aria-live="polite">{formatPrice(subtotalCents)}</strong>
              </div>
              <p className="mt-1 text-sm text-black/70">Shipping calculated at checkout.</p>
              <button
                type="button"
                onClick={checkout}
                disabled={loading}
                className={`${css.gold} mt-5 w-full disabled:opacity-60`}
              >
                {loading ? "Starting checkout…" : "Checkout"}
              </button>
              {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
              <p className="mt-3 text-xs text-black/70 text-center">Secure checkout · Free design proofs</p>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
