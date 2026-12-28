import { BRANDING_CONSENT_VERSION, brandingConsent } from "@/lib/branding-choice";

export const AI_CONCEPT_CONSENT_VERSION = "ai-look-v1";
export const AI_CONCEPT_CONSENT = "I approve this design's appearance. Slugger will apply the official SA logo and jock-tag artwork where applicable and prepare the print files. Material changes to the design require my approval. Printing still requires final sizes/order details, payment, and print-file checks.";
export const AI_CONCEPT_PREP = "Design selected — apply official branding and prepare print files. Preserve the customer's approved appearance; replace AI-rendered SA logos and jock tags with official artwork where applicable, and use the real supplied team logo. No duplicate mockup is needed unless the customer requests changes or production requires a material visual change. Approval of appearance is NOT authorization to print: final sizes/order details, required payment, and print-file QA remain required.";

// Undefined means a legacy or non-jersey approval. Preserve the exact text
// that customer saw, without attributing a new pricing choice to them.
export function conceptConsent(whiteLabel?: boolean): string {
  if (whiteLabel === undefined) return AI_CONCEPT_CONSENT;
  return "I approve this design’s appearance. " + brandingConsent(whiteLabel)
    + " Material changes require my approval. Printing requires final sizes, payment and print-file checks.";
}

export const AI_UNBRANDED_PREP = "Branding removal selected. Omit the SA logo, Slugger neck label and front size tag from every piece, including marks visible on the proof. Preserve the approved team artwork and use the supplied team logo. Prepare print files only. Printing requires final order details, payment and print-file checks.";

export type ConceptApproval = {
  decision?: string;
  consentVersion?: string;
  changeNotes?: string;
  whiteLabel?: boolean;
  brandingConsentVersion?: string;
};

export function conceptDecision(input: ConceptApproval, eligible = false) {
  const hasBrandingChoice = input.whiteLabel !== undefined || input.brandingConsentVersion !== undefined;
  if (hasBrandingChoice && (!eligible || input.decision !== "approve" ||
      typeof input.whiteLabel !== "boolean" || input.brandingConsentVersion !== BRANDING_CONSENT_VERSION)) {
    throw new Error("Please review your branding choice and confirm it with your design.");
  }
  if (input.decision === "approve") {
    if (input.consentVersion !== AI_CONCEPT_CONSENT_VERSION) throw new Error("Please confirm approval of this design before continuing.");
    if (typeof input.changeNotes === "string" && input.changeNotes.trim()) throw new Error("Submit requested changes for review instead of approving the design.");
    return { approved: true, changes: "", whiteLabel: input.whiteLabel };
  }
  if (input.decision === "changes") {
    const changes = typeof input.changeNotes === "string" ? input.changeNotes.trim().slice(0, 1000) : "";
    if (!changes) throw new Error("Tell us what you would like changed.");
    return { approved: false, changes };
  }
  // Old tabs retain the former request-a-proof behavior; never infer consent.
  if (input.decision == null) return { approved: false, changes: "" };
  throw new Error("Choose approval or request changes.");
}
