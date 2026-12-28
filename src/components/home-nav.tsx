"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { CartButton } from "@/components/cart-button";
import styles from "./home-nav.module.css";

type NavItem = { href: string; label: string };

const main = [
  { href: "/pricing", label: "Pricing" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/gallery", label: "Gallery" },
];

const gear = [
  { href: "/custom-sublimated-jerseys", label: "Custom jerseys" },
  { href: "/custom-practice-jerseys", label: "Practice jerseys" },
  { href: "/custom-hats", label: "Embroidered hats" },
  { href: "/custom-beanies", label: "Beanies" },
  { href: "/custom-jackets", label: "Team jackets" },
  { href: "/custom-hoodies", label: "Hoodies" },
  { href: "/hype-chains", label: "Hype chains" },
  { href: "/embroidery", label: "Embroidery" },
];

const team = [
  { href: "/custom-jersey-maker", label: "Design with AI" },
  { href: "/design", label: "Free design" },
  { href: "/team-order", label: "Build roster" },
  { href: "/team-stores", label: "Team stores" },
  { href: "/league-uniform-packages", label: "League packages" },
  { href: "/jersey-samples", label: "Jersey samples" },
];

const help = [
  { href: "/size-guide", label: "Size guide" },
  { href: "/faq", label: "Support" },
  { href: "/contact", label: "Contact" },
];

function LinkGroup({ title, links, wide = false }: { title: string; links: NavItem[]; wide?: boolean }) {
  const current = usePathname();
  return (
    <section className={wide ? styles.wide : undefined}>
      <h2>{title}</h2>
      <div className={styles.links}>
        {links.map(({ href, label }) => (
          <Link key={href} href={href} aria-current={current === href ? "page" : undefined} prefetch={false}>{label}</Link>
        ))}
      </div>
    </section>
  );
}

export function HomeNav({ uniforms }: { uniforms: NavItem[] }) {
  const current = usePathname();
  const header = useRef<HTMLElement>(null);
  const sports = uniforms;

  // Native disclosures keep all destinations available before hydration.
  useEffect(() => {
    const openMenu = header.current?.querySelector<HTMLDetailsElement>("details[open]");
    if (openMenu) openMenu.open = false;
    const closeOutside = (event: Event) => {
      const menu = header.current?.querySelector<HTMLDetailsElement>("details[open]");
      const target = event.target;
      if (!menu || !(target instanceof Element)) return;
      if (!menu.contains(target) || (event.type === "click" && target.closest("a"))) {
        menu.open = false;
      }
    };
    document.addEventListener("click", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("click", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [current]);

  const support = (
    <div>
      <LinkGroup title="Help" links={help} />
      <a href="sms:+13524147270">Text (352) 414-7270</a>
      <a href="mailto:apparel@sluggerathletics.com">Email us</a>
    </div>
  );

  return (
    <header className={styles.header} ref={header} onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      const menu = event.currentTarget.querySelector<HTMLDetailsElement>("details[open]");
      if (menu) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
    }}>
      <nav aria-label="Main navigation" className={styles.bar}>
        <Link className={styles.brand} href="/" aria-label="Slugger Athletics home">
          <Image src="/slugger-logo.png" alt="Slugger Athletics" width={1000} height={623} sizes="76px" loading="eager" />
        </Link>
        <div className={styles.desktop}>
          <Link className={styles.home} href="/" aria-current={current === "/" ? "page" : undefined}>Home</Link>
          {["Sports", "Gear"].map((title) => (
            <details key={title} name="slugger-home-nav">
              <summary>{title}</summary>
              <div className={styles.panel}>
                <div className={styles.columns}>
                  <LinkGroup title={title} links={title === "Sports" ? sports : gear} wide />
                  <LinkGroup title="Team tools" links={team} />
                  {support}
                </div>
              </div>
            </details>
          ))}
          {main.map(({ href, label }) => <Link key={href} href={href} aria-current={current === href ? "page" : undefined}>{label}</Link>)}
          <Link className={styles.builder} href="/custom-jersey-maker" aria-current={current === "/custom-jersey-maker" ? "page" : undefined}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
              <path d="m10 4 2.5 6.5L19 13l-6.5 2.5L10 22l-2.5-6.5L1 13l6.5-2.5L10 4ZM19 1v6m-3-3h6m-3 13v4m-2-2h4"/>
            </svg>
            Design with AI
          </Link>
        </div>
        <div className={styles.actions}>
          <Link className={styles.price} aria-current={current === "/pricing" ? "page" : undefined} href="/pricing">Pricing</Link>
          <Link className={styles.order} aria-current={current === "/portal" ? "page" : undefined} href="/portal">
            <svg width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m3 6 9-4 9 4v12l-9 4-9-4zM3 6l9 4 9-4M12 10v12m-5-18 9 4" />
            </svg>
            My order
          </Link>
          <Link href="/team-order" aria-current={current === "/team-order" ? "page" : undefined} className={styles.roster}>Build roster</Link>
          <CartButton />
          <details className={styles.mobile} name="slugger-home-nav">
            <summary aria-label="Menu">
              <svg width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" viewBox="0 0 24 24" aria-hidden="true">
                <path className={styles.bars} d="M3 5h18M3 12h18M3 19h18" />
                <path className={styles.close} d="M5 5l14 14M5 19 19 5" />
              </svg>
            </summary>
            <div className={styles.panel}>
              <div className={styles.columns}>
                <LinkGroup title="Team tools" links={team} />
                <LinkGroup title="Quick links" links={[...main, ...help]} />
                <LinkGroup title="Sports" links={sports} />
                <LinkGroup title="Gear" links={gear} />
                <div className={styles.links}>
                  <a href="sms:+13524147270">Text (352) 414-7270</a>
                  <a href="mailto:apparel@sluggerathletics.com">Email us</a>
                </div>
              </div>
            </div>
          </details>
        </div>
      </nav>
    </header>
  );
}
