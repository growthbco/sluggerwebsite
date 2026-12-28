import Link from "next/link";
import { HomePhotos } from "@/components/home-photos";
import { TeamShop } from "@/components/team-shop";
import { HomeSections } from "@/components/home-sections";
import { SPORT_PAGES } from "@/lib/sport-pages";
import { jerseyPriceCents } from "@/lib/team-order-pricing";
import { minPiecesForItems } from "@/lib/order-items";
import styles from "@/components/team-home.module.css";

export const metadata = {
  description:
    "Custom team uniforms and jerseys for every sport - baseball, softball, flag football, football, basketball and more - plus embroidered hats, made in Ocala FL. Design any uniform with a free AI mockup in minutes. Three-week standard production, ships nationwide.",
  alternates: { canonical: "/" },
};

// ISR: the Recent Designs strip pulls approved mockups from the DB. Re-render
// at most every 10 min so newly approved designs surface without going fully
// dynamic on every request.
export const revalidate = 600;

// Reuse the same styles and rates shown to customers elsewhere on the site.
// Only send the fields needed for the estimator to the browser.
const classic = ["Crew neck", "V-neck", "Two-button", "Full-button", "Quarter-zip"].map(label => ({
  label, cents: jerseyPriceCents(label),
}));
const options = SPORT_PAGES.map(({ sport, slug, pricing = [] }) => {
  const prices = sport === "Baseball" || sport === "Softball" ? classic :
    pricing.filter(row => !/hats|bundle/i.test(row.label)).map(({label, cents}) => ({
      label: label.replace(" (shown)", "").replace(/ from$/i, ""), cents,
    }));
  return {
    sport, href: "/" + slug, prices,
    minimum: minPiecesForItems([sport === "Cheer" ? "cheer_uniform" : "jersey"]),
  };
}).filter(group => group.prices.length).sort((a,b) => a.sport.localeCompare(b.sport));

export default function Home() {
  return (
    <div className={styles.home}>
      <section className={styles.hero} aria-labelledby="home-title">
        <div className={styles.stage}>
          <HomePhotos />
          <div className={styles.inner}>
            <div className={styles.lead}>
              <h1 id="home-title" className={styles.eyebrow}>Custom Team Gear That Hits</h1>
              <p className={styles.slogan}><span>Your team.</span> <span>Your look.</span></p>
              <p className={styles.description}>Try your first custom uniform design free with AI, or let a Slugger designer create your mockup.</p>
              <div className={styles.actions}>
                <Link className={styles.gold} href="/custom-jersey-maker">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
                    <path d="m10 4 2.5 6.5L19 13l-6.5 2.5L10 22l-2.5-6.5L1 13l6.5-2.5L10 4ZM19 1v6m-3-3h6m-3 13v4m-2-2h4"/>
                  </svg>
                  Design with AI
                </Link>
                <Link className={styles.outline} href="/design">Get a free mockup</Link>
              </div>
              <p className={styles.ready}>Already approved your design? <Link href="/team-order">Build your roster</Link></p>
            </div>
          </div>
        </div>
      </section>
      <TeamShop catalog={options} />
      <HomeSections />
    </div>
  );
}
