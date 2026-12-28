"use server";

import { z } from "zod";
import { dbEnabled } from "@/db";
import { canAccess, requireApiRole } from "@/lib/admin-auth";
import { approvedMockupImages, customerProofs, formatProducts, getById } from "@/lib/design-requests";

// Fetch only the selected record. Keep staff access tokens and customer contact
// fields off the queue, and use the same proof sets as the full design record.
export async function getDesignQueueDetails(id: string) {
  const gate = await requireApiRole("production");
  if (!gate.ok || !canAccess(gate.session.role, "/admin/design-requests") || !dbEnabled() || !z.uuid().safeParse(id).success) return null;
  const request = await getById(id);
  if (!request) return null;
  const restricted = gate.session.role === "designer";
  const approved = approvedMockupImages(request);
  const { current, history } = customerProofs(request);
  const proof = (url: string) => ({ url, label: request.proofLabels?.[url]?.trim() || "", approved: approved.includes(url) });
  return {
    current: current.map(proof),
    history: history.filter(url => !approved.includes(url)).map(proof),
    // Older requests can have approved artwork outside the current review set.
    approved: approved.filter(url => !current.includes(url)).map(proof),
    approvalUrl: !restricted && request.statusToken ? `/design/status/${request.statusToken}#design` : null,
    products: formatProducts(request.productTypes, request.jerseyStyle),
    vision: request.vision,
    colors: request.colors,
    createdAt: request.createdAt.toISOString(),
    approvedAt: request.approvedAt?.toISOString(),
    orderedAt: request.orderedAt?.toISOString(),
    proofSentAt: request.proofSentAt?.toISOString(),
    followUpsSent: request.followUpsSent,
    lastFollowUpAt: request.lastFollowUpAt?.toISOString(),
    followUpSnoozedUntil: request.followUpSnoozedUntil?.toISOString(),
    changes: (request.changeRequests ?? []).map(change => ({
      at: change.at,
      text: [change.generalNote, ...(change.annotations ?? []).map(pin => `#${pin.n} ${pin.note}`)].filter(Boolean).join("\n"),
    })),
    messages: (request.messages ?? []).map(message => ({
      from: message.from, at: message.at, text: message.text,
      name: message.from === "client" ? "Customer" : message.name || "Slugger",
      attachmentCount: message.attachments?.length ?? 0,
    })),
  };
}
