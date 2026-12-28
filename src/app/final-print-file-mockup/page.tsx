import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ShopIntro } from "@/components/shop-intro";

const path = "/final-print-file-mockup";
const site = "https://sluggerathletics.com";
const title = "Final Print File Mockup — Review & Approval";
const description = "Compare a jersey mockup with the flat print panels. Check names, numbers, colors and logos, then send any corrections before approving your team’s proof.";
const example = "/final-print-file-mockup-example.png";
const alt = "Blue and black Tigers jersey number 23 beside the flat front, back, sleeves and collar, with a close-up of the logo and color samples";

export const metadata: Metadata = {
  title, description, alternates: { canonical: path },
  openGraph: { type: "website", siteName: "Slugger Athletics", title, description, url: path, images: [{ url: example, alt }] },
  twitter: { card: "summary_large_image", title, description, images: [example] },
};

const checks = [
  ["Names and numbers", "Read each name and number against the final roster. Look closely at spelling, punctuation and leading zeros. Check the front and back for every player."],
  ["Logos and placement", "Check each sponsor, the team crest and the sleeve artwork. Confirm left and right from the player’s point of view. Look at every colorway and every page."],
  ["Colors and trim", "Compare the collar, sleeve edges, outlines and background with your design. Screens and fabric can show colors differently. Ask about any color you’re unsure of before approval."],
];

export default function PrintProofGuide() {
  const breadcrumbs = {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: [["Home", "/"], ["FAQ", "/faq"], ["Final Print File Mockup", path]].map(([name, href], i) => ({
      "@type": "ListItem", position: i + 1, name, item: site + href,
    })),
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbs) }} />
      <ShopIntro art={
        <figure>
          <a href={example} aria-label="Open the full-size example of a final print file mockup">
            <Image src={example} alt={alt} width={1312} height={1199} sizes="(max-width:760px) 92vw, (max-width:1400px) 42vw, 570px" preload className="h-auto w-full rounded-md" />
          </a>
          <figcaption className="mt-2 text-sm text-muted">Example only. Select the image to enlarge the panels.</figcaption>
        </figure>
      }>
        <nav aria-label="Breadcrumb" className="shop-label">
          <Link href="/" className="hover:underline">Home</Link> / <Link href="/faq" className="hover:underline">FAQ</Link> / Proof review
        </nav>
        <h1>Final Print File <em>Mockup</em></h1>
        <p className="mt-5 text-muted">The jersey view shows how your uniform will look together. The flat panels show where the artwork will print on each piece before sewing. Compare both views with your roster and the latest proof your designer sent.</p>
        <Link href="/portal" className="mt-6 inline-block clip-slant bg-brand px-7 py-4 text-lg text-on-brand display hover:bg-brand-dark">Open your order portal</Link>
      </ShopIntro>
      <section className="shop-paper border-y border-line">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
          <h2 className="display text-3xl text-foreground sm:text-4xl">What to check before approval</h2>
          <div className="mt-6 grid gap-6 md:grid-cols-3">
            {checks.map(([heading, body]) => (
              <div key={heading}>
                <h3 className="display text-xl text-foreground">{heading}</h3>
                <p className="mt-2 text-muted">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <h2 className="display text-3xl text-foreground">Approving or requesting corrections</h2>
        <p className="mt-4 text-muted">Use the review link in your latest message from Slugger. If something needs fixing, tell your designer the player, panel and exact change. For example, “On the back of number 23, change WILSON to WILLIAMS.” Check the revised proof before you approve it.</p>
        <p className="mt-4 text-muted">Production also requires your final roster and payment. Standard team orders can start with a 50% deposit. Confirmed rush orders require full payment. Allow additional time for shipping.</p>
        <div className="mt-5 flex flex-wrap gap-x-6 text-brand underline underline-offset-4">
          <Link href="/shipping" className="inline-flex min-h-11 items-center">Production and delivery timing</Link>
          <Link href="/contact" className="inline-flex min-h-11 items-center">Get help with your proof</Link>
        </div>
      </section>
    </>
  );
}
