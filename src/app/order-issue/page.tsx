import type { Metadata } from "next";
import { OrderIssueForm } from "@/components/order-issue-form";

export const metadata: Metadata = {
  title: "Order Issue Review - Slugger Athletics",
  description: "Tell us what is not right with your order, review our coverage policy, and send photos for the Slugger Athletics team to review.",
  alternates: { canonical: "/order-issue" },
};

export default async function OrderIssuePage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string | string[] }>;
}) {
  const { order } = await searchParams;
  const reference = (typeof order === "string" ? order : "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
      <header className="max-w-2xl">
        <p className="display text-sm text-brand">Let&apos;s take a look</p>
        <h1 className="display mt-2 text-4xl text-foreground sm:text-5xl">Order Issue Review</h1>
        <p className="mt-4 text-muted">
          Tell us what&apos;s different, add photos, and we&apos;ll review it against your approved
          design and any later changes we agreed to.
        </p>
      </header>
      <div className="mt-8 sm:mt-10">
        <OrderIssueForm initialReference={reference} />
      </div>
    </div>
  );
}
