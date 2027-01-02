import { isReversibleBasketball } from "./design-jersey";

/** Read-only validation. Never infer a billable cut from artwork or sport. */
export function garmentPriceIssue(order: {
  items?: string[] | null;
  sport?: string | null;
  jerseyStyle?: string | null;
  jerseyMaterial?: string | null;
}, requireMaterial = true): string | null {
  const style = (order.jerseyStyle ?? "").trim().toLowerCase().replace(/[-_]/g, " ").replace(/\s+/g, " ");
  const sport = order.sport?.trim() ?? "";
  const hockey = /\bhockey\b/i.test(sport);
  const flag = /\bflag[ _-]*football\b/i.test(sport);
  const genericJersey = order.items?.some((item) => /^jersey(?:\s*\/\s*shirt)?$/i.test(item.trim()));
  if (isReversibleBasketball(order.jerseyStyle)) {
    const shorts = order.items?.some(item => item.trim().toLowerCase() === "shorts");
    if (!/^basketball$/i.test(sport) || !genericJersey || !shorts ||
        (requireMaterial && (!order.items?.includes("jersey") || !order.items.includes("shorts") ||
          order.jerseyMaterial !== "reversible"))) {
      return "Garment review required: confirm the reversible basketball jersey and matching shorts.";
    }
    return null;
  }
  // Designs use a readable cut name. Orders must use the dedicated item so
  // that a specialty jersey cannot be billed as the base crew neck.
  if (style === "hockey jersey" || style === "flag football jersey") {
    const isHockey = style === "hockey jersey";
    const key = isHockey ? "hockey_jersey" : "flag_football_jersey";
    if ((isHockey ? !hockey || flag : !flag || hockey) ||
        (requireMaterial && (genericJersey || !order.items?.includes(key)))) {
      return "Garment review required: match the jersey to its sport and specialty uniform.";
    }
    return null;
  }
  const tackle = style === "football (regular fit)" || style === "football (over pads)";
  if (tackle && (hockey || flag || (sport && !/\b(?:football|7v7)\b/i.test(sport)) ||
      (requireMaterial && order.items?.length && !genericJersey))) {
    return "Garment review required: confirm the football jersey fit and sport.";
  }
  if (order.items?.length && !genericJersey) return null;
  const crew = ["crew", "crew neck", "crewneck", "standard crew neck"].includes(style);
  const vneck = ["v neck", "vneck"].includes(style);
  const full = ["full button", "full button jersey"].includes(style);
  const two = ["two button", "two button jersey"].includes(style);
  const zip = ["quarter zip", "quarter zip jersey"].includes(style);
  const bowling = ["bowling", "bowling shirt", "bowling shirt (camp collar)", "camp collar"].includes(style);
  if (!style) return "Garment review required: confirm the jersey style before approval or invoicing. A missing style cannot default to a $28 crew neck.";
  if (!(crew || vneck || full || two || zip || bowling || tackle)) return "Garment review required: choose a recognized jersey style before approval or invoicing.";
  if (!requireMaterial) return null;
  const material = (order.jerseyMaterial ?? "").trim().toLowerCase();
  const allowed = bowling ? ["microfiber"] : full ? ["polyester", "microfiber"] : two || zip ? ["polyester"] : ["mesh", "dry-fit"];
  if (!allowed.includes(material)) return "Garment review required: the selected style and fabric do not match. Confirm both before invoicing; existing payments and prices have not been changed.";
  return null;
}
