import Link from "next/link";
import { recentApprovedDesigns } from "@/lib/recent-designs";
import { RecentDesignsGrid } from "@/components/recent-designs-grid";
import styles from "./home-sections.module.css";

// Auto-updating showcase of the latest approved mockups. Renders nothing until
// there are designs to show, so it never leaves an empty section on the page.
export async function RecentDesigns() {
  const designs = await recentApprovedDesigns(12);
  if (designs.length < 4) return null; // wait until there's a full-looking row

  return (
    <section className={styles.designs} aria-labelledby="recent-designs">
      <div className={styles.heading}>
        <h2 id="recent-designs">Recent designs</h2>
        <Link href="/gallery" className={styles.textLink}>View gallery</Link>
      </div>
      <p>Explore mockups by our in-house designers. <Link className={styles.textLink} href="/design">Get a free design</Link></p>
      <RecentDesignsGrid
        designs={designs.map((d) => ({ reference: d.reference, teamName: d.teamName, image: d.image }))}
      />
    </section>
  );
}
