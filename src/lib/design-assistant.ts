// AI for the design-request message thread, two modes sharing one grounding:
//
// 1. assistDesignThread - auto-replies to CLIENT messages (answer routine
//    questions, escalate sensitive ones, stay silent otherwise).
// 2. suggestStaffReply - drafts a reply for a STAFF member to edit and send
//    from /design/manage. Drafts may touch any topic (a human reviews), but
//    never invent discounts, prices, or promises not in the facts.
//
// Text generation runs on Claude (the owner prefers its wording).

import Anthropic from "@anthropic-ai/sdk";
import { PRACTICE_JERSEY_PRICE, PRICE_LIST, BUNDLES, BUNDLE_UPGRADE_NOTE } from "@/lib/pricing";
import { FAQS } from "@/lib/faqs";
import { type DesignMessage } from "@/lib/design-requests";
import { getDesignRevisionLimit } from "@/lib/design-revision-limits";
import { itemLabel } from "@/lib/order-items";
import { recordAiUsage } from "@/lib/ai-usage";

const CLAUDE_MODEL = "claude-opus-4-8";

export type AssistantResult = {
  action: "answer" | "escalate" | "none";
  reply?: string;
  reason?: string;
  /** Answer was sent but staff should personally follow up (discount asks). */
  flagStaff?: boolean;
};

export type DesignContext = {
  reference: string;
  teamName: string;
  /** The order's sport (baseball, flag football, etc.) - drives sport-specific
   *  pricing so each team sees the right product and price. */
  sport?: string | null;
  status: string;
  revisionsUsed: number | null;
  /** Staff-approved per-design cap; absent values use the standard allowance. */
  maxRevisions?: number | null;
  proofCount: number;
  rush: boolean | null;
  neededBy: Date | null;
};

export type OrderContext = {
  reference: string;
  status: string;
  items: string[];
  rosterCount: number;
  estimateCents: number | null;
  quotedTotalCents: number | null;
  depositPaidAt: Date | null;
  invoicePaidAt: Date | null;
  shippedAt: Date | null;
  rushShipping: boolean;
};

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

function statusMeaning(status: string): string {
  const map: Record<string, string> = {
    pending_payment: "the request hasn't been submitted yet",
    submitted: "the request is in and the designer will start soon",
    in_design: "the designer is working on the mockup now",
    proof_sent: "a proof has been sent and we're waiting on the client to approve it or request changes",
    changes_requested: "the client asked for changes and the designer is revising",
    approved: "the design is approved and the next step is the team order / roster",
    ordered: "a team order has been placed against this design",
    cancelled: "this request was cancelled",
  };
  return map[status] ?? status;
}

/** Facts staff have taught the assistant from the admin page. Fail-open:
 *  a DB hiccup means the bot just runs without the extra notes. */
async function loadTaughtFacts(): Promise<string[]> {
  try {
    const { dbEnabled, getDb } = await import("@/db");
    if (!dbEnabled()) return [];
    const { assistantFacts } = await import("@/db/schema");
    const rows = await getDb().select().from(assistantFacts).orderBy(assistantFacts.createdAt);
    return rows.map((r) => r.fact);
  } catch (e) {
    console.error("loadTaughtFacts failed:", e);
    return [];
  }
}

// Never include the softball rates in mixed or unidentified projects.
function softballOnly(sport?: string | null) {
  return /\bsoftball\b/i.test(sport ?? "") && !/\bbaseball\b/i.test(sport ?? "");
}

const baseballPricing = "Baseball jerseys, pants and hats are priced separately. Never suggest a baseball bundle or quote a package rate. Only if the customer explicitly asks for a baseball package, refer them to staff for a manual quote. This rule takes precedence over earlier price lists and taught notes. Respect existing staff quotes.";

function baseballPackageRequest(sport: string | null | undefined, text: string) {
  if (!/\bbaseball\b/i.test(sport ?? "") && !/\bbaseball\b/i.test(text)) return false;
  // A delivery question such as "Where is my package?" still goes to tracking.
  return /\b(?:bundles?|bundled pricing|package (?:deals?|pric(?:e|es|ing)|quotes?)|(?:baseball|uniform|team|jersey|game day|home[ -]?(?:and|&)[ -]?away|total) packages?|(?:offer|have|do|quote|get) (?:a |any )?packages?|(?:what|any) packages)\b/i.test(text);
}

/** The grounded knowledge both modes share: business facts, price list,
 *  FAQs, this project's live state, and the recent conversation. */
function buildGrounding(design: DesignContext, order: OrderContext | null, messages: DesignMessage[], taughtFacts: string[] = []): string {
  const maxRevisions = getDesignRevisionLimit(design.maxRevisions);
  const revisionsUsed = design.revisionsUsed ?? 0;
  const projectLines = [
    `Reference: ${design.reference}`,
    `Team: ${design.teamName}`,
    `Sport: ${design.sport?.trim() || "not specified - do NOT assume baseball/softball; if pricing depends on the sport and it is unclear, escalate or offer a call"}`,
    `Design status: ${design.status} (${statusMeaning(design.status)})`,
    `Revision rounds used: ${revisionsUsed} of ${maxRevisions} included`,
    revisionsUsed >= maxRevisions
      ? "Revision allowance exhausted: Request Changes is LOCKED. Staff must review any additional revisions; consolidated notes can still be sent in Messages."
      : `Revision allowance remaining before approval: ${maxRevisions - revisionsUsed}. Approval and payment locks still apply.`,
    `Proof images sent so far: ${design.proofCount}`,
    design.neededBy
      ? `Client needs it by: ${design.neededBy.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" })}${design.rush ? " (rush)" : ""}`
      : null,
  ].filter(Boolean) as string[];

  if (order) {
    projectLines.push(
      `Linked team order ${order.reference}: ${order.items.map(itemLabel).join(" + ") || "jersey"}, ${order.rosterCount} player${order.rosterCount === 1 ? "" : "s"} on the roster`,
      order.quotedTotalCents
        ? `Invoiced total: ${money(order.quotedTotalCents)} plus tax`
        : order.estimateCents
          ? `Estimated total: ${money(order.estimateCents)} plus tax (final invoice comes from Slugger)`
          : "No quote yet (roster not priced)",
      order.shippedAt
        ? "The order HAS SHIPPED - tracking was emailed to the contact on file"
        : order.invoicePaidAt
          ? "Paid in full - in production / preparing to ship"
          : order.depositPaidAt
            ? "50% deposit paid - production has started; the balance is due before shipping"
            : order.rushShipping
              ? "Not paid yet - Rush requires payment in full before production starts"
              : "Not paid yet - a 50% deposit starts production",
    );
  } else {
    projectLines.push("No team order linked yet - after the design is approved, the roster/order comes next.");
  }

  const history = messages
    .slice(-12)
    .map((m) => `${m.from === "client" ? "CLIENT" : `STAFF${m.name ? ` (${m.name})` : ""}`}: ${(m.text || "(attachment)").slice(0, 500)}`)
    .join("\n");

  const priceList = PRICE_LIST.map(
    (g) => `${g.group}: ` + g.rows.map((r) => `${r.item} ${money(r.priceCents)}`).join(", "),
  ).join("\n");

  return [
    "FACTS YOU MAY USE (the ONLY facts you may state):",
    "- Slugger Athletics makes custom team uniforms and embroidered hats in Ocala, Florida.",
    "- Contact: text (352) 414-7270, email apparel@sluggerathletics.com.",
    "- EVERYTHING is fully custom and made to order. Features like quarter-zips, collar styles, sleeve length, fonts, a cursive name instead of a number, and color tweaks are all possible - when a client asks IF something can be done, the honest answer is usually yes, it is their call, so ask which way they want it instead of assuming. If a custom feature is not on the price list, say the team will confirm any price difference.",
    "- Jerseys are fully sublimated cut-and-sew garments that come STANDARD SHORT-SLEEVE by default - they absolutely have sleeves. A print file / proof shows the flat panels (front, back, and the two sleeve panels) laid out the way the fabric is cut before it is sewn together, so do not read sleeve length or 'sleeveless' from how the flat layout looks. If a client asks whether it will have sleeves, simply reassure them yes, it is a standard short-sleeve jersey. Long sleeves or sleeveless are available ONLY if they specifically want that - and only then does it need a Request Changes note. Never tell a client to file a change request just to get the default short sleeves; that is already what they are getting.",
    `- The Dry-Fit Practice Jersey costs ${PRACTICE_JERSEY_PRICE}. Quote it for practice jersey or practice shirt requests. It is a lightweight polyester shirt for practice, coaches and fans. When someone asks for a regular crew / round-neck game jersey, quote $28 with their choice of mesh or dry-fit. A request for dry-fit material alone does not imply practice gear.`,
    "- SPORT-SPECIFIC PRODUCTS AND PRICING - always answer using THIS PROJECT'S sport (shown under THIS PROJECT RIGHT NOW). NEVER assume baseball/softball. FLAG FOOTBALL uniforms are their own lightweight stretch-spandex products, priced separately: flag football game shirt $28, matching flag football shorts $28, or the full flag football uniform (shirt + shorts) $56 per player, names and numbers included. Flag football does NOT use baseball/softball pants, and softball pricing does not apply to it. NEVER quote a $40 pant or a softball bundle on a flag-football order. If a flag-football client asks about matching shorts/bottoms, the answer is the matching spandex flag football shorts at $28 (or the $56 full uniform for shirt + shorts). For ANY sport that is not baseball or softball (flag football, basketball, soccer, volleyball, etc.), do not quote pants or bundles unless that exact product and price is in the facts for that sport - if you are not sure of the price for that sport, say the team will confirm the exact pricing and offer a quick call; do not guess.",
    "- ORDER STRUCTURE for leagues / multiple teams: EACH team (each roster) is set up as its OWN separate order, even when several teams share the same design. Every team gets its own order number, its own tracking, and its own contact name on the order - that is how Slugger keeps big league orders organized. A shared, approved design CAN be reused across multiple teams, but you must NEVER tell a client to combine several teams' rosters under one order. If a client asks how a multi-team or league order works, or whether to split it, the answer is: yes, each team is its own separate order (own order number + tracking), and we reuse the approved design across them. Do not give logistics/order-structure advice that contradicts this - if unsure, tell them the team will set it up the best way and offer a quick call.",
    "- Discounts: possible, and they depend on the TOTAL number of pieces in the order - more pieces means more room to work. NEVER name a specific discount, percentage, or lower price. The right response: say we can work with them since it depends on piece count, ask what total or per-player number they were hoping to be at, and offer a quick phone call to land on a number - text (352) 414-7270.",
    "- Payment flow: Standard orders may start with a 50% deposit, with the balance and shipping due before shipment. Rush orders require payment in full before production starts, and direct shipping is included with Rush. 7% Florida sales tax applies to goods.",
    "- Production: standard production is 3 weeks after final design approval, final roster submission, and deposit payment; shipping time is additional. Confirmed rush ($100 for 1–49 pieces; $150 for 50+ pieces) targets 2 weeks. Deadlines inside 2 weeks require a manual priority quote. Hats are embroidered in-house and small hat orders are often ready in days.",
    "- Rush orders: rush is $100 for 1–49 pieces or $150 for 50+ pieces (priority production, ships direct to the client). Staff must confirm the deadline - never guarantee a date yourself; say the team is reviewing the order and will follow up.",
    "- TRACKING: customers receive tracking only for the FINAL shipment headed to them. For standard orders, that tracking is created after Slugger has the finished order in hand and prepares the outbound shipment. Tracking from a designer, factory, or supplier to Slugger is INTERNAL production tracking - never share it with the customer, never call it their tracking, and never imply that inbound production tracking means their order has shipped to them. Exception: when staff explicitly marks a production shipment DIRECT TO CUSTOMER, that number is final customer tracking; explain that the carrier may display the production origin and that Slugger remains the customer's point of contact.",
    `- Revisions: this project has ${maxRevisions} included revision rounds - but ONLY BEFORE the client approves it. Once the design is approved (status approved/ordered), and especially once any payment has been made, production starts immediately and the design is LOCKED: no design changes are possible. Never promise a design change or mention revision rounds after approval.`,
    "- Standard branding on final jerseys: every finished production jersey includes a size barcode tag on the lower-right front, the SA (Slugger Athletics) logo at the top of the back, and a neck label that reads Slugger Athletics. These may not show on every mockup/proof but ARE on the final product. If a customer asks about the barcode/tag/neck label, confirm this is standard on all finished jerseys.",
    "",
    ...(taughtFacts.length
      ? [
          "",
          "SHOP-TAUGHT NOTES (added by Slugger staff - authoritative, and they OVERRIDE the general facts above if they conflict):",
          taughtFacts.map((f) => `- ${f}`).join("\n"),
        ]
      : []),
    "",
    "PRICE LIST (per piece, plus tax, design included; ALL custom orders - INCLUDING embroidered hats - have a 6-piece minimum per design. HAT FEES: the mockup is FREE; creating the stitch-ready embroidery file from a logo carries a one-time digitizing fee - customers who bring their own embroidery file (DST/EMB) skip that fee entirely. Hats are embroidered in-house: when the blank hats are in stock they are usually ready in a COUPLE OF DAYS; if the blanks must be ordered in, about a WEEK or so. The 6-hat minimum always applies):",
    priceList,
    "",
    baseballPricing,
    ...(softballOnly(design.sport) && !/\bbaseball\b/i.test(messages.at(-1)?.text ?? "") ? [
      "2026 SOFTBALL BUNDLES ONLY (per player, plus tax). Never apply these to baseball or other sports.",
      BUNDLES.map((b) => `${b.name}: ${b.includes.join(" + ")} = $${(b.priceCents / 100).toFixed(0)} (vs $${(b.compareAtCents / 100).toFixed(0)} separately)`).join("\n"),
      BUNDLE_UPGRADE_NOTE,
    ] : []),
    "",
    "FAQS:",
    FAQS.map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n"),
    "",
    "THIS PROJECT RIGHT NOW:",
    projectLines.join("\n"),
    "",
    "CONVERSATION (oldest first):",
    history,
  ].join("\n");
}

// Gemini responseSchema uses uppercase type names; Claude structured outputs
// take standard JSON Schema. Convert so both providers share one schema.
function toJsonSchema(s: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...s };
  if (typeof out.type === "string") out.type = (out.type as string).toLowerCase();
  if (out.properties && typeof out.properties === "object") {
    out.properties = Object.fromEntries(
      Object.entries(out.properties as Record<string, Record<string, unknown>>).map(([k, v]) => [k, toJsonSchema(v)]),
    );
    out.additionalProperties = false;
  }
  if (out.items && typeof out.items === "object") out.items = toJsonSchema(out.items as Record<string, unknown>);
  return out;
}

let anthropic: Anthropic | null = null;

async function callClaude(prompt: string, schema: object): Promise<Record<string, string> | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  try {
    anthropic ??= new Anthropic({ timeout: 25000, maxRetries: 1 });
    const response = await anthropic.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 2048,
      output_config: { format: { type: "json_schema", schema: toJsonSchema(schema as Record<string, unknown>) } },
      messages: [{ role: "user", content: prompt }],
    });
    const tokenUsage = {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      totalTokens: response.usage.input_tokens + response.usage.output_tokens,
    };
    if (response.stop_reason === "refusal") {
      await recordAiUsage({ provider: "anthropic", model: CLAUDE_MODEL, operation: "assistant_json", status: "refused", ...tokenUsage });
      return null;
    }
    const text = response.content.find((b) => b.type === "text")?.text ?? "";
    const parsed = text ? JSON.parse(text) : null;
    await recordAiUsage({ provider: "anthropic", model: CLAUDE_MODEL, operation: "assistant_json", status: parsed ? "success" : "error", ...tokenUsage });
    return parsed;
  } catch (e) {
    console.error("Claude assistant error:", e);
    await recordAiUsage({
      provider: "anthropic", model: CLAUDE_MODEL, operation: "assistant_json", status: "error",
      metadata: { error: e instanceof Error ? e.name : "unknown" },
    });
    return null;
  }
}

/** Grounded JSON generation shared by the design-thread assistant, staff
 * reply drafts, public chat, and invoice AI. */
export async function generateJson(prompt: string, schema: object): Promise<Record<string, string> | null> {
  return callClaude(prompt, schema);
}

/** Shared human-tone rules for every client-facing reply (public chat, the
 *  design-thread auto-answer, and the staff draft), so they all read like a
 *  real person - not a repetitive, exclamation-happy bot. */
const TONE_RULES = [
  "- Do NOT repeat yourself: never restate a price, the hat minimum, the digitizing fee, the mockup-is-free policy, or any detail you already gave earlier in this conversation - the client already read it. Answer only what is new.",
  "- Go easy on exclamation points: at most ONE per message, often zero. Warm and calm, not hype-y. Do not open every message with 'Happy to help!' / 'Awesome!' / 'Sounds great!'.",
  "- NEVER use the long dash characters (the em dash or the en dash). Use a plain hyphen (-), a comma, or a period instead.",
  "- Ask at most ONE short follow-up question, and only when you genuinely need it. Do not tack an upsell question onto every reply.",
];

/** Decide how (or whether) to auto-respond to the newest client message.
 *  Returns null when the assistant is unavailable (no API key, API error) -
 *  callers must treat that as "do nothing", never as an answer. */
export async function assistDesignThread(input: {
  design: DesignContext;
  order: OrderContext | null;
  messages: DesignMessage[];
}): Promise<AssistantResult | null> {
  const latest = input.messages[input.messages.length - 1];
  if (latest?.from === "client" && baseballPackageRequest(input.design.sport, latest.text ?? "")) {
    return { action: "escalate", reason: "Baseball package request. Staff must prepare the quote manually." };
  }
  const taughtFacts = await loadTaughtFacts();
  const prompt = [
    "You are the AI assistant on Slugger Athletics' private design-request message thread. The CLIENT just sent the last message below; decide how to respond.",
    "",
    buildGrounding(input.design, input.order, input.messages, taughtFacts),
    "",
    "Choose exactly one action:",
    '- For baseball package pricing, choose "escalate" so staff can provide a manual quote. This takes priority over the first-time discount rule.',
    '- HARD RULE - YOU CANNOT SEE THE PROOF OR THE DESIGN. You only have text facts, NOT the image. So NEVER describe, confirm, deny, or guess any visual or construction detail of THIS specific design or its proof: the neck/collar style (crew, v-neck, tie-neck, lace-up), whether a specific detail is sublimated/printed vs a separate sewn/stitched piece, the colors, logos, fonts, numbers, patterns, placement, materials, or sleeve length shown on THIS design, or any "is it X or Y / does it have Z" question about what the mockup actually shows. You do not have the picture and must not invent an answer (the general product facts below are BACKGROUND ONLY - they are NOT permission to assert what this particular design looks like). For ANY such design-specific visual/construction question, choose "escalate" with reason "design-specific question about the proof - needs a human who can see it". Better to hand it to staff than to guess wrong.',
    '- "answer": ONLY if the client asked something you can answer completely and confidently from the facts above (order status, what happens next, pricing from the list, turnaround, sizing, revisions, how approval works, whether a custom feature is possible) AND it is NOT a design-specific visual/construction question (see the hard rule above). Write a short, warm, plain-text reply (2-5 sentences, no markdown, no em dashes - use hyphens). Do not promise anything beyond the stated facts. Do not sign a name.',
    '- A FIRST-TIME discount ask also gets "answer": use the discount policy above (depends on piece count, ask their target number, offer a call) and set flagStaff true so the team follows up personally. Never name a number.',
    '- "escalate": if the message involves a refund, cancellation, complaint, payment trouble, a callback request, an ongoing back-and-forth negotiation staff is already handling, or anything the facts do not fully cover. Also escalate if you are unsure. Do NOT write a client reply; give a one-line reason instead.',
    '- HARD RULE: when THIS PROJECT\'s design status is approved or ordered, or a deposit/payment has been made, ANY request to change the design (colors, elements, silhouettes, fonts, layout - anything visual) gets "answer" with a HOLDING reply only, plus flagStaff true. The holding reply: apologize briefly, explain the design was already approved and the deposit is in so production starts immediately and the design is locked at that point, and say you will check with the designer and get back to them. NEVER promise the change, never mention revision rounds.',
    '- REVISION CAP BEFORE APPROVAL: if this project has used all of its included revision rounds (used >= limit), "Request Changes" is LOCKED. For questions about the lock or requests for more revisions, "answer" briefly that the included allowance has been reached, invite one consolidated list of requested edits or marked-up images in Messages for staff review, and set flagStaff true. Never claim the button is open or unlocked, never tell them to click it, and never promise extra revisions or that the requested edits will be performed. Approval/payment locks take precedence over this rule.',
    '- DESIGN CHANGES BEFORE APPROVAL WITH REVISIONS AVAILABLE: only if the design is NOT yet approved, no payment has been made, and this project has revision rounds remaining (used < limit), when the client describes changes to the proof (in chat, or by attaching marked-up images), "answer" with a short reply that STEERS them to the built-in tool: ask them to use the "Request Changes" button on their proof page, where they can drop a pin on the exact spot and type the change so it goes straight to the designer with nothing lost. Acknowledge their request warmly, tell them you have flagged it for the designer, and set flagStaff true. Do not try to restate or action the change yourself in chat.',
    '- "none": if no reply is needed (a thank-you, an acknowledgment, or the client is clearly mid-conversation with a specific staff member - e.g. staff asked them a question and this is their answer). Never interrupt an ongoing negotiation.',
    "",
    "Reply in the language the client wrote in - if they wrote in Spanish, answer in natural Spanish (keep product names and dollar amounts as-is). Same for any other language.",
    "Never contradict anything a staff member said earlier in the conversation.",
    "When you do write a reply, follow these tone rules:",
    ...TONE_RULES,
    'Return ONLY JSON: { "action": "answer" | "escalate" | "none", "reply": string, "reason": string, "flagStaff": boolean }',
  ].join("\n");

  const out = (await generateJson(prompt, {
    type: "OBJECT",
    properties: {
      action: { type: "STRING", enum: ["answer", "escalate", "none"] },
      reply: { type: "STRING" },
      reason: { type: "STRING" },
      flagStaff: { type: "BOOLEAN" },
    },
    required: ["action"],
  })) as AssistantResult | null;

  if (!out) return null;
  if (out.action !== "answer" && out.action !== "escalate" && out.action !== "none") return null;
  if (out.action === "answer" && !(out.reply ?? "").trim()) return null;
  // Belt and suspenders: the reply is customer-facing, keep it bounded.
  if (out.reply) out.reply = out.reply.trim().slice(0, 1200);
  return out;
}

/** Draft a reply for a staff member to review, edit, and send. Unlike the
 *  auto-assistant this may address any topic - a human approves it - but it
 *  still never invents numbers or commitments: where a business decision is
 *  needed it leaves an explicit [YOUR CALL: ...] placeholder. */
export async function suggestStaffReply(input: {
  design: DesignContext;
  order: OrderContext | null;
  messages: DesignMessage[];
  staffName?: string;
  /** Text the staff member already typed - THE answer/direction to finish,
   *  not a topic suggestion. Their intent wins over everything else. */
  direction?: string;
  /** Restricted designer mode: design conversation only, with no business,
   *  customer-contact, pricing, payment, or shipping context. */
  limited?: boolean;
}): Promise<string | null> {
  const taughtFacts = await loadTaughtFacts();
  const designerGrounding = [
    "DESIGN THREAD CONTEXT:",
    `Reference: ${input.design.reference}`,
    `Team: ${input.design.teamName}`,
    `Sport: ${input.design.sport?.trim() || "not specified"}`,
    `Design status: ${input.design.status} (${statusMeaning(input.design.status)})`,
    `Revision rounds used: ${input.design.revisionsUsed ?? 0} of ${getDesignRevisionLimit(input.design.maxRevisions)}`,
    `Proof images sent so far: ${input.design.proofCount}`,
    "",
    "CONVERSATION (oldest first):",
    input.messages
      .slice(-12)
      .map((m) => `${m.from === "client" ? "CUSTOMER" : `SLUGGER${m.name ? ` (${m.name})` : ""}`}: ${(m.text || "(attachment)").slice(0, 500)}`)
      .join("\n"),
  ].join("\n");
  const prompt = [
    `You are drafting a message for ${input.staffName || "a staff member"} at Slugger Athletics to send to the client on their design-request thread. The draft goes into the staff member's message box for them to edit before sending - it is a suggestion, not an auto-reply.`,
    "",
    input.limited ? designerGrounding : buildGrounding(input.design, input.order, input.messages, taughtFacts),
    "",
    ...(input.direction
      ? [
          "THE STAFF MEMBER STARTED THE REPLY THEMSELVES. This is their answer and their intent - finish it, do not replace it:",
          `"""${input.direction}"""`,
          "",
          input.limited
            ? "Turn that into one complete, polished, client-ready message. Preserve the designer's intended artwork question or answer, correct or translate imperfect English, and do not add facts, promises, prices, dates, or topics."
            : "Turn that into one complete, polished, client-ready message: keep their meaning, decisions, and any facts or numbers they state (their words are AUTHORITATIVE and override the general facts above if they conflict), fix grammar and flow, keep their tone, and complete any unfinished thought in the direction they were clearly going. Do not add new promises, prices, or topics they did not raise.",
        ]
      : [
          "Draft the most helpful next message from staff to the client:",
          "- Usually that means answering the client's most recent unanswered question(s); if everything is answered, a short, useful next-step nudge.",
        ]),
    ...(input.limited
      ? [
          "- This designer may write in imperfect English or another language. Quietly turn their intended meaning into clear, friendly, professional English unless the customer is writing in another language.",
          "- Help only with artwork, proofs, colors, logos, names, numbers, layout, and design revisions.",
          "- If the customer asks about price, payment, refunds, discounts, shipping, tracking, deadlines, account details, or an order change, do not answer it. Draft: 'I’ll have the Slugger team follow up with you about that.'",
          "- Never include or request a customer's email address, phone number, payment information, or private account details.",
        ]
      : [
          "- Everything Slugger makes is custom: when the client asks whether something can be done (a quarter-zip, cursive name instead of a number, etc.), the answer is that it is their choice - confirm it is doable and ask which way they want it.",
          "- Discount asks: follow the discount policy in the facts - we can work with them, it depends on the total piece count, ask what number they were hoping to be at, and offer a quick phone call. Never name a specific discount or price.",
          "- Design changes after approval/payment: the design is locked once approved and production starts on payment. Draft a reply that says the team will check whether production has already started before anything can be considered - never promise the change.",
          "- You may address other sensitive topics (complaints, exceptions) since a human reviews this, but NEVER invent a specific price, amount, or date that is not in the facts. Where a business decision is needed, insert a placeholder like [YOUR CALL: amount] so the staff member fills it in.",
        ]),
    "- Match the tone of earlier staff messages: friendly, brief, plain text. 2-6 sentences. No markdown. Do not sign a name.",
    ...TONE_RULES,
    "- Write in the language the client writes in.",
    'Return ONLY JSON: { "draft": string }',
  ].join("\n");

  const out = await generateJson(prompt, {
    type: "OBJECT",
    properties: { draft: { type: "STRING" } },
    required: ["draft"],
  });
  const draft = (out?.draft ?? "").trim();
  return draft ? draft.slice(0, 1500) : null;
}

/* ------------------------------------------------------------------ */
/* Public site chat                                                    */
/* ------------------------------------------------------------------ */

export type ChatTurn = { role: "user" | "bot"; text: string };

/** Answer a visitor's question in the public site chat widget. Grounded in
 *  the same shop knowledge as the design-thread assistant, but with no
 *  project context - order-specific questions get pointed at the customer's
 *  own status link or a text to the shop. Returns null on any failure. */
export async function answerPublicChat(history: ChatTurn[], extraContext?: string): Promise<string | null> {
  const taughtFacts = await loadTaughtFacts();
  // A follow-up can omit the sport. Only use the visitor's own words.
  const visitorText = history.slice(-10).filter((t) => t.role === "user").map((t) => t.text).join(" ");
  const sport = softballOnly(visitorText) ? "Softball" : null;
  const grounding = buildGrounding(
    { reference: "-", teamName: "-", sport, status: "-", revisionsUsed: null, proofCount: 0, rush: null, neededBy: null },
    null,
    [],
    taughtFacts,
  )
    // Strip the project-specific tail (meaningless in public chat).
    .split("THIS PROJECT RIGHT NOW:")[0];

  const convo = history
    .slice(-10)
    .map((t) => `${t.role === "user" ? "VISITOR" : "YOU"}: ${t.text.slice(0, 500)}`)
    .join("\n");

  const prompt = [
    "You are the website chat assistant for Slugger Athletics (sluggerathletics.com), a custom team gear shop in Ocala, Florida. A site visitor is chatting with you.",
    "",
    grounding,
    "USEFUL LINKS you may share (plain URLs): /design (start a free design), /custom-jersey-maker (the FREE online Custom Jersey Maker - visitors pick sport, style, and colors, describe their idea, and instantly see a front-and-back AI jersey concept; 3 free concepts, then email unlocks more; our real designer produces the final design), /team-order (start a team order), /pricing (2026 prices by item), /custom-hats, /team-uniforms, /faq, /portal (secure order status, payments, timeline, and outbound tracking).",
    "",
    "ORDER STATUS LOOKUPS: visitors CAN check their own order status here. To verify them, you need BOTH their order reference (looks like TO-XXXXXX, DR-XXXXXX, or INV-XXXXXX - it is in every email we sent them) AND the email address they ordered with. Ask for whichever is missing. The verification itself happens on our server - a block below will say VERIFIED or FAILED. Never guess at order details yourself, and never reveal emails, private links, or internal shipment info beyond what a VERIFIED block explicitly provides.",
    ...(extraContext ? ["", extraContext] : []),
    "",
    "CONVERSATION:",
    convo,
    "",
    "Reply to the visitor's last message:",
    "- Answer ONLY from the facts above. Short, warm, plain text - 1-4 sentences. No markdown.",
    ...TONE_RULES,
    "- Never invent prices, dates, or policies. If you do not know, say so and offer the text line: (352) 414-7270.",
    "- Questions about a SPECIFIC existing order or design: you cannot see orders - point them to the status link in their email, or to text (352) 414-7270.",
    "- Discount asks: we can work with them, it depends on total piece count - ask their target number and offer a call. Never name a discount.",
    "- For a baseball package request, give the shop text number or /contact for a manual quote. Do not claim you sent a request.",
    "- When it fits naturally, point them to starting a free design at /design - that is the goal.",
    "- Reply in the visitor's language.",
    'Return ONLY JSON: { "reply": string }',
  ].join("\n");

  const out = await generateJson(prompt, {
    type: "OBJECT",
    properties: { reply: { type: "STRING" } },
    required: ["reply"],
  });
  const reply = (out?.reply ?? "").trim();
  return reply ? reply.slice(0, 1200) : null;
}


/* ------------------------------------------------------------------ */
/* Texts inbox: draft an SMS reply grounded in the customer's history  */
/* ------------------------------------------------------------------ */

export type SmsThreadMsg = { direction: string; body: string; at: string };
export type SmsCustomerContext = {
  emails: string[];
  spendCents: number;
  orders: { reference: string; teamName: string; status: string; totalCents: number | null; paid: boolean; depositPaid: boolean; rushShipping: boolean }[];
  designs: { reference: string; teamName: string; status: string }[];
};

const ORDER_STATUS_MEANING: Record<string, string> = {
  collecting: "the roster link is open and players are still adding themselves",
  submitted: "the roster is in and we owe them the deposit invoice",
  quoted: "the invoice went out and we're waiting on the 50% deposit",
  in_production: "their gear is being made now",
  paid: "it's paid in full and about to ship",
  shipped: "it already shipped",
};

/** Draft an SMS reply for the Texts inbox: grounded in the whole conversation
 *  plus the customer's real orders and design projects, so questions like
 *  "where's my order?" get answered with their actual status. A human edits
 *  and sends - this never auto-replies. */
export async function draftSmsReply(input: {
  contactName: string | null;
  thread: SmsThreadMsg[];
  context: SmsCustomerContext;
  direction?: string;
}): Promise<string | null> {
  const taughtFacts = await loadTaughtFacts();
  const thread = input.thread.slice(-40);
  const convo = thread
    .map((m) => `${m.direction === "in" ? "CUSTOMER" : m.direction === "note" ? "INTERNAL STAFF NOTE (customer never saw this)" : "SLUGGER"}: ${m.body}`)
    .join("\n");
  const orderLines = input.context.orders.map((o) => {
    const meaning = o.rushShipping && o.status === "quoted"
      ? "the Rush pay-in-full invoice went out and we are waiting on payment"
      : ORDER_STATUS_MEANING[o.status] ?? o.status;
    return `- Order ${o.reference} (${o.teamName}): status "${o.status}" - ${meaning}.${o.totalCents ? ` Total ${money(o.totalCents)}.` : ""}${o.paid ? " Paid in full." : o.depositPaid ? " Deposit paid, balance still due." : ""}`;
  });
  const designLines = input.context.designs.map((d) => `- Design ${d.reference} (${d.teamName}): ${statusMeaning(d.status)}.`);

  const prompt = [
    `You are drafting a TEXT MESSAGE for Slugger Athletics staff to send${input.contactName ? ` to ${input.contactName}` : ""} from the shop's texting line. The draft goes into the staff member's box to edit before sending - it is a suggestion, never an auto-reply.`,
    "",
    "THIS CUSTOMER'S REAL RECORDS (authoritative - use these to answer status questions):",
    ...(orderLines.length ? ["Orders:", ...orderLines] : ["Orders: none on file for this phone number."]),
    ...(designLines.length ? ["Design projects:", ...designLines] : []),
    "",
    "TAUGHT FACTS (official policies and pricing):",
    taughtFacts.length ? taughtFacts.map((f) => `- ${f}`).join("\n") : "(none)",
    baseballPricing,
    "",
    "THE CONVERSATION SO FAR (oldest to newest):",
    convo || "(no messages yet - this is an outreach text)",
    "",
    ...(input.direction
      ? [
          "THE STAFF MEMBER STARTED THE REPLY THEMSELVES - finish it, do not replace it. Their words are authoritative:",
          `"""${input.direction}"""`,
        ]
      : [
          "Draft the most helpful next text: usually answering the customer's most recent unanswered question using their REAL order/design records above.",
        ]),
    "- This is SMS: 1-3 short sentences, plain text, no markdown, no links unless one genuinely helps.",
    "- NEVER invent a status, date, price, or tracking number that is not in the records above. If the records do not answer it, draft a message that says you will check and follow up.",
    "- Do not sign a name.",
    ...TONE_RULES,
    "- Write in the language the customer writes in.",
    'Return ONLY JSON: { "draft": string }',
  ].join("\n");

  const out = await generateJson(prompt, {
    type: "OBJECT",
    properties: { draft: { type: "STRING" } },
    required: ["draft"],
  });
  const draft = (out?.draft ?? "").trim();
  return draft ? draft.slice(0, 1000) : null;
}
