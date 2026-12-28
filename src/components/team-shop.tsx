"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { formatDollars } from "@/lib/pricing";
import { LARGE_ORDER_RUSH_FEE_CENTS, LARGE_ORDER_RUSH_PIECES, RUSH_FEE_CENTS, RUSH_PRODUCTION_DAYS, STANDARD_PRODUCTION_COPY, STANDARD_PRODUCTION_DAYS } from "@/lib/customer-policy";
import css from "./team-home.module.css";

type Sport = {
  sport: string;
  href: string;
  minimum: number;
  prices: { label: string; cents: number }[];
};
const cards = [
  { name: "Baseball", file: "hardballers", alt: "Hardballers red and navy jerseys" },
  { name: "Softball", file: "retro", alt: "Slugger Athletics ’90s jersey" },
  { name: "Flag Football", file: "flag-unicorns", alt: "Pink Fluffy Unicorns game shirts" },
  { name: "Football", file: "football", alt: "Red Georgia football jersey" },
  { name: "Bowling", file: "bowling-pin-pals", alt: "Pin Pals camp collar shirts" },
  { name: "Pool & Billiards", file: "/home/pool.webp", alt: "Black and gold Corner Pocket polo concept" },
  { name: "Volleyball", file: "/home/nextgen.webp", alt: "Gold Next Generation volleyball design proof" },
  { name: "Soccer", file: "soccer-rangers", alt: "Rangers jersey and shorts" },
];

function Fact({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return <>
    <svg width="25" height="25" viewBox="0 0 24 24" strokeWidth="1.65" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">{icon}</svg>
    <span>{title}<small>{children}</small></span>
  </>;
}

export function TeamShop({ catalog }: { catalog: Sport[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<"price" | "minimum" | "time">("price");
  const [selection, setSelection] = useState("Baseball");
  const [style, setStyle] = useState(0);
  const [quantity, setQuantity] = useState("12");
  const selected = catalog.find(item => item.sport === selection) ?? catalog[0];
  const standard = catalog.find(s => s.sport === "Baseball") ?? catalog[0];
  const cheer = catalog.find(s => s.sport === "Cheer");
  const unit = selected.prices[style] ?? selected.prices[0];
  const qty = Number(quantity);
  const valid = Number.isInteger(qty) && qty >= selected.minimum && qty <= 9999;

  function pick(sport: string, pictured = false) {
    setSelection(sport);
    setStyle(pictured && sport === "Bowling" ? 1 : 0);
  }
  function open(mode: typeof view, sport?: string) {
    if (sport) pick(sport, true);
    setView(mode);
    dialog.current?.showModal();
    dialog.current?.scrollTo(0,0);
  }

  return <>
    <section className={css.facts} aria-label="Quick answers">
      <div className={css.factRow}>
        <button onClick={() => open("price")}>
          <Fact title={`Jerseys from ${formatDollars(standard.prices[0].cents)}`} icon={<><path d="M3 3h9l9 9a2 2 0 0 1 0 3l-6 6a2 2 0 0 1-3 0l-9-9z"/><circle cx="8" cy="8" r="1.5"/></>}>Estimate your cost</Fact>
        </button>
        <button onClick={() => open("minimum")}>
          <Fact title={`${standard.minimum} per design`} icon={<path d="M8 3 2 6l2 5 3-1v11h10V10l3 1 2-5-6-3a4 4 0 0 1-8 0Z"/>}>Order minimums</Fact>
        </button>
        <button onClick={() => open("time")}>
          <Fact title={`${STANDARD_PRODUCTION_DAYS/7}-week production`} icon={<><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4m-8 9 3 2 5-5"/></>}>{RUSH_PRODUCTION_DAYS/7}-week rush from {formatDollars(RUSH_FEE_CENTS)}</Fact>
        </button>
        <Link href="/size-guide">
          <Fact title="Size guide" icon={<path d="m2 16 14-14 6 6L8 22zM6 12l2 2m1-5 3 3m0-6 2 2"/>}>Youth &amp; adult charts</Fact>
        </Link>
      </div>
    </section>
    <section className={css.shop} aria-labelledby="home-sports">
      <div className={css.inner}>
        <div className={css.row}>
          <h2 id="home-sports">Shop by sport</h2>
          <Link href="/team-uniforms">All sports</Link>
        </div>
        <div className={css.grid}>
          {cards.map(({name, file, alt}) => {
            const sport = catalog.find(item => item.sport === name);
            if (!sport) return null;
            const src = file.startsWith("/") ? file : `/sports/teams/${file}.webp`;
            const price = formatDollars(sport.prices[0].cents);
            return <article key={name}>
              <Link href={sport.href} prefetch={false} className={css.product}>
                <div className={css.image}><Image src={src} fill alt={alt} sizes="(max-width: 720px) 45vw, (max-width: 1450px) 22vw, 316px" style={{objectFit:file.startsWith("/") ? "contain" : "cover"}} /></div>
                <h3>{name}</h3>
              </Link>
              <div className={css.itemCost}>
                <span>{name === "Pool & Billiards" ? `Polo ${price}` : `From ${price}`}</span>
                <button aria-label={`Estimate ${name} cost`} onClick={() => open("price", name)}>Estimate</button>
              </div>
            </article>;
          })}
        </div>
        <nav className={css.more} aria-label="More sports">
          {catalog.filter(sport => !cards.some(card => card.name === sport.sport)).map(item =>
            <Link prefetch={false} key={item.href} href={item.href}>{item.sport}</Link>)}
          <Link href="/custom-kickball-jerseys">Kickball</Link>
          <Link href="/design">Other sports</Link>
        </nav>
      </div>
    </section>
    <dialog className={css.dialog} ref={dialog} aria-labelledby="estimate-heading"
      onClick={event => { if (event.target === dialog.current) dialog.current.close(); }}>
      <div>
        <div className={css.dialogBar}>
          <h2 id="estimate-heading">{view === "price" ? "Estimate your cost" : view === "time" ? "Production & shipping" : "Order minimums"}</h2>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        </div>
        {view === "price" ? <div className={css.dialogBody}>
          <label>Sport<select value={selected.sport} onChange={e => pick(e.target.value)}>
            {catalog.map(s => <option key={s.href}>{s.sport}</option>)}
          </select></label>
          {selection === "Volleyball" && <figure>
            <div className={css.proofs}>
              <Image src="/home/alumni.webp" width={620} height={349} alt="Alumni volleyball uniform proof" />
              <Image src="/home/nextgen.webp" width={620} height={349} alt="Next Generation volleyball uniform proof" />
            </div>
            <figcaption>Example designs · Alumni and Next Generation</figcaption>
          </figure>}
          <div className={css.fields}>
            <label>Style<select value={style} onChange={e => setStyle(Number(e.target.value))}>
              {selected.prices.map((p,i) => <option key={p.label} value={i}>{p.label} · {formatDollars(p.cents)}</option>)}
            </select></label>
            <label>Quantity<input inputMode="numeric" type="number" min={selected.minimum} max={9999} value={quantity} onChange={e => setQuantity(e.target.value)} /></label>
          </div>
          <div className={css.total} aria-live="polite">{valid ? <>
            <span>{qty} × {formatDollars(unit.cents)} each</span>
            <strong>{(qty*unit.cents/100).toLocaleString("en-US", {style:"currency",currency:"USD", maximumFractionDigits:0})}</strong>
          </> : <span>Enter a whole number between {selected.minimum} and 9,999.</span>}</div>
          <p>Minimum of {selected.minimum} {selection === "Cheer" ? "sets" : "pieces"} per design. Estimate excludes shipping, tax and rush fees.</p>
          <div className={css.dialogActions}>
            <Link href={`/design?sport=${encodeURIComponent(selection)}`} className={css.gold}>Get a free mockup</Link>
            <Link href={selected.href}>See {selection.toLowerCase()} options</Link>
            <Link href="/pricing">Full price list</Link>
          </div>
        </div> : view === "time" ? <div className={css.dialogBody}>
          <p><strong>Standard</strong> {STANDARD_PRODUCTION_COPY} Shipping is separate.</p>
          <p><strong>Rush</strong> Confirmed {RUSH_PRODUCTION_DAYS/7}-week production costs {formatDollars(RUSH_FEE_CENTS)} for up to {LARGE_ORDER_RUSH_PIECES-1} pieces or {formatDollars(LARGE_ORDER_RUSH_FEE_CENTS)} for {LARGE_ORDER_RUSH_PIECES} or more. Shipping is included. Full payment is due before production.</p>
          <p>Allow extra time for delivery either way. Send your game date and ZIP code so we can check your deadline.</p>
          <div className={css.dialogActions}><Link className={css.gold} href="/contact">Check my deadline</Link><Link href="/shipping">Shipping details</Link></div>
        </div> : <div className={css.dialogBody}>
          <p>Most custom jerseys start at {standard.minimum} pieces per design. Mix sizes, names and numbers within the same design.</p>
          {cheer && <p>Cheer uniforms start at {cheer.minimum} sets. For reorders or smaller groups, send us your team name and quantity.</p>}
          <div className={css.dialogActions}><button className={css.gold} onClick={() => setView("price")}>Estimate your cost</button><Link href="/contact">Contact Slugger</Link></div>
        </div>}
      </div>
    </dialog>
  </>;
}
