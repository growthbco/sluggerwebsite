export type InquiryKind = "league" | "sample";
type Field = { name: string; label: string; type?: "number" | "date"; required?: boolean; options?: string[]; hint?: string };
export const LEAD_INQUIRIES: Record<InquiryKind, { source: string; subject: string; button: string; fields: Field[] }> = {
  league: {
    source: "/league-uniform-packages", subject: "League uniform quote", button: "Request My League Quote",
    fields: [
      { name: "organization", label: "League / organization", required: true },
      { name: "sport", label: "Sport", required: true },
      { name: "teams", label: "Number of teams", type: "number", required: true },
      { name: "jerseys", label: "Estimated jerseys", type: "number", required: true },
      { name: "polos", label: "Estimated polos", type: "number" },
      { name: "hats", label: "Estimated hats", type: "number" },
      { name: "neededBy", label: "Requested in-hand date", type: "date" },
      { name: "destination", label: "Delivery city / ZIP or Ocala pickup", required: true },
    ],
  },
  sample: {
    source: "/jersey-samples", subject: "Jersey sample request", button: "Request Sample Availability & Pricing",
    fields: [
      { name: "organization", label: "Team / organization", required: true },
      { name: "sampleType", label: "Sample preference", required: true, options: ["In-stock sample", "Custom-color sample", "Help me choose"] },
      { name: "style", label: "Jersey style / fabric to evaluate", required: true, hint: "Crewneck, V-neck, bowling shirt, or tell us what you need." },
      { name: "size", label: "Preferred sample size", required: true },
      { name: "destination", label: "Delivery city / ZIP or Ocala pickup", required: true },
      { name: "neededBy", label: "When would you like to review it?", type: "date" },
    ],
  },
};

export function inquiryMessage(kind: InquiryKind, values: Record<string, string>, notes: string) {
  const config = LEAD_INQUIRIES[kind];
  return [`Source: ${config.source}`, config.subject, ...config.fields.map(field => `${field.label}: ${values[field.name]?.trim() || "Not specified"}`), `Additional details: ${notes.trim() || "None"}`, "Inquiry only — availability, pricing, and dates require confirmation."].join("\n\n");
}

export const KICKBALL_BRIEF = "Create custom jerseys for our kickball team. We will provide our team name, colors, logos, player details, and event date.";
export const KICKBALL_DESIGN_URL = "/design?campaign=kickball&sport=Kickball";
export function isKickballCampaign(value: unknown) { return value === "kickball"; }
export function withKickballContext(kickball: boolean, vision: string) {
  return kickball ? `Source: /custom-kickball-jerseys\n\nKickball team design request\n\n${vision}` : vision;
}
