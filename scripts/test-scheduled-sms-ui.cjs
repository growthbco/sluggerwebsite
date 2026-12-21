// node --require tsx/cjs scripts/test-scheduled-sms-ui.cjs
// Exercise the real composer event handlers without a browser, effects, uploads or network.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { shopDate } = require("../src/lib/sms-time");
const phone = "+12025550101";
const media = "https://example.public.blob.vercel-storage.com/sms-media/fixture.png";
const scheduled = "/api/admin/sms/scheduled";
const tick = () => new Promise(resolve => setImmediate(resolve));

function stub(specifier, exports) {
  const file = require.resolve(specifier);
  require.cache[file] = { id: file, filename: file, loaded:true, exports };
}
require.extensions[".css"] = () => {};
stub("@vercel/blob/client", {upload:async () => ({url:media})});
stub("next/image", {__esModule:true,default:"img"});
stub("next/link", {__esModule:true,default:"a"});
stub("next/navigation", {useRouter:()=>({})});

// Keep state per component between direct render calls. Suppress background
// polling and DOM effects, then invoke the JSX event props as a user would.
let cells, cursor;
const update = (fn, prev) => typeof fn === "function" ? fn(prev) : fn;
stub("react", {...React, useEffect:()=>{}, useCallback:fn=>fn,
  useRef:initial=>cells[cursor++] ??= {current:initial},
  useState:initial=>{
    const index=cursor++, values=cells;
    if (!(index in values)) values[index]=update(initial);
    return [values[index], next=>{values[index]=update(next,values[index]);}];
  },
});
const { InboxComposer } = require("../src/components/inbox-composer");
const { AdminTextsInbox } = require("../src/components/admin-texts-inbox");
const { SmsSchedule } = require("../src/components/sms-schedule");
const { CustomerTextReview } = require("../src/components/customer-text-review");

function render(Component, props, state) {
  cells=state;
  cursor=0;
  const nodes=[];
  function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!React.isValidElement(node)) return;
    nodes.push(node);
    walk(node.props.children);
  }
  walk(Component(props));
  return nodes;
}

async function test(inbox, review) {
  const posts=[], unexpected=[];
  let queue=[], reject=true;
  global.fetch=async (url, init={})=>{
    if(url===scheduled) {
      if(init.method==="POST"){
        const input=JSON.parse(init.body);
        posts.push(input);
        if(reject){reject=false;return Response.json({error:"Fixture failure"},{status:400});}
        queue=[{...input,staff:"Test",status:"pending",sendAt:shopDate(input.sendAt).toISOString()}];
        return Response.json({scheduled:queue[0]});
      }
      if(init.method==="DELETE"){
        assert.deepEqual(JSON.parse(init.body),{id:queue[0].id,action:"cancel"});
        queue=[];
        return Response.json({ok:true});
      }
      return Response.json({enabled:true,messages:queue});
    }
    if(url==="/api/admin/sms" && !init.method) return Response.json({conversations:[]});
    unexpected.push([url,init.method]);
    throw Error("Unexpected fetch");
  };

  const props=inbox ? {channel:"sms",id:phone,contact:phone,sender:"Fixture",preferred:"sms",onSent:()=>{}} :
    {restricted:true,reviewTexts:review};
  const parent=[], child=[];
  const screen=()=>{
    const tree=render(inbox?InboxComposer:AdminTextsInbox,props,parent);
    const schedule=tree.find(n=>n.type===SmsSchedule);
    if(schedule) tree.push(...render(SmsSchedule,schedule.props,child));
    return tree;
  };
  function find(type, match=()=>true) {
    const node=screen().find(n=>n.type===type && match(n.props));
    assert.ok(node, String(type).slice(0,32)+" "+match);
    return node.props;
  }
  const input=type=>find("input",p=>p.type===type);
  const button=label=>find("button",p=>p.children===label);
  const change=(el,value)=>el.onChange({target:{value}});
  const enter=()=>find("textarea").onKeyDown({key:"Enter",ctrlKey:inbox,nativeEvent:{},preventDefault:()=>{}});
  if(!inbox) change(find("input",p=>p.placeholder==="Phone number"),phone);
  change(find("textarea"),"Fixture text");
  input("file").onChange({target:{files:[{name:"fixture.png",type:"image/png",size:25}]}});
  await tick();
  button("Send later").onClick();
  const when=()=>input("datetime-local");
  assert.match(when().value,/T09:00$/);
  change(when(),"");
  enter();
  await tick();
  assert.ok(button(review?"Review schedule":"Schedule SMS").disabled);
  assert.equal(posts.length,0);
  change(when(),"2035-04-16T10:20");
  if(inbox) {
    props.id="+12025550102";
    assert.equal(find("textarea").value,"");
    assert.ok(button("Send later"));
    props.id=phone;
  }
  button(inbox?"Private note":"Note").onClick();
  assert.ok(!screen().some(n=>n.type===SmsSchedule));
  button(inbox?"Reply":"SMS").onClick();
  if(inbox) change(find("select"),"whatsapp");
  else button("WhatsApp").onClick();
  assert.ok(!screen().some(n=>n.type===SmsSchedule));
  if(inbox) change(find("select"),"sms");
  else button("SMS").onClick();
  assert.equal(when().value,"2035-04-16T10:20");
  assert.equal(find("textarea").value,"Fixture text");
  button(review?"Review schedule":"Schedule SMS").onClick();
  if(review) {
    const modal=find(CustomerTextReview);
    assert.equal(posts.length,0);
    assert.match(modal.scheduledFor,/Apr 16, 2035/);
    assert.equal(modal.attachments,1);
    await modal.onSend("Reviewed text");
  }
  await tick();
  assert.equal(when().value,"2035-04-16T10:20");
  assert.equal(find("textarea").value,"Fixture text");
  if(review) await find(CustomerTextReview).onSend("Reviewed text");
  else enter();
  await tick();
  assert.equal(posts.length,2);
  assert.deepEqual(posts[0],posts[1]);
  assert.equal(posts[1].body,review?"Reviewed text":"Fixture text");
  assert.equal(posts[1].phone,phone);
  assert.equal(posts[1].sendAt,"2035-04-16T10:20");
  assert.deepEqual(posts[1].mediaUrls,[media]);
  if(review) assert.ok(posts[1].wordingReviewed);
  assert.equal(find("textarea").value,"");
  assert.ok(button("Send later"));
  find("button",p=>p.children[0]==="Scheduled texts").onClick();
  await tick();
  assert.equal(find("a",p=>p.href===media).href,media);
  await button("Cancel send").onClick();
  assert.deepEqual(queue,[]);
  assert.deepEqual(unexpected,[]);
  console.log("PASS",inbox?"Inbox":review?"Text review":"Text tools","schedule, channel isolation, retry, attachment, cancellation and no immediate send");
}

(async()=>{
  await test(true,false);
  await test(false,false);
  await test(false,true);
  const markup=renderToStaticMarkup(React.createElement(InboxComposer,{
    channel:"email",id:"mail",contact:"Fixture",manageToken:"fixture",sender:"Test",preferred:"sms",onSent:()=>{},
  }));
  assert.doesNotMatch(markup,/Send later|Schedule SMS/);
  assert.match(markup,/Send email/);
  console.log("PASS email unchanged");
})().catch(e=>{console.error(e);process.exitCode=1;});
