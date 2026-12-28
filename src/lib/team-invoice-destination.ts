import type { TeamOrderShippingAddress } from "./team-order-discord-shipping";

const states = new Set(("AL AK AZ AR CA CO CT DE DC GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR GU AS MP VI AA AE AP").split(" "));
const names = new Set(("Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|District of Columbia|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|Puerto Rico").toUpperCase().split("|"));

export function teamInvoiceDestination(order: {
  shippingAddress?: TeamOrderShippingAddress | null;
  localPickup: boolean;
  contactName: string;
}) {
  if (order.localPickup) return { location: "florida", address: "Local pickup in Ocala, FL" } as const;
  const a = order.shippingAddress;
  const state = a?.state?.trim().toUpperCase() ?? "";
  const location = state === "FL" || state === "FLORIDA" ? "florida"
    : states.has(state) || names.has(state) ? "outside" : "unknown";
  const address = [order.contactName, a?.line1, a?.line2,
    [a?.city, [state, a?.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", "),
  ].filter(Boolean).join("\n");
  return { location, address, complete: !!(a?.line1?.trim() && a.city?.trim() && a.postalCode?.trim() && location !== "unknown") } as const;
}
