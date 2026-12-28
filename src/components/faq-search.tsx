"use client";

import { useState } from "react";
import Link from "next/link";
import type { Faq } from "@/lib/faqs";
import css from "./shop-help.module.css";

export function FaqSearch({ items }: { items: Faq[] }) {
  const [query,setQuery] = useState("");
  const words = query.toLowerCase().trim().split(/\s+/);
  const matches = items.filter(({q, a}) => words.every(word => (q+" "+a).toLowerCase().includes(word)));
  return (
    <div>
      <header className={css.heading}>
        <span className="shop-label">Help &amp; FAQs</span>
        <h1 className="display">Frequently Asked <span>Questions</span></h1>
        <div className={css.search}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6" /></svg>
          <input type="search" aria-label="Search questions and answers" placeholder="Search pricing, sizing, shipping…" value={query} onChange={e=>setQuery(e.target.value)}/>
        </div>
      </header>
      <div className="shop-paper">
        <div className={css.help}>
          <div>
            <p className={css.match} role="status">{query.trim() ? `${matches.length} matching ${matches.length===1?"question":"questions"}` : "Ordering custom gear"}</p>
            {matches.map(({ q, a, link }) =>
              <details className="shop-question" key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
                {link && <Link href={link.href}>{link.label}</Link>}
              </details>
            )}
            {!matches.length && <div className="py-6">
              Try another search or <button type="button" className="underline" onClick={()=>setQuery("")}>show all questions</button>.
            </div>}
          </div>
          <aside>
            <h2 className="display text-2xl">Still have a question?</h2>
            <p className="mt-3 text-muted">Email <a href="mailto:apparel@sluggerathletics.com">apparel@sluggerathletics.com</a> or call <a href="tel:+13524147270">352-414-7270</a>.</p>
            <nav aria-label="Ordering help">
              <Link href="/pricing">See prices</Link>
              <Link href="/size-guide">Check your size</Link>
              <Link href="/portal">Find your order</Link>
              <Link href="/contact">Contact Slugger</Link>
            </nav>
            <Link href="/team-order" className="inline-block mt-6 clip-slant bg-brand text-on-brand display px-6 py-3">Start a Team Order</Link>
          </aside>
        </div>
      </div>
    </div>
  );
}
