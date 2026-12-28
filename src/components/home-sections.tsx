import Image from "next/image";
import Link from "next/link";
import { categories } from "@/lib/sample-data";
import { SystemSection, Reviews, AboutBand, FaqTeaser } from "@/components/home-extras";
import { LeadPageLinks } from "@/components/lead-page-parts";
import { RecentDesigns } from "@/components/recent-designs";
import styles from "./home-sections.module.css";

const teamPhotos: Record<string, string> = {
  "/team-uniforms": "/sports/teams/soccer-rangers.webp",
  "/custom-sublimated-jerseys": "/sports/teams/baseball-gu-all-stars.webp",
};

export function HomeSections() {
  return (
    <div className={styles.sections}>
      <section aria-labelledby="shop-products" className={styles.shop}>
        <h2 id="shop-products">What we make</h2>
        <div className={styles.categories}>
          {categories.map(({ href, image, label }) => (
            <Link key={href} href={href}>
              <Image src={teamPhotos[href] ?? image} alt="" width={96} height={96} sizes="96px" />
              <span>{label}</span>
            </Link>
          ))}
        </div>
        <nav aria-label="Seasonal team jerseys" className={styles.seasonal}>
          <span>Tournament gear</span>
          <Link href="/halloween-jerseys">Halloween jerseys</Link>
          <Link href="/christmas-jerseys">Christmas jerseys</Link>
        </nav>
      </section>
      <RecentDesigns />
      <SystemSection />
      <LeadPageLinks className={styles.leads} />
      <Reviews />
      <AboutBand />
      <FaqTeaser />
    </div>
  );
}
