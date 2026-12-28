"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { drawProof, proofArtwork, proofFile } from "@/lib/slugger-proof-canvas";
import { type ProofSpec, formatNumber, proofColorName, standardSwatches, swatchName, validProofColors, MAX_PROOF_COLORS } from "@/lib/slugger-proof";
import css from "./slugger-proof.module.css";

function Icon({ kind }: { kind: "zoom" | "save" | "remove" | "plus" }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
    {kind === "zoom" && <><circle cx="10" cy="10" r="7" /><path d="m15.5 15.5 6 6M7 10h6m-3-3v6"/></>}
    {kind === "save" && <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>}
    {kind === "remove" && <path d="m6 6 12 12M6 18 18 6"/>}
    {kind === "plus" && <path d="M12 5v14M5 12h14"/>}
  </svg>;
}

type SheetProps = {image: string; spec: ProofSpec};
function Sheet({image, spec, canvas, notify, invalid, onPick}: SheetProps & {
  onPick?: (hex:string|null)=>void;
  invalid?:boolean; canvas: RefObject<HTMLCanvasElement | null>; notify?: (ready:boolean)=>void;
}) {
  const popup = useRef<HTMLDialogElement>(null);
  const enlarged = useRef<HTMLCanvasElement>(null);
  const [art,setArt] = useState<{src:string; assets:Awaited<ReturnType<typeof proofArtwork>>}>();
  const [missing,setMissing] = useState<number[]>([]);
  const [saving,setSaving] = useState(false);
  const [issue,setIssue] = useState("");
  const [retry,setRetry] = useState(0);
  const [drawn,setDrawn] = useState("");
  const fingerprint = JSON.stringify(spec);
  const ready = !!art && art.src === image && drawn === fingerprint && !issue;
  useEffect(() => {
    let current = true;
    proofArtwork(image).then(assets => {
      if (current) {setIssue("");setArt({src:image, assets});}
    }).catch(() => { if(current) setIssue("Couldn’t load the artwork. Please try again."); });
    return () => { current = false; };
  }, [image,retry]);
  useEffect(() => {
    if (!art || art.src !== image) return;
    const frame = requestAnimationFrame(() => {
      if (!canvas.current) return;
      try {
        setMissing(drawProof(canvas.current, art.assets, JSON.parse(fingerprint)));
        canvas.current.dataset.rendered = fingerprint;
        setDrawn(fingerprint);
      } catch { setIssue("Couldn’t draw this proof. Please try again."); }
    });
    return () => cancelAnimationFrame(frame);
  }, [art,image,canvas,fingerprint]);
  const readyToSave=ready && missing.length===0 && !onPick;
  useEffect(() => {notify?.(readyToSave);},[notify,readyToSave]);
  const picking=!!onPick;
  useEffect(()=>{
    if(picking) canvas.current?.scrollIntoView({block:"nearest"});
  },[picking,canvas]);

  function expand() {
    const source = canvas.current;
    const copy = enlarged.current;
    if (!source || !copy || !ready) return;
    copy.width=source.width;
    copy.height=source.height;
    copy.getContext("2d")?.drawImage(source,0,0);
    popup.current?.showModal();
  }
  async function download(){
    if(!readyToSave || !canvas.current || saving || invalid) return;
    setSaving(true);
    try {
      const file=await proofFile(canvas.current,spec);
      const a=document.createElement("a");
      a.href=URL.createObjectURL(file); a.download=file.name;
      a.click();
      window.setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    } catch { setIssue("Couldn’t download the proof. Please try again."); }
    finally { setSaving(false); }
  }
  const description = [spec.team,spec.item,"Option "+formatNumber(spec.option),"Revision "+formatNumber(spec.revision),
    ...spec.colors.map((hex,i)=>proofColorName(spec,i)+" "+hex)].join(", ");
  return <div className={css.art}>
    {onPick && <p role="status" className={css.pickTip}>Tap the original color on the jersey. Aim for a solid area.</p>}
    <button type="button" className={css.preview} disabled={!ready} data-pick={picking} aria-label={picking?"Pick original color on jersey":"Enlarge proof for "+description}
      onClick={e=>{
        if(!onPick) return expand();
        const box=e.currentTarget.getBoundingClientRect();
        try {
          onPick(art?.assets.palette.sample((e.clientX-box.left)/box.width,(e.clientY-box.top)/box.height)??null);
        } catch { setIssue("Couldn’t read this image. Please try again."); }
      }}>
      <canvas width="1536" height="1325" ref={canvas} aria-label={description} role="img"/>
      {!ready && !drawn && <span className={css.loading}>{issue || "Preparing your proof…"}</span>}
    </button>
    {ready && missing.length>0 && <p role="alert" className={css.warning}>No close match for {missing.map(i=>roles[i]).join(", ")} on this jersey. Open that swatch and pick the original color on the jersey.</p>}
    {issue && <div role="alert" className={css.warning}>{issue} <button type="button" onClick={()=>{setRetry(v=>v+1);setIssue("");setDrawn("");}}>Retry</button></div>}
    <div className={css.fileBar}>
      <button disabled={!ready} type="button" onClick={expand}><Icon kind="zoom"/>Enlarge</button>
      <button disabled={!readyToSave || invalid || saving} type="button" onClick={download}><Icon kind="save"/>{saving ? "Preparing PNG…" : "Download proof"}</button>
    </div>
    <dialog aria-label="Full-size proof" className={css.dialog} ref={popup} onClick={e=>{if(e.target===e.currentTarget)popup.current?.close();}}>
      <button type="button" aria-label="Close enlarged proof" onClick={()=>popup.current?.close()}><Icon kind="remove"/></button>
      <canvas role="img" aria-label={description} ref={enlarged}/>
    </dialog>
  </div>;
}

export function CustomerProof({image,spec,notify,approved}: SheetProps & {approved?:boolean; notify?: (ready:boolean)=>void}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  return <div className={css.panel}>
    <Sheet image={image} spec={spec} canvas={canvas} notify={notify}/>
    {spec.colors.length>0 && <div className={css.palette} aria-label="Selected colors">{spec.colors.map((hex,i)=>
      <div key={i}><i style={{backgroundColor:hex}}/><span>{proofColorName(spec,i)}<small>{hex}</small></span></div>)}</div>}
    {!approved && <p className={css.hint}>Check the artwork and colors before approving. Colors can look different on fabric.</p>}
  </div>;
}

type ComposerProps = {image:string; initial:ProofSpec; onSend:(file:File,label:string,spec:ProofSpec)=>Promise<string>; demo?:boolean};
const roles = ["Primary","Secondary","Accent","Accent 2","Accent 3","Accent 4"];
export function StaffProofComposer({ image, initial, onSend, demo=false }: ComposerProps) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [ready,setReady]=useState(false);
  const originals=validProofColors(initial.sourceColors ?? initial.colors);
  const [sources,setSources]=useState(originals);
  const [colors,setColors]=useState(()=>validProofColors(initial.colors));
  const [pick,setPick]=useState<number|null>(null);
  const [compare,setCompare]=useState(false);
  const [manual,setManual]=useState("#FFFFFF");
  const [names,setNames]=useState<string[]>(()=>initial.colorNames ?? colors.map(()=>""));
  const [opened,setOpened]=useState<number|null>(null);
  const [label,setLabel]=useState("");
  const [review,setReview]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [sent,setSent]=useState("");
  const [option,setOption]=useState(String(initial.option));
  const [revision,setRevision]=useState(String(initial.revision));
  const [item,setItem]=useState(initial.item);
  const [sport,setSport]=useState(initial.sport || "Team apparel");
  const locking=useRef(false);
  const editColors=colors.map(hex=>hex.startsWith("#") ? hex : "#"+hex);
  const validated=validProofColors(editColors);
  const duplicate=new Set(sources).size!==sources.length;
  const valid=!duplicate && validated.length===colors.length && !!colors.length && !!item.trim() && !!sport.trim() &&
    !!initial.team.trim() && [option,revision].every(v=>/^\d{1,3}$/.test(v) && Number(v)>0);
  const changed=sources.some((c,i)=>/^#[0-9a-f]{6}$/i.test(editColors[i]) && c!==editColors[i].toUpperCase());
  const spec:ProofSpec={...(changed ? {sourceColors:sources} : {}),...(names.some(n=>n.trim()) ? {colorNames: names.map(n=>n.trim())} : {}),team:initial.team, sport:sport.trim(), item:item.trim(), colors:editColors.map((c,i)=>validProofColors([c])[0] || sources[i]),
    option:Number(option)||1,revision:Number(revision)||1};
  const showOriginal=(compare && changed) || pick!==null;
  const displayed=showOriginal?{...spec, colors:sources, sourceColors:undefined, colorNames:undefined}:spec;
  function startPick(index:number){
    setCompare(false); setPick(index); setError("");setNotice("");
    setManual(sources[index] || "#FFFFFF");
  }
  function picked(hex:string|null){
    if(!hex || pick===null){setError("Choose a color inside the artwork.");return;}
    if(sources.some((v,i)=>i!==pick && v===hex)){setError("That color already has a swatch. Edit it directly.");return;}
    const index=pick;
    const next=[...sources]; next[index]=hex;
    setSources(next);
    if(index===colors.length){
      setColors([...colors,hex]);setNames([...names,""]);
    }
    setPick(null);setOpened(index);setError("");
  }
  const defaultLabel= ("Option "+formatNumber(spec.option)+" · "+spec.item+" · R"+formatNumber(spec.revision)).slice(0,60);
  const finalLabel=label.trim() || defaultLabel;
  const key=JSON.stringify([spec,finalLabel]);
  function update(index:number,color:string) {
    setCompare(false);
    if(editColors[index].toUpperCase() !== color.toUpperCase()) setNames(prev=>prev.map((name,i)=>i===index?"":name));
    setColors(prev=>prev.map((hex,i)=>i===index?color.toUpperCase():hex));
    setNotice(""); setError("");
  }
  async function send() {
    if(!review || !valid || showOriginal || !canvas.current || !ready || locking.current || key===sent ||
      canvas.current.dataset.rendered!==JSON.stringify(spec)) return;
    locking.current=true; setBusy(true); setError(""); setNotice("");
    try {
      const file=await proofFile(canvas.current,spec);
      const result=await onSend(file,finalLabel,spec);
      setSent(key);setReview(false);setNotice(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t send this proof. Try again.");
    } finally {locking.current=false;setBusy(false);}
  }
  return <div className={css.staffWrap}><div className={css.panel} data-staff>
    <Sheet image={image} spec={displayed} canvas={canvas} notify={setReady} invalid={!valid || showOriginal}
      onPick={pick!==null ? picked : undefined}/>

    <div className={css.controls}>
    {pick!==null ? <>
      <h3>Pick the original color</h3>
      <p className={css.hint}>Tap the jersey, or choose a source color below. Then select its replacement.</p>
      <label className={css.match}>Original color<input type="color" value={manual} onChange={e=>setManual(e.target.value.toUpperCase())}/></label>
      <div className={css.row}>
        <button type="button" className={css.back} onClick={()=>{setPick(null);setError("");}}>Cancel</button>
        <button type="button" className={css.action} onClick={()=>picked(manual)}>Use {manual}</button>
      </div>
    </> : review ? <>
      <h3>Review before sending</h3>
      <p className={css.summary}>{initial.team} &nbsp;·&nbsp; {finalLabel}</p>
      <div className={css.palette}>{validated.map((c,i)=><div key={i}><i style={{backgroundColor:c}}/><span>{proofColorName(spec,i)}<small>{c}</small></span></div>)}</div>
      <p className={css.hint}>{demo ? "This simulates a send on this device. No one will be contacted." : "The customer will receive a link to review this proof. Existing options stay available."}</p>
      <div className={css.row}>
        <button className={css.back} type="button" disabled={busy} onClick={()=>{setReview(false);setError("");}}>Back to edit</button>
        <button className={css.action} type="button" disabled={!ready || busy || !valid} onClick={send}>{busy?"Preparing…":demo?"Simulate send":"Send to customer"}</button>
      </div>
    </> : <>
      <div className={css.row}><h3>Jersey colors</h3><button className={css.reset} type="button" onClick={()=>{setSources(originals);setColors(originals);setNames(originals.map(()=>""));setOpened(null);setNotice("");setError("");setCompare(false);}}>Reset colors</button></div>
      <p className={css.hint}>Choose a swatch to change matching areas on the front and back. Check logos and lettering before sending.</p>
      {changed && <button type="button" aria-pressed={compare} className={css.compare} onClick={()=>setCompare(v=>!v)}>{compare?"Show edited jersey":"Compare with original"}</button>}
      <div className={css.editors}>
        {colors.map((hex,i)=>{
          const isValid=!!validProofColors([editColors[i]])[0];
          return <div key={i}>
            <div className={css.colorRow}>
              <button type="button" style={{backgroundColor:spec.colors[i]}} aria-label={"Choose "+roles[i]+" color"} title="Choose a color" aria-expanded={opened===i} className={css.chip} onClick={()=>setOpened(opened===i?null:i)} />
              <button type="button" className={css.picker} onClick={()=>setOpened(opened===i?null:i)}><small>{roles[i]}</small>{isValid?proofColorName(spec,i):"Enter hex"}</button>
              <input className={css.hex} aria-label={roles[i]+" hex"} value={hex} maxLength={7} spellCheck="false" autoComplete="off" aria-invalid={!isValid} onChange={e=>update(i,e.target.value.trim())} onBlur={()=>{if(isValid)update(i,spec.colors[i]);}}/>
              <button type="button" disabled={colors.length<2} aria-label={"Remove "+roles[i]} className={css.remove} onClick={()=>{setCompare(false);setSources(sources.filter((_,n)=>n!==i));setColors(colors.filter((_,n)=>n!==i));setNames(names.filter((_,n)=>n!==i)); setOpened(null);setNotice("");}}><Icon kind="remove"/></button>
            </div>
            {opened===i && <div className={css.tray}>
              <div>{Object.entries(standardSwatches).map(([code,name])=><button key={code} type="button" title={name+" "+code} aria-label={name} aria-pressed={code===spec.colors[i]} style={{backgroundColor:code}} onClick={()=>{update(i,code);setOpened(null);}}/>)}</div>
              <label className={css.nameField}>Color name on proof
                <input type="text" aria-label={roles[i]+" color name"} maxLength={20} value={names[i] ?? ""} placeholder={swatchName(spec.colors[i])}
                  onChange={e=>{setNames(names.map((name,n)=>n===i?e.target.value:name));setNotice("");}}/>
              </label>
              <label>Custom color<input type="color" value={spec.colors[i]} onChange={e=>update(i,e.target.value)}/></label>
              <div className={css.sourceRow}><i style={{background:sources[i]}}/>Original {sources[i]}<button type="button" onClick={()=>startPick(i)}>Pick on jersey</button></div>
            </div>}
          </div>;
        })}
      </div>
      {colors.length<MAX_PROOF_COLORS && <button type="button" className={css.add} onClick={()=>startPick(colors.length)}><Icon kind="plus"/>Add color</button>}
      <details className={css.details}><summary>Proof details</summary>
        <label>Collection<input type="text" maxLength={60} value={sport} onChange={e=>setSport(e.target.value)}/></label>
        <label>Product<input type="text" maxLength={60} value={item} onChange={e=>setItem(e.target.value)}/></label>
        <div className={css.row}>
          <label>Option<input type="text" inputMode="numeric" maxLength={3} value={option} onChange={e=>setOption(e.target.value)}/></label>
          <label>Revision<input type="text" inputMode="numeric" maxLength={3} value={revision} onChange={e=>setRevision(e.target.value)}/></label>
        </div>
      </details>
      <label className={css.label}>Customer label<input type="text" placeholder={defaultLabel} maxLength={60} value={label} onChange={e=>{setLabel(e.target.value);setNotice("");}}/></label>
      {!valid && <p className={css.warning}>{duplicate?"Each original color needs its own swatch. Remove duplicates.":!colors.length?"Choose the first proof color.":validated.length!==colors.length?"Use six hex digits for each color, for example #D4AF37.":"Check the collection, product, option and revision."}</p>}
      <button type="button" className={css.action} disabled={!ready || busy || !valid || showOriginal || key===sent} onClick={()=>{if(canvas.current?.dataset.rendered!==JSON.stringify(spec))return;setReview(true);setError("");setNotice("");}}>{key===sent?(demo?"Simulation complete":"Proof saved"):"Review before sending"}</button>
    </>}
    {notice && <p role="status" className={css.notice}>{notice}</p>}
    {error && <p role="alert" className={css.warning}>{error}</p>}
    </div>
  </div></div>;
}
