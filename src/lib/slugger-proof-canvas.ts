import { minimumJerseyPixels, separateJersey } from "./jersey-recolor";
import { formatNumber, proofColorName, type ProofSpec } from "./slugger-proof";

// The same file as the logo in Slugger Proof Studio. Keep this separate from
// the generated design. All customer proof artwork is already watermarked.
const logoPath = "/slugger-logo.png";
function loadImage(src: string) {
  const img = new Image();
  if (/^https?:/i.test(src)) img.crossOrigin = "anonymous";
  img.src = src;
  return img.decode().then(() => img);
}

export async function proofArtwork(image: string) {
  const display = getComputedStyle(document.body).getPropertyValue("--home-display").trim() || "Impact";
  const [logo, art] = await Promise.all([
    loadImage(logoPath), loadImage(image), document.fonts.load('106px ' + display).catch(() => []),
  ]);
  return { logo, art, display, palette: paletteRenderer(art) };
}

// Keep the original render immutable. Cache the color separation per render
// so dragging a swatch only needs a single pass over its existing pixels.
function paletteRenderer(art:HTMLImageElement) {
  const w=art.naturalWidth, h=art.naturalHeight;
  let source:ImageData, output:ImageData, layer:HTMLCanvasElement;
  let mask:ReturnType<typeof separateJersey>, key="", current="";
  function prepare() {
    if (source) return;
    if (w*h > 12_000_000) throw new Error("Artwork too large for live recoloring");
    layer=document.createElement("canvas");
    layer.width=w;layer.height=h;
    const ctx=layer.getContext("2d",{willReadFrequently:true});
    if(!ctx)throw new Error("Missing editor canvas");
    ctx.drawImage(art,0,0);
    source=ctx.getImageData(0,0,w,h);
    output=ctx.createImageData(w,h);
  }
  function sample(x:number,y:number) {
    prepare();
    const drawHeight=Math.max(760,Math.min(2304,Math.round(1536*h/w)));
    const scale=Math.min(1536/w,drawHeight/h);
    const col=Math.floor((x*1536-(1536-w*scale)/2)/scale);
    const row=Math.floor((y*(drawHeight+301)-195-(drawHeight-h*scale)/2)/scale);
    if (col<0 || row<0 || col>=w || row>=h) return null;
    const i=4*(row*w+col);
    if(source.data[i+3]<100)return null;
    return "#"+[0,1,2].map(j=>source.data[i+j].toString(16).padStart(2,"0")).join("").toUpperCase();
  }
  function render(spec:ProofSpec) {
    const from=spec.sourceColors;
    if(!from?.some((hex,i)=>hex!==spec.colors[i])) return {surface:art,missing:[] as number[]};
    prepare();
    const newKey=from.join();
    if(!mask || newKey!==key){
      mask=separateJersey(source.data,w,h,from);
      key=newKey;current="";
    }
    if(current!==spec.colors.join()){
      mask.render(output.data,spec.colors);
      layer.getContext("2d")!.putImageData(output,0,0);
      current=spec.colors.join();
    }
    const missing=mask.totals.flatMap((count,i)=>count<minimumJerseyPixels(w,h) && from[i]!==spec.colors[i] ? [i] : []);
    return {surface:layer,missing};
  }
  return {sample,render};
}

export function drawProof(canvas: HTMLCanvasElement, assets: Awaited<ReturnType<typeof proofArtwork>>, spec: ProofSpec) {
  const { art, logo, display } = assets;
  const w = art.naturalWidth, h = art.naturalHeight;
  if (!w || !h) throw new Error("No artwork");
  // Proof Studio coordinates. Fit the entire image between the gold rules.
  const W = 1536, H = Math.max(760, Math.min(2304, Math.round(W * h / w))), bottom = H + 195;
  const scale = Math.min(2, Math.max(1, w / W));
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round((bottom + 106) * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  ctx.scale(scale, scale);
  ctx.imageSmoothingQuality = "high";
  const ink = "#111214", gold = "#E4BC66", white = "#FFFFFF";
  function poly(color: string, ...points: [number, number][]) {
    ctx!.fillStyle=color; ctx!.beginPath();
    for(const [x,y] of points) ctx!.lineTo(x,y);
    ctx!.closePath(); ctx!.fill();
  }
  function rect(color:string, x:number, y:number, width:number, height:number) {
    ctx!.fillStyle=color; ctx!.fillRect(x,y,width,height);
  }
  function type(s:string, x:number, y:number, size:number, max:number, color:string, tracking=0, face=false, right=false) {
    const c = ctx!;
    c.save();
    c.font = face ? size+'px '+display+', Impact, "Arial Black", sans-serif' : 'bold '+size+'px Arial, sans-serif';
    c.letterSpacing = tracking+'px';
    c.fillStyle=color;
    c.textAlign = right ? "right" : "left";
    c.translate(x,y);
    if(face) c.transform(1,0,-.15,1,0,0);
    c.fillText(s.toUpperCase(),0,0,max);
    c.restore();
  }
  rect(ink,0,0,W,bottom+107);
  for(let i=0;i<1600;i+=14) poly("#1c1d20",[i,0],[i+2,0],[i-93,195],[i-95,195]);
  poly("#090a0b",[0,0],[366,0],[279,195],[0,195]);
  for(let i=0;i<3;i++){
    const x=343+20*i;
    poly(i===0?gold:"#856a38",[x,0],[x+(i?6:13),0],[x-87+(i?6:13),195],[x-87,195]);
  }
  ctx.drawImage(logo,27,24,229,143);
  type(spec.sport || "Team apparel",420,50,23,745,gold,4);
  const name = spec.team.trim().toUpperCase() || "Your team";
  if(name.length>24) {
    const breaks = [...name.matchAll(/\s+/g)].map(m => m.index).sort((a,b)=>Math.abs(a-name.length/2)-Math.abs(b-name.length/2));
    const mid = breaks[0] ?? Math.ceil(name.length/2);
    type(name.slice(0,mid),410,108,54,752,white,1,true);
    type(name.slice(mid).trimStart(),400,168,54,752,white,1,true);
  } else type(name,400,160,108,765,white,1,true);
  poly(gold,[1274,0],[W,0],[W,195],[1187,195]);
  type("Option",1304,50,22,173,ink,4);
  type(formatNumber(spec.option),1290,162,114,174,ink,0,true);
  rect(gold,0,189,W,6);
  rect(white,0,195,W,H);
  const f = Math.min(W/w, H/h);
  const {surface,missing}=assets.palette.render(spec);
  ctx.drawImage(surface, (W-w*f)/2,195+(H-h*f)/2,w*f,h*f);
  rect(gold,0,bottom,W,5);
  const n=spec.colors.length, wide=n>3, end=wide ? 702 : 560;
  for(let i=0;i<n;i++){
    const x=43+i*43, y=bottom+56;
    poly("#9b9b9b",[x,y-20],[x+36,y-20],[x+21,y+17],[x-15,y+17]);
    poly(spec.colors[i],[x+1,y-19],[x+34,y-19],[x+20,y+16],[x-13,y+16]);
  }
  const start=50+n*43;
  type(n ? spec.colors.map((_,i)=>proofColorName(spec,i)).join(" / ") : "Colors pending",start,bottom+49,25,end-start-22,white,1);
  type(spec.colors.join("   "),start,bottom+80,21,end-start-22,"#D3D2CE",1);
  rect("#6f6c65",end,bottom+30,2,50);
  type(spec.item,end+30,bottom+65,23,939-end,white,1);
  type("PROOF  /  R"+formatNumber(spec.revision),1006,bottom+64,20,173,gold,1);
  type("sluggerathletics.com",1504,bottom+64,21,292,white,1,false,true);
  return missing;
}

export async function proofFile(canvas: HTMLCanvasElement, spec: ProofSpec): Promise<File> {
  const stem = ["Slugger",spec.team,"Option",formatNumber(spec.option),"R"+formatNumber(spec.revision)]
    .join("-").replace(/[^a-zA-Z0-9-]+/g,"-");
  // Standard 1536px proofs should download in the user's click. Some mobile
  // and background browsers delay async canvas exports until a long idle.
  // Keep larger files asynchronous to bound the transient base64 allocation.
  if (canvas.width * canvas.height <= 2_500_000) {
    const png = canvas.toDataURL("image/png").split(",")[1];
    if (png) {
      const data = atob(png);
      const bytes = new Uint8Array(data.length);
      for (let i = 0; i < data.length; ++i) bytes[i] = data.charCodeAt(i);
      return new File([bytes],stem+".png",{type:"image/png"});
    }
  }
  return new Promise((resolve,reject) => canvas.toBlob(blob => {
    if (!blob) reject(new Error("Could not prepare the proof. Please try again."));
    else resolve(new File([blob],stem+".png",{type:"image/png"}));
  },"image/png"));
}
