/** Read-only validation. Never infer a billable cut from artwork or sport. */
export function garmentPriceIssue(order: {
  items?: string[] | null;
  jerseyStyle?: string | null;
  jerseyMaterial?: string | null;
}, requireMaterial = true): string | null {
  if (order.items?.length && !order.items.some((item) => /^jersey(?:\s*\/\s*shirt)?$/i.test(item.trim()))) return null;
  const style = (order.jerseyStyle ?? "").trim().toLowerCase().replace(/[-_]/g, " ").replace(/\s+/g, " ");
  const crew = ["crew", "crew neck", "crewneck", "standard crew neck"].includes(style);
  const vneck = ["v neck", "vneck"].includes(style);
  const full = ["full button", "full button jersey"].includes(style);
  const two = ["two button", "two button jersey"].includes(style);
  const zip = ["quarter zip", "quarter zip jersey"].includes(style);
  const bowling = ["bowling", "bowling shirt", "bowling shirt (camp collar)", "camp collar"].includes(style);
  if (!style) return "Garment review required: confirm the jersey style before approval or invoicing. A missing style cannot default to a $28 crew neck.";
  if (!(crew || vneck || full || two || zip || bowling)) return "Garment review required: choose a recognized jersey style before approval or invoicing.";
  if (!requireMaterial) return null;
  const material = (order.jerseyMaterial ?? "").trim().toLowerCase();
  const allowed = bowling ? ["microfiber"] : full ? ["polyester", "microfiber"] : two || zip ? ["polyester"] : ["mesh", "dry-fit"];
  if (!allowed.includes(material)) return "Garment review required: the selected style and fabric do not match. Confirm both before invoicing; existing payments and prices have not been changed.";
  return null;
}
