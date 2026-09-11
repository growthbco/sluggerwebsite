import { CLAIM_REPORT_WINDOW_DAYS } from "@/lib/customer-policy";

/** Snapshot this version and the acknowledgments with each submitted report. */
export const ISSUE_POLICY_VERSION = "2026-09-08-short-v2";
export const LEGACY_ISSUE_POLICY_VERSION = "2026-09-08";

export const ISSUE_CATEGORIES = [
  { value: "manufacturing", label: "Damage, stitching, or printing defect" },
  { value: "proof_mismatch", label: "Does not match what we approved or agreed" },
  { value: "color", label: "Colors do not match" },
  { value: "sizing", label: "Wrong size or a sizing concern" },
  { value: "missing", label: "Wrong or missing pieces" },
  { value: "shipping", label: "Shipping damage or a missing package" },
  { value: "other", label: "Something else / I am not sure" },
] as const;

export type IssueCategory = (typeof ISSUE_CATEGORIES)[number]["value"];

export const ISSUE_ACKNOWLEDGMENTS = {
  accuracy: "I reviewed the details and photos and confirm this report is accurate to the best of my knowledge.",
  reviewProcess: "I understand that correctly made approved details are not production errors. Defects or differences from the approved design or a later agreed change can still be reviewed. Submitting does not automatically approve a refund or remake.",
} as const;

/** Keep the original copy for old open forms and historical case evidence. */
export const LEGACY_ISSUE_ACKNOWLEDGMENTS = {
  accuracy: "I reviewed this report, including the affected pieces, quantities, dates, and photos. It accurately describes what I ordered and what I received to the best of my knowledge.",
  proofPolicy: "I understand that customer-supplied or approved names, numbers, sizes, artwork, and colors are not production errors when made correctly. A manufacturing defect or substantial difference from the approved proof or final roster can still be reviewed.",
  reportingWindow: `I understand the policy asks me to report issues within ${CLAIM_REPORT_WINDOW_DAYS} calendar days of carrier-recorded final delivery or recorded local pickup. I have included any earlier report and relevant context so Slugger can review the timing.`,
  reviewProcess: "I understand this is a request for review, not an automatic approval of a refund or replacement. I will keep the affected items and packaging and wait for instructions before returning anything.",
} as const;

export type IssueAcknowledgment = keyof typeof ISSUE_ACKNOWLEDGMENTS;

export function getIssueAcknowledgments(version: string): Record<string, string> {
  if (version === LEGACY_ISSUE_POLICY_VERSION) return LEGACY_ISSUE_ACKNOWLEDGMENTS;
  if (version === ISSUE_POLICY_VERSION) return ISSUE_ACKNOWLEDGMENTS;
  throw new Error("Unsupported order issue form version.");
}

export type OrderIssueItem = {
  piece: string;
  playerName?: string;
  playerNumber?: string;
  size?: string;
  quantity: number;
  expected?: string;
  received?: string;
};

export type OrderIssueSubmission = {
  submissionId: string;
  contactName: string;
  email: string;
  phone?: string;
  orderReference: string;
  teamName?: string;
  /** Missing dates are allowed in the short form; staff checks recorded delivery. */
  deliveryNotReceived?: boolean;
  receivedDate?: string;
  firstReportedDate?: string;
  priorContactDetails?: string;
  /** Customer's account of a later agreed change; staff must verify the message. */
  acceptedChangeDetails?: string;
  category: IssueCategory;
  description: string;
  affectedItems: OrderIssueItem[];
  proofComparison: "matches" | "differs" | "not_sure" | "not_seen";
  condition?: "new" | "worn" | "washed" | "altered";
  photoUnavailableReason?: string;
  requestedResolution?: string;
  signature: string;
  acknowledgments: Record<IssueAcknowledgment, boolean> & {
    proofPolicy?: boolean;
    reportingWindow?: boolean;
  };
  policyVersion: string;
};

type IssueGuidance = { covered: string[]; notCovered: string[]; photos: string[] };

const GENERAL_GUIDANCE: IssueGuidance = {
  covered: [
    "Manufacturing defects and Slugger production mistakes may be covered after review.",
    "Missing or incorrect details, wrong pieces, or substantial differences from the approved proof, final roster, or a later agreed change can be reviewed.",
  ],
  notCovered: [
    "A change of mind is not a production error when the item matches the approved details, including any later change Slugger agreed to make.",
    "Normal production variation, normal wear, or damage caused by misuse, alteration, or improper care is not a manufacturing defect.",
  ],
  photos: [
    "One photo of the full affected piece, with its name or number visible when possible.",
    "A clear close-up of the issue. Add a comparison piece or approved proof when helpful.",
  ],
};

const CATEGORY_GUIDANCE: Partial<Record<IssueCategory, Partial<IssueGuidance>>> = {
  manufacturing: {
    covered: ["Holes, broken seams, stains, major print failure, or other defects present when the item arrived may be covered."],
    photos: ["Photograph the full item and a close-up of the defect in good light.", "Include the care/size label and explain whether the issue was visible before wearing or washing."],
  },
  proof_mismatch: {
    covered: ["Incorrect names, numbers, placement, or other differences from the approved proof, final roster, or a later agreed change may be covered."],
    notCovered: ["A correctly made approved detail is not a production error just because you now want it changed. We will also check any later change Slugger agreed to make."],
    photos: ["Show the full item and a close-up. For sleeve placement, show the full front with both sleeves visible and specify the wearer's left or right—not the side of the photo.", "Include the approved proof or a message confirming a later change if available. Crop out other people's contact information."],
  },
  color: {
    covered: ["A clearly wrong color family or major inconsistency within the same production batch can be reviewed."],
    notCovered: ["Slight shade changes across screens, materials, and production runs are normal. An on-screen proof does not guarantee an exact shade match unless a physical sample or specific color standard was approved in writing."],
    photos: ["Photograph the full pieces side by side in the same neutral daylight, without filters.", "Add a close-up of the difference. Tell us whether the comparison pieces came from the same order or a later reorder."],
  },
  sizing: {
    covered: ["A wrong size being produced, a mislabeled garment, or a material manufacturing difference from the ordered size can be reviewed."],
    notCovered: ["Fit preference, growth, or a size selected by the customer and produced correctly does not qualify for a custom-item exchange."],
    photos: ["Photograph the full item laid flat and its size label.", "Photograph a measuring tape across the relevant width or length using the applicable size guide's measuring method."],
  },
  missing: {
    covered: ["Pieces missing from the confirmed order, the wrong piece being supplied, or an incorrect produced quantity can be reviewed."],
    notCovered: ["An item or quantity omitted from the submitted or approved order is not a production error."],
    photos: ["Show all pieces received and the packing slip, if available.", "For a wrong piece, add a full-item photo and its name, number, or size label. If the missing item cannot be photographed, explain below."],
  },
  shipping: {
    covered: ["We review transit damage and assist with tracking or carrier claims when appropriate. Any package-protection coverage depends on its terms."],
    notCovered: ["A carrier delay alone is not a product defect. An incorrect address supplied by the customer may lead to additional shipping or replacement costs."],
    photos: ["Photograph the outside of the carton, shipping label, packing materials, and damaged contents.", "Keep the carton and all contents. If the package is missing, explain what tracking shows and where you have checked."],
  },
};

/** Explanations help customers submit useful evidence; they do not decide a claim. */
export function getIssueGuidance(category: IssueCategory): IssueGuidance {
  const specific = CATEGORY_GUIDANCE[category];
  return {
    covered: specific?.covered ?? GENERAL_GUIDANCE.covered,
    notCovered: specific?.notCovered ?? GENERAL_GUIDANCE.notCovered,
    photos: specific?.photos ?? GENERAL_GUIDANCE.photos,
  };
}
