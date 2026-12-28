export const priorityLabels = {
  standard: "Standard", pending: "Pending review", rush: "Rush", priority: "Priority",
} as const;
export type DesignerPriority = keyof typeof priorityLabels;
export const SERVICE_PREFIXES = {
  standard: "🟢 STANDARD", pending: "🟡 PENDING REVIEW", rush: "🟠 RUSH", priority: "🔴 PRIORITY",
} as const;
export const designerInstructions: Record<DesignerPriority, string> = {
  standard: "Work in normal queue order.",
  pending: "Continue artwork in the normal queue while staff review timing. Do not promise a date.",
  rush: "Move ahead of standard work, after Priority.",
  priority: "Work first, ahead of Rush and Standard.",
};

export type DesignerSchedule = {
  priority: DesignerPriority;
  automatic: DesignerPriority;
  override: DesignerPriority | null;
  mockupDue: string | null;
  printFilesDue: string | null;
  version: string;
  linked: boolean;
  linkedReference?: string;
  discordLinked: boolean;
};
export type DesignerBrief = Pick<DesignerSchedule, "priority" | "mockupDue" | "printFilesDue">;

type Stamp = Date | string | null;
type OrderTiming = {
  turnaroundTier?: string | null; rushShipping?: boolean | null; priorityFeeCents?: number | null;
  manualEntryAt?: Stamp; timelineStartAt?: Stamp; invoicePaidAt?: Stamp; depositPaidAt?: Stamp;
  specSnapshot?: { serviceLevel?: string | null } | null;
};
type DesignTiming = { rush?: boolean | null; rushApprovedAt?: Stamp };

/** The commercial tier is independent of the designer's internal queue. */
export function orderServiceTier(order: OrderTiming): Exclude<DesignerPriority, "pending"> {
  if (order.turnaroundTier === "priority") return "priority";
  if (order.turnaroundTier === "rush" || order.rushShipping) return "rush";
  if (order.turnaroundTier === "standard") return "standard";
  const saved = order.specSnapshot?.serviceLevel;
  return saved === "Priority" ? "priority" : saved === "Rush" ? "rush" : "standard";
}

export function automaticPriority({ order, design }: { order?: OrderTiming | null; design?: DesignTiming | null }): DesignerPriority {
  const tier = order && orderServiceTier(order);
  // A customer can choose Rush on an unpaid draft. A request or a short
  // requested date alone must never promote a job into the expedited queue.
  const confirmedOrder = order?.timelineStartAt || order?.invoicePaidAt;
  if (tier === "priority") return (order?.priorityFeeCents ?? 0) > 0 ? "priority" : "pending";
  if (tier === "rush") return confirmedOrder || design?.rushApprovedAt ? "rush" : "pending";
  if (tier === "standard" && (confirmedOrder || order?.depositPaidAt || order?.manualEntryAt)) return "standard";
  if (design?.rushApprovedAt) return "rush";
  return design?.rush ? "pending" : "standard";
}

/** Calendar dates, not instants. Keep the same day in every designer timezone. */
export function formatDesignerDeadlines(dates: Partial<Pick<DesignerBrief, "mockupDue" | "printFilesDue">>): string {
  const display = (day?: string | null) => day
    ? new Date(day + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    : "Unassigned";
  return `Mockup due: ${display(dates.mockupDue)}\nPrint files due: ${display(dates.printFilesDue)}`;
}

export function designerBriefText(brief: DesignerBrief): string {
  return `**${SERVICE_PREFIXES[brief.priority]} · DESIGNER QUEUE**\n${formatDesignerDeadlines(brief)}\n${designerInstructions[brief.priority]}\nInternal schedule only. Separate approval is required to print.`;
}
