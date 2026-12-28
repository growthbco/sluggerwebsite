import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "./load-module";
import * as businessProfile from "../src/lib/business-profile";
import sitemap from "../src/app/sitemap";
import { analyticsPath, campaignContext, sportCategory } from "../src/lib/marketing-analytics";

test("all public landing pages are measurable and private tokens are excluded", () => {
  for (const {url} of sitemap()) {
    const path = new URL(url).pathname;
    assert.equal(analyticsPath(path),path);
  }
  for (const path of ["/designer", "/store/nonpublic", "/portal", "/admin", "/admin/customers", "/invoice/token", "/team-order/manage/id", "/design/status/id", "/new/unknown"]) {
    assert.equal(analyticsPath(path),null);
  }
});

test("Google Business Profile attribution requires exact, unambiguous campaign labels", () => {
  const profile = "?utm_source=google&utm_medium=organic&utm_campaign=google_business_profile";
  const expected = { campaign_source: "google", campaign_medium: "organic", campaign_name: "google_business_profile" };
  assert.deepEqual(campaignContext(profile), expected);
  assert.deepEqual(campaignContext(profile + "&utm_content=private-marker&token=private-marker"), expected);
  for (const search of [
    "?utm_source=google&utm_medium=organic",
    profile.replace("utm_source=google", "utm_source=Google"),
    profile.replace("organic", "cpc"),
    profile.replace("google_business_profile", "google_business_profile-extra"),
    profile + "&utm_source=other",
    profile + "&utm_medium=private-marker",
    profile + "&utm_campaign=private-marker",
  ]) assert.deepEqual(campaignContext(search), {}, search);
  assert.deepEqual(campaignContext("?utm_source=ChatGPT&utm_campaign=private-marker"), {
    campaign_source: "chatgpt.com", campaign_medium: "referral",
  });
});

test("requested sport is a controlled label", () => {
  assert.equal(sportCategory("FLAG_FOOTBALL"), "flag football");
  assert.equal(sportCategory("Pool & Billiards"), "billiards");
  assert.equal(sportCategory("bowling"), "bowling");
  assert.equal(sportCategory("baseball / softball"), "baseball / softball");
  assert.equal(sportCategory("example customer, 555-0101"), "other");
  assert.equal(sportCategory(), "unspecified");
});

test("one public view per navigation, one success per reference, and no raw data sent", () => {
  const storage = new Map<string, string>();
  const location = {hostname:"sluggerathletics.com", pathname:"/custom-pool-shirts", search:"?utm_source=chatgpt.com&token=private-marker"};
  const w = { location, dataLayer: [] as IArguments[] };
  const scripts: unknown[] = [];
  const tracked: unknown[] = [];
  const fake = {
    window: w, localStorage: {getItem:(k:string)=>storage.get(k),setItem:(k:string,v:string)=>storage.set(k,v)},
    document: { referrer:"https://chatgpt.com/c/private-marker", createElement:()=>({}), getElementById:()=>scripts[0], head:{appendChild:(node:unknown)=>scripts.push(node)} },
  };
  const original = new Map(Object.keys(fake).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  try {
    for (const [key,value] of Object.entries(fake)) Object.defineProperty(globalThis,key,{configurable:true,value});
    const mod = loadModule<typeof import("../src/lib/marketing-analytics")>("src/lib/marketing-analytics.ts",{
      "./business-profile": businessProfile,
      "@vercel/analytics":{track:(...a:unknown[])=>tracked.push(a)},
    });
    const events = (name:string) => w.dataLayer.filter(a=>a[0]==="event" && a[1]===name);
    mod.recordNavigation();
    mod.recordNavigation();
    assert.equal(scripts.length,1);
    assert.equal(events("page_view").length,1);
    const config = w.dataLayer.find(a=>a[0]==="config")!;
    assert.equal(config[1], "G-Y5SN43G2WN");
    assert.equal(config[2].send_page_view,false);
    assert.equal(config[2].campaign_source,"chatgpt.com");
    location.pathname="/design";
    mod.recordNavigation();
    mod.trackLead("design_request");
    mod.trackLead("design_request","private-marker1","Pool");
    mod.trackLead("design_request","private-marker1","Pool");
    assert.equal(events("generate_lead").length,1);
    assert.equal(events("generate_lead")[0][2].requested_sport,"billiards");
    location.pathname="/custom-jersey-maker";
    mod.recordNavigation();
    mod.trackLead("ai_design_request","private-marker2","private-marker input");
    mod.trackLead("ai_design_request","private-marker2","private-marker input");
    assert.equal(events("generate_lead").length,2);
    assert.equal(events("generate_lead")[1][2].requested_sport,"other");
    location.pathname="/team-order";
    mod.recordNavigation();
    mod.trackTeamOrder("private-marker3");
    mod.trackTeamOrder("private-marker3");
    assert.equal(events("team_order_submitted").length,1);
    location.pathname="/checkout/success";
    mod.recordNavigation();
    const payment = {transaction_id:"a".repeat(32),value:20,currency:"USD",payment_stage:"deposit",order_type:"team_order_invoice",email:"private-marker"};
    mod.trackConfirmedPayment(payment);
    mod.trackConfirmedPayment(payment);
    assert.equal(events("payment_received").length,1);
    location.pathname="/design/status/private-marker";
    mod.recordNavigation();
    mod.trackLead("contact_quote");
    assert.equal(events("generate_lead").length,2);
    assert.equal(events("page_view").length,5);
    location.pathname="/contact";
    location.hostname="preview.vercel.app";
    mod.recordNavigation();
    location.hostname="sluggerathletics.com";
    storage.set("slugger_analytics_staff","1");
    mod.recordNavigation();
    assert.equal(events("page_view").length,5);
    assert.ok(!JSON.stringify([tracked,w.dataLayer]).includes("private-marker"));
  } finally {
    for (const [key,descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis,key,descriptor);
      else Reflect.deleteProperty(globalThis,key);
    }
  }
});
