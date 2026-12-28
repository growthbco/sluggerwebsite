import type { Metadata } from "next";
import { FaqSearch } from "@/components/faq-search";
import { FAQS } from "@/lib/faqs";

export const metadata: Metadata = {
  openGraph: { type: "website", siteName: "Slugger Athletics", url: "/faq", title: "Team Ordering FAQ | Slugger Athletics", description: "Get help with design proofs, sizes, payments, production and tracking.", images: ["/sports/generated/baseball-sa-catalog.png"] },
  twitter: { card: "summary_large_image", title: "Team Ordering FAQ | Slugger Athletics", description: "Get help with design proofs, sizes, payments, production and tracking.", images: ["/sports/generated/baseball-sa-catalog.png"] },
  alternates: { canonical: "/faq" },
  title: "FAQ - Ordering, Sizing, Turnaround",
  description:
    "Answers about custom team orders, sizing, turnaround time, minimums, and free design mockups at Slugger Athletics.",
};


export default function FaqPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <FaqSearch items={FAQS} />
    </>
  );
}
