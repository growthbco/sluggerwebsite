// Run with node --require tsx/cjs scripts/test-quick-callback.cjs.
// Drive the actual button and dialer handlers with an offline SDK and no DOM.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const React = require("react");
const { EventEmitter } = require("node:events");
const { setImmediate: tick } = require("node:timers/promises");
const window = new EventTarget();
const effects = [];
const state = [];
const hooks = {
  useState(value) { return [value, v => state.push(v)]; },
  useEffect(fn) { effects.push(fn); },
  useEffectEvent(fn) { return fn; },
  useMemo(fn) { return fn(); },
  useRef(current) { return { current }; },
};
const checked = [], connected = [];
const call = new EventEmitter();
const devices = [];
let allowed = true;
class FakeDevice extends EventEmitter {
  constructor() { super(); devices.push(this); }
  register() {}
  destroy() {}
  async connect({params}) { connected.push(params.To); return call; }
}
const modules = {
  "./admin-icons": require("../src/components/admin-icons"),
  react: hooks, "react/jsx-runtime":require("react/jsx-runtime"),
  "next/navigation": { usePathname: () => "/admin/calls", useRouter: () => ({}) },
  "next/link": {default: "a"}, "@twilio/voice-sdk": {Device: FakeDevice},
  "@/lib/call-state": require("../src/lib/call-state"),
};
async function fetch(url, init) {
  if (url === "/api/admin/voice/token") return Response.json({token:"offline"});
  assert.equal(url, "/api/admin/voice/check");
  checked.push(JSON.parse(init.body).phone);
  return Response.json({ok:allowed}, {status:allowed ? 200 : 403});
}
function component(name) {
  const fileName = "src/components/" + name + ".tsx";
  const js = ts.transpileModule(fs.readFileSync(fileName,"utf8"), {
    fileName, compilerOptions: {module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX},
  }).outputText;
  const exports = {};
  const localRequire = id => { assert.ok(Object.hasOwn(modules,id), id); return modules[id]; };
  // Both network entry points are replaced, including the dynamically imported SDK.
  require("node:vm").runInNewContext(js, {exports, require:localRequire, window, fetch, CustomEvent, AbortController, clearInterval, setInterval});
  return exports;
}
function buttons(tree) {
  return React.Children.toArray(tree).flatMap(node => {
    if (!React.isValidElement(node)) return [];
    if (node.type === "button" && node.props["aria-label"]?.startsWith("Call back ")) return [node];
    return buttons(node.props.children);
  });
}
async function run() {
  const { AdminDialer } = component("admin-dialer");
  const { AdminCallsList } = component("admin-calls-list");
  AdminDialer();
  const cleanup = effects.map(fn=>fn());
  await tick();
  const phone = "+15555550123";
  const row = {sid:"one", inbound:true, phone, coleFrom:phone, status:"Answered", durationSec:60, time:"2026-12-21T13:00:00Z"};
  const caller = { name:"Customer", records:[], notes:[], blocked:false };
  const show = (r,c) => buttons(AdminCallsList({calls:[r],callers:{[phone]:c},through:"",pages:1}));
  assert.equal(show(row,{...caller,blocked:true}).length,0);
  assert.equal(show({...row,phone:null,coleFrom:null},caller).length,0);
  assert.equal(show({...row,status:"In progress"},caller).length,0);
  const eligible = show(row,caller);
  assert.equal(eligible.length,1);
  assert.equal(eligible[0].props["aria-label"], "Call back (555) 555-0123");
  window.dispatchEvent(new CustomEvent("slugger-dial",{detail:{phone}}));
  await tick();
  assert.deepEqual(checked,[]);
  const click = eligible[0].props.onClick;
  click(); click();
  await tick();
  assert.deepEqual(checked,[phone]);
  assert.deepEqual(connected,[phone]);
  click();
  await tick();
  assert.equal(connected.length,1);
  call.emit("disconnect");
  allowed = false;
  click();
  await tick();
  assert.deepEqual(checked,[phone,phone]);
  assert.deepEqual(connected,[phone]);
  const incoming = Object.assign(new EventEmitter(),{parameters:{From:"+13524147270"},customParameters:new Map([["OriginalCaller",phone]])});
  devices[0].emit("incoming",incoming);
  assert.ok(state.includes(phone));
  for(const fn of cleanup) fn?.();
  console.log("PASS one-tap callback, exact destination, double-click suppression, blocked preflight, original incoming caller and prefill only");
}
run().catch(e=>{ console.error(e);process.exitCode=1; });
