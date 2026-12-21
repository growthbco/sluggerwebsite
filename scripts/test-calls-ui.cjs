// node --require tsx/cjs scripts/test-calls-ui.cjs
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const Module = require("node:module");
const original = Module._load;
Module._load = function (specifier, ...args) {
  if (specifier === "server-only") return {};
  if (specifier === "next/navigation") return { useRouter: () => ({}) };
  return original.call(this, specifier, ...args);
};
const { listRecentCalls } = require("../src/lib/twilio-calls");
const { consolidate } = require("../src/lib/call-state");
const { AdminCallsList } = require("../src/components/admin-calls-list");
const { FollowUpQueue } = require("../src/components/follow-up-queue");
Module._load = original;
process.env.TWILIO_AUTH_TOKEN = "fake";
process.env.TWILIO_ACCOUNT_SID = "fixture";
const phone = "+15555550123";
const time = "2026-12-01T23:11:00Z";
const parent = {sid:"one",from:phone,to:"+15555550124",direction:"inbound",duration:"65",status:"completed",start_time:time};
const child = {...parent,sid:"two",parent_call_sid:"one",to:"client:slugger"};
const caller = {
  name:"Casey", state:"Needs callback", next:null, updatedBy:"Team", updatedAt:time, thread:false, blocked:false,
  records:[{href:"/admin/team-order/example",reference:"TO-TEST",label:"Team A"}],
  notes:[{staff:"Fixture",time,body:"Synthetic note"}],
};
async function run() {
  const requests = [];
  global.fetch = async input => {
    const url = new URL(input);
    assert.equal(url.host,"api.twilio.com");
    requests.push(url);
    if (url.pathname.endsWith("Recordings.json")) return Response.json({recordings:[{sid:"REexample",call_sid:"two",duration:"37"}]});
    if (url.searchParams.get("PageToken") === "abc") return Response.json({calls:[parent]});
    return Response.json({calls:[child],next_page_uri:"https://example.invalid/?PageToken=abc&Page=1"});
  };
  const data = await listRecentCalls(2,"2026-12-02");
  assert.equal(requests.length,3);
  assert.equal(requests[2].searchParams.get("StartTime<"),"2026-12-02");
  const calls = consolidate(data.calls,data.recordings,new Map());
  assert.equal(calls.length,1);
  assert.equal(calls[0].status,"Answered");
  assert.equal(calls[0].recordingSid,"REexample");
  global.fetch = async input => input.includes("Recordings.json") ? new Response(null,{status:503}) : Response.json({calls:[parent]});
  assert.equal((await listRecentCalls(1)).audioUnavailable,true);
  global.fetch = async () => new Response(null,{status:503});
  await assert.rejects(listRecentCalls(1),/Could not load Calls/);
  console.log("PASS paging, recording association across pages, provider errors");
  const render = (contact, more=true) => renderToStaticMarkup(React.createElement(AdminCallsList,{
    pages:1, calls, more, callers:contact && {[phone]:contact}, through:"", partialAudio:false,audioUnavailable:false,
  }));
  const html = render(caller);
  const renderCole = (row,coleUnavailable=false) => renderToStaticMarkup(React.createElement(AdminCallsList,{
    pages:1, calls:[row], more:false, callers:{[phone]:caller}, through:"", partialAudio:false,audioUnavailable:false,coleUnavailable,
  }));
  const coleHtml = renderCole({...calls[0],coleFrom:phone});
  assert.match(coleHtml,/Cole · 1/);
  assert.match(coleHtml,/Casey.*Called from .*\(555\) 555-0123/);
  const privateHtml = renderCole({...calls[0],coleFrom:null,phone:null});
  assert.match(privateHtml,/Private or unavailable/);
  assert.doesNotMatch(privateHtml,/Call back|New message|Casey/);
  assert.match(renderCole({...calls[0],coleFrom:"+442000000000",phone:null}),/\+442000000000/);
  assert.match(renderCole(calls[0],true),/Cole call details unavailable/);
  for (const text of ["Call back","New message","TO-TEST","Synthetic note","Save note","Total 1:05","0:37","Load older calls","Group by caller","Casey","Needs callback","Unverified"].filter(s=>s!=="Attempt"))
    assert.ok(html.includes(text), text);
  assert.match(render({...caller,thread:true}),/Messages/);
  assert.doesNotMatch(render({...caller,blocked:true,state:"Do not call"}),/Call back|New message|href="\/admin\/texts/);
  assert.doesNotMatch(render(null),/Call back|Save note|New message/);
  assert.match(render(null),/Contact actions disabled/);
  const queue = renderToStaticMarkup(React.createElement(FollowUpQueue,{
    contacts:[{phone,name:"Casey",category:"due",status:"active",teams:[],doNotCall:false,notes:[],orderHistory:[],designHistory:[],
      reasons:[{kind:"callback",sourceAt:time,label:"Needs callback",detail:"Phone follow-up",reference:"Phone",resumeUrl:null,textMessage:null}]}],
    canText:false,asOf:time,
  }));
  assert.match(queue,/Callbacks/);
  assert.match(queue,/Needs callback/);
  assert.doesNotMatch(queue,/Text pickup link|href="\/admin\/texts/);
  console.log("PASS rendered Calls and Queue, opt-out controls, notes, durations, roles and message states");
}
run().catch(err => { console.error(err);process.exitCode=1; });
