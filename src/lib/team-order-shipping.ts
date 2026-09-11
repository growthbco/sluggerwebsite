export type TeamOrderShippingChoice = "auto" | "pickup";

/** Only the final-invoice modal contains an actual delivery selection. The
 * deposit button sends a placeholder "pickup" value; it must not change the
 * customer's saved delivery method. Rush changes price, not this choice. */
export function resolveTeamOrderInvoicePickup(input: {
  stage: "deposit" | "balance";
  localPickup?: boolean | null;
  ship?: TeamOrderShippingChoice;
}): boolean {
  if (input.stage === "balance" && (input.ship === "auto" || input.ship === "pickup")) return input.ship === "pickup";
  return Boolean(input.localPickup);
}

/** Whether a team-order invoice should add a customer-paid shipping charge.
 * Rush orders ship directly from production, and that shipping is included in
 * the flat Rush fee. An explicit staff shipping choice still controls standard
 * orders, including overriding an order that was previously marked pickup. */
export function shouldChargeAdditionalTeamOrderShipping(input: {
  rushShipping?: boolean | null;
  localPickup?: boolean | null;
  ship?: TeamOrderShippingChoice;
}): boolean {
  if (input.rushShipping) return false;
  return input.ship ? input.ship !== "pickup" : !input.localPickup;
}
