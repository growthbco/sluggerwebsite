"use client";

import { track } from "@vercel/analytics";
import { isProfileVisit, PROFILE_CAMPAIGN } from "./business-profile";

export const GA_MEASUREMENT_ID = "G-Y5SN43G2WN";
const PUBLIC_PATHS = new Set([
  "/", "/about", "/contact", "/design", "/pricing", "/team-order", "/team-uniforms",
  "/team-stores", "/services", "/embroidery", "/hype-chains", "/size-guide", "/shipping",
  "/returns", "/terms", "/privacy", "/faq", "/final-print-file-mockup", "/gallery", "/cart", "/squadlocker-alternative",
  "/checkout/success", "/halloween-jerseys", "/christmas-jerseys", "/league-uniform-packages",
  "/jersey-samples", "/custom-jersey-maker", "/custom-hats", "/custom-beanies", "/custom-jackets",
  "/custom-hoodies", "/custom-sublimated-jerseys", "/custom-practice-jerseys",
  ...["baseball", "softball", "football", "flag-football", "basketball", "soccer", "cheer", "volleyball", "badminton"].map(s => `/custom-${s}-uniforms`),
  ...["pool", "bowling", "pickleball", "dart"].map(s => `/custom-${s}-shirts`),
  ...["cornhole", "hockey", "kickball"].map(s => `/custom-${s}-jerseys`),
]);

// Do not load a marketing tag for private, staff or unknown URLs.
export function analyticsPath(path: string): string | null {
  if (PUBLIC_PATHS.has(path)) return path;
  if (/^\/(product|custom-uniforms|team-jerseys)\/[a-z0-9-]+$/.test(path)) return path;
  return null;
}

export function referrerOrigin(value: string): string {
  try {
    const u = new URL(value);
    return /^https?:$/.test(u.protocol) ? u.origin : "";
  } catch { return ""; }
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    "ga-disable-G-Y5SN43G2WN"?: boolean;
  }
}

export function marketingEnabled(): boolean {
  if (typeof window === "undefined" || !["sluggerathletics.com", "www.sluggerathletics.com"].includes(window.location.hostname)) return false;
  try { return localStorage.getItem("slugger_analytics_staff") !== "1"; } catch { return false; }
}

export function safePageContext(path: string, referrer: string) {
  return {
    page_location: `https://sluggerathletics.com${path}`,
    page_title: path,
    page_referrer: referrer,
    ignore_referrer: /^https:\/\/(?:[a-z0-9-]+\.)*stripe\.com$/.test(referrer),
  };
}

// Only known campaign labels. Arbitrary query strings and customer input stay local.
export function campaignContext(search: string) {
  const params = new URLSearchParams(search);
  if (isProfileVisit(params)) {
    return { campaign_source: "google", campaign_medium: "organic", campaign_name: PROFILE_CAMPAIGN };
  }
  const source = params.get("utm_source")?.toLowerCase();
  return source === "chatgpt.com" || source === "chatgpt"
    ? { campaign_source: "chatgpt.com", campaign_medium: "referral" } : {};
}

// Only emit controlled categories, never send the contents of the Sport / Use input.
const sports = new Map([
  "baseball", "softball", "flag football", "football", "basketball", "soccer", "volleyball",
  "bowling", "billiards", "cheer", "cornhole", "darts", "pickleball", "kickball", "hockey", "badminton",
].map(s => [s, s]));
for (const s of ["pool", "pool billiards", "billiards pool", "billiard", "pool and billiards"]) sports.set(s, "billiards");
sports.set("baseball softball", "baseball / softball");
sports.set("cheerleading", "cheer");
sports.set("dart", "darts");
sports.set("flagfootball", "flag football");
export function sportCategory(input?: string) {
  const key = input?.trim().toLowerCase().replace(/[\s_&/-]+/g, " ");
  return key ? sports.get(key) ?? "other" : "unspecified";
}

let configured = false;
let currentPath: string | null = null;
let previous = "";
const sent = new Set<string>();

export function recordNavigation() {
  const path = analyticsPath(window.location.pathname);
  const enabled = !!path && marketingEnabled();
  window[`ga-disable-${GA_MEASUREMENT_ID}`] = !enabled;
  if (!path || !enabled) {
    currentPath = null;
    previous = "";
    return;
  }
  if (path === currentPath) return;
  previous = currentPath ? "https://sluggerathletics.com" + currentPath : referrerOrigin(document.referrer);
  const context = safePageContext(path, previous);
  if (!configured) {
    window.dataLayer = window.dataLayer || [];
    // gtag expects the browser's arguments object in its queue.
    // eslint-disable-next-line prefer-rest-params
    window.gtag = window.gtag || function () { window.dataLayer!.push(arguments); };
    window.gtag("js", new Date());
    window.gtag("config", GA_MEASUREMENT_ID, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      ...context,
      ...campaignContext(window.location.search),
    });
    configured = true;
  }
  window.gtag?.("set", context);
  window.gtag?.("event", "page_view", { ...context, send_to: GA_MEASUREMENT_ID });
  currentPath = path;
  if (!document.getElementById("slugger-ga4-loader")) {
    const script = document.createElement("script");
    script.id = "slugger-ga4-loader";
    script.async = true;
    script.referrerPolicy = "origin";
    script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
    document.head.appendChild(script);
  }
}

function emitConversion(name: string, data: Record<string, string | number>, key?: string) {
  // Analytics errors should never interfere with submitting or confirming an order.
  try {
    const path = analyticsPath(window.location.pathname);
    if (!path || !marketingEnabled() || (key && sent.has(key))) return;
    if (key) sent.add(key);
    try {
      recordNavigation();
      window.gtag?.("event", name, { ...data, ...safePageContext(path, previous), send_to: GA_MEASUREMENT_ID });
    } catch {}
    track(name, data);
  } catch {}
}

type LeadType = "contact_quote" | "design_request" | "ai_design_request";
export function trackLead(leadType: LeadType, reference?: string, sport?: string) {
  if (leadType === "contact_quote") {
    emitConversion("generate_lead", { lead_type: leadType });
  } else if (reference?.trim()) {
    emitConversion("generate_lead", { lead_type: leadType, requested_sport: sportCategory(sport) }, "design:" + reference);
  }
}

export function trackTeamOrder(reference: string) {
  if (reference?.trim()) emitConversion("team_order_submitted", {}, "team:" + reference);
}

export function trackConfirmedPayment(payment: {
  transaction_id: string; value: number; currency: string; payment_stage: string; order_type: string;
}) {
  try {
    if (!marketingEnabled() || window.location.pathname !== "/checkout/success" ||
      !/^[a-f0-9]{32}$/.test(payment.transaction_id) || !Number.isFinite(payment.value) ||
      payment.value <= 0 || payment.currency !== "USD" ||
      !["deposit", "balance", "full"].includes(payment.payment_stage) ||
      !["shop","team_store","store_order_add","team_order_invoice","team_order_addon","custom_invoice"].includes(payment.order_type)) return;
    const key = "slugger_payment_tracked_" + payment.transaction_id;
    if (localStorage.getItem(key)) return;
    const { transaction_id, value, currency, payment_stage, order_type } = payment;
    emitConversion("payment_received", { transaction_id, value, currency, payment_stage, order_type }, key);
    localStorage.setItem(key, "1");
  } catch {}
}
