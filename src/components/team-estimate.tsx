"use client";

import Link from "next/link";
import { useState } from "react";
import { EMBROIDERY_FEE_CENTS, itemPriceCents } from "@/lib/team-order-pricing";
import { extrasFor, rosterCount, type LayerKey } from "@/lib/team-estimate";
import css from "./team-estimate.module.css";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const money = (cents: number) => dollars.format(cents / 100);

function Count({ value, min, onChange, invalid }: {
  value: string; min: number; onChange: (s: string) => void; invalid: boolean;
}) {
  return <label className={css.roster}>
    <span>Players &amp; coaches <small>{min} minimum per design</small></span>
    <input id="shirt-count" type="number" step="1" min={min} inputMode="numeric"
      aria-invalid={invalid} aria-describedby={invalid ? "estimate-error" : undefined}
      value={value} onChange={e => onChange(e.target.value)} />
  </label>;
}

function Start({ href, minimum }: { href?: string; minimum: number }) {
  if (!href) return <p className={css.error} role="alert" id="estimate-error">Enter a whole number of at least {minimum} to continue.</p>;
  return <Link className={css.start} prefetch={false} href={href}>Start a free design</Link>;
}

function ReturningTeam({ baseball = false }: { baseball?: boolean }) {
  if (baseball) return <details className={css.help}>
    <summary>Add a player or reorder</summary>
    <p><Link prefetch={false} href="/portal">Open your order</Link> and go to <b>Roster &amp; Sizes</b>. Add the player to an open roster or choose <b>Add a player or item</b> for a submitted order.</p>
    <p>A deposit or full payment locks the roster. <Link prefetch={false} href="/contact">Contact us</Link> to confirm pricing and delivery for additions. They may ship separately. See our <Link prefetch={false} href="/faq">ordering FAQ</Link> for details.</p>
  </details>;
  return <details className={css.reorder}>
    <summary>Add a player or reorder</summary>
    <p>Open your order in the portal and choose <b>Roster &amp; Sizes</b>. If the roster is still open, add the player there. For a submitted order, choose <b>Add a player or item</b>.</p>
    <p>A deposit or full payment locks the roster. We’ll confirm whether we can add items, what they’ll cost and when they can arrive. Additions may ship separately.</p>
    <div><Link prefetch={false} href="/portal">Open my order</Link><Link prefetch={false} href="/contact">Ask about a reorder</Link><Link prefetch={false} href="/faq">Ordering FAQ</Link></div>
  </details>;
}

type Cut = { slug: string; style: string; unitCents: number; minimum: number };
type Props = { sport: string; cuts: Cut[]; defaultSlug: string; defaultCount: number; withKit?: boolean };

export function TeamEstimate({ sport, cuts, defaultSlug, defaultCount, withKit = false }: Props) {
  const options = extrasFor(sport);
  const [selected, setSelected] = useState(defaultSlug);
  const [quantity, setQuantity] = useState(String(defaultCount));
  const [included, setIncluded] = useState(() => withKit ? ["pants", "hat"] : []);
  const cut = cuts.find(c => c.slug === selected) ?? cuts[0];
  const extras = options.filter(o => included.includes(o.key));
  const unit = extras.reduce((sum, item) => sum + item.cents, cut.unitCents);
  const count = rosterCount(quantity, cut.minimum, unit);
  const hasHat = included.includes("hat");
  const flag = sport === "Flag Football";
  const baseball = sport === "Baseball";
  const params = new URLSearchParams({ teamStyle: cut.slug });
  if (count) params.set("pieces", String(count));
  if (extras.length) params.set("extras", extras.map(x => x.key).join(","));
  return <div className={css.estimate} id="team-estimate">
    <div className={css.panel}>
      <div className={css.choices}>
        <Count min={cut.minimum} value={quantity} invalid={!count} onChange={setQuantity} />
        {cuts.length > 1 ? <div className={css.cut}>
          <div className={css.styleRow}>
            <label htmlFor="estimate-style">Jersey style</label>
            <Link href={`/team-jerseys/${cut.slug}`} prefetch={false} target="_blank" rel="noopener"
              aria-label={`See a ${cut.style.toLowerCase()} jersey example in a new tab`}>View example</Link>
          </div>
          <select id="estimate-style" value={cut.slug} onChange={e => setSelected(e.target.value)}>
            {cuts.map(c => <option key={c.slug} value={c.slug}>{c.style} · {money(c.unitCents)} each</option>)}
          </select>
        </div> : <p className={css.line}><span>{flag ? "Sleeveless jersey" : cut.style + " jersey"}</span><b>{money(cut.unitCents)} each</b></p>}
        {options.map(o => <label key={o.key} className={css.option}>
          <input type="checkbox" checked={included.includes(o.key)} onChange={e => {
            const checked = e.target.checked;
            setIncluded(prev => checked ? [...prev, o.key] : prev.filter(k => k !== o.key));
          }} />
          <span>{o.title}{o.key === "belt" && <small>One size</small>}{o.key === "socks" && <small>Per pair</small>}</span><strong>{o.key === "hat" ? "From " : "+"}{money(o.cents)}</strong>
        </label>)}
        {flag && <p className={css.fit}>This estimate covers the sleeveless cut. <Link prefetch={false} href="/size-guide#flag-football">Check jersey sizes</Link> or <Link prefetch={false} href="/contact">ask about short sleeves</Link>.</p>}
      </div>
      <div className={css.total}>
        <p className={css.kicker}>{extras.length ? "Team subtotal" : "Shirt subtotal"}</p>
        <output id="shirt-subtotal" htmlFor="shirt-count" aria-live="polite">
          {count ? (hasHat ? "From " : "") + money(unit * count) : "—"}
        </output>
        <p>{count ? count + " × " : ""}{money(unit)} per player{count && extras.length > 0 ? " · " + count * (1 + extras.length) + " pieces" : ""}</p>
        <p className={css.fine}>Before tax, shipping and optional upgrades.{hasHat && <> New hat artwork may require a separate one-time {money(EMBROIDERY_FEE_CENTS)} embroidery setup fee.</>}</p>
        <Start href={count ? "/design?" + params.toString() + "#team-brief" : undefined} minimum={cut.minimum} />
        <p className={css.fine}>Review your proof before ordering. No payment is due today.</p>
      </div>
    </div>
    <ReturningTeam baseball={baseball} />
  </div>;
}

// A cut diagram shows the zipper length without implying a fabric or finish.
function ZipSketch({ full }: { full: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 120 104" width="100" height="86" fill="none" stroke="#1a252c" strokeWidth="1.8" strokeLinejoin="round">
    <path fill="#24343c" d="M45 13 48 4h24l3 9 20 8 15 52-11 5-14-33v47H35V45L21 78l-11-5 15-52z" />
    <path fill="#e9b647" stroke="none" d="m45 13 12 7v6L34 19zm30 0-12 7v6l23-7z"/>
    <path stroke="#90a0a5" d="M35 44 29 24m56 20 6-20M35 86h50M45 13l15 7 15-7" />
    <path stroke="#faf8f0" strokeWidth="2.5" d={full ? "M60 16v76" : "M60 16v24"} />
    <path stroke="#e9b647" strokeWidth="4" d="M60 17v7"/>
    <path stroke="#b4c3c4" d="M39 70l9-8m33 8-9-8M12 68l11 5m85-5-11 5"/>
  </svg>;
}

type JacketStyle = { key: LayerKey; name: string; description: string };

export function JacketEstimate({ styles, minimum }: { styles: JacketStyle[]; minimum: number }) {
  const [quantity, setQuantity] = useState("12");
  const [layer, setLayer] = useState<LayerKey>("jacket");
  const count = rosterCount(quantity, minimum, Math.max(...styles.map(s => itemPriceCents(s.key))));
  return <div className={css.estimate} id="team-estimate">
    <div className={css.wrap}>
      <Count value={quantity} min={minimum} onChange={setQuantity} invalid={!count} />
      <fieldset className={css.layers}>
        <legend>Choose a style</legend>
        {styles.map(s => <label key={s.key} className={css.layer}>
          <input type="radio" name="jacket-style" value={s.key} checked={s.key === layer} onChange={() => setLayer(s.key)}/>
          <ZipSketch full={s.key === "jacket"} />
          <span className={css.styleName}>{s.name}</span>
          <strong>{money(itemPriceCents(s.key))} each</strong>
          <span className={css.copy}>{s.description}</span>
          <span className={css.layerTotal}>{count ? money(count * itemPriceCents(s.key)) : "—"} <small>team subtotal</small></span>
        </label>)}
      </fieldset>
      <div className={css.action}>
        <div aria-live="polite"><b>{styles.find(s => s.key === layer)?.name}</b> · {count ? money(count * itemPriceCents(layer)) : "—"}
        <p className={css.fine}>Before tax, shipping and optional upgrades.</p></div>
        <Start href={count ? "/design?outerwear=" + layer + "&pieces=" + count + "#team-brief" : undefined} minimum={minimum}/>
      </div>
      <div className={css.chartLinks}><Link prefetch={false} href="/size-guide#jackets">Compare size charts</Link><a href="#full-zip-example">See the full-zip jacket</a><Link prefetch={false} href="/contact">Ask about youth sizing</Link></div>
    </div>
    <ReturningTeam />
  </div>;
}
