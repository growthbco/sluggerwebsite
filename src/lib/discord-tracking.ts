import type { InboundCarrier } from "./tracking";

// Suggestions in a staff conversation only. Never save an unverified shipment.
// Require a matching carrier and number format for purely numeric references.
export function discordTracking(text: string) {
  const detected = new Map<string, InboundCarrier>();
  for (const match of text.matchAll(/\b1Z[A-Z\d]{16}\b|\b(FedEx|DHL|USPS)\b[ \t]*(?:(?:express|ground|tracking|track|number|no\.?|awb|id)\b[ \t.:#-]*)*[:#-]?[ \t]*(\d{10,22})\b/gi)) {
    if (!match[1]) detected.set(match[0].toUpperCase(), "UPS");
    else {
      const digits = match[2];
      const carrier = match[1].toLowerCase();
      if (carrier === "fedex" && [12, 15].includes(digits.length)) detected.set(digits, "FedEx");
      if (carrier === "usps" && [20, 22].includes(digits.length)) detected.set(digits, "USPS");
      if (carrier === "dhl" && digits.length === 10) detected.set(digits, "DHL");
    }
  }
  return [...detected].map(([number, carrier]) => ({ number, carrier }));
}
