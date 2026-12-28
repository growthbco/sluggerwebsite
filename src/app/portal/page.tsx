import css from "@/components/shop-help.module.css";
import type { Metadata } from "next";
import { PortalRequestForm } from "@/components/portal-request-form";

export const metadata: Metadata = {
  title: "My Orders - Slugger Athletics",
  description: "View your Slugger Athletics orders, designs, and invoices.",
  robots: { index: false },
};

export default function PortalPage() {
  return (
    <section className={css.account}>
      <div>
        <span className="shop-label">Order portal</span>
        <h1 className="display">Your <span>Orders</span></h1>
        <p>Request a secure email link or sign in with your password to see your team orders, store purchases, design requests and invoices.</p>
        <p><a className="text-brand underline underline-offset-4" href="/contact">Need help finding an order?</a></p>
      </div>
      <PortalRequestForm />
    </section>
  );
}
