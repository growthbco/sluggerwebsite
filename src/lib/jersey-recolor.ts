// One color separation for both browser previews and clean production masters.
// Match the original palette once, then apply all substitutions simultaneously.
type RGB = [number,number,number];
function rgb(hex:string):RGB {
  if(!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error("Use a six-digit hex color.");
  const n=parseInt(hex.slice(1),16);
  return [n>>16,(n>>8)&255,n&255];
}
function tone(r:number,g:number,b:number) {
  return (r*3+g*4+b+4)>>3;
}
function hue(r:number,g:number,b:number,hi:number,range:number) {
  if (!range) return 0;
  const v=hi===r ? (g-b)/range : hi===g ? 2+(b-r)/range : 4+(r-g)/range;
  return v<0 ? 360+60*v : 60*v;
}
function describe(hex:string) {
  const [r,g,b]=rgb(hex), peak=Math.max(r,g,b), spread=peak-Math.min(r,g,b);
  return {h:hue(r,g,b,peak,spread), s:spread/(peak||1), t:tone(r,g,b),
    gray:spread<=10 || spread<peak*.105};
}
const unit=(v:number)=>Math.min(1,Math.max(0,v));

// External neutral pixels belong to the studio background (including the
// tiled watermarks and drop shadows). Enclosed white lettering is editable.
function exterior(data:Uint8ClampedArray,w:number,h:number) {
  const n=w*h, mask=new Uint8Array(n), stack=new Int32Array(n);
  for(let i=0;i<n;i++){
    const k=4*i, r=data[k], g=data[k+1], b=data[k+2], lo=Math.min(r,g,b);
    if(data[k+3]<10 || (lo>=168 && Math.max(r,g,b)-lo<15)) mask[i]=1;
  }
  let at=0;
  const push=(i:number)=>{if(mask[i]===1){mask[i]=2;stack[at++]=i;}};
  for(let x=0;x<w;x++){push(x);push(n-1-x);}
  for(let y=0;y<n;y+=w){push(y);push(y+w-1);}
  while(at){
    const i=stack[--at], x=i%w;
    if(x) push(i-1);
    if(x<w-1) push(i+1);
    if(i>=w) push(i-w);
    if(i<n-w) push(i+w);
  }
  return mask;
}

// A woven size tag contains closely spaced, high-contrast barcode strokes.
// Only shield a small, dense black-and-white rectangle near the lower hem.
function protectTag(data:Uint8ClampedArray,w:number,h:number,mask:Uint8Array) {
  if(w<500 || h<300) return;
  const start=Math.floor(w*.1), end=Math.floor(w*.49);
  let top=h, bottom=0;
  const lefts:number[]=[],rights:number[]=[];
  for(let y=Math.floor(h*.67);y<h*.96;y++){
    let a=w,b=0, flips=0, last=0;
    for(let x=start;x<end;x++){
      const i=y*w+x,k=4*i;
      if(mask[i]===2) {last=0;continue;}
      const lo=Math.min(data[k],data[k+1],data[k+2]),hi=Math.max(data[k],data[k+1],data[k+2]);
      const v=hi<=48 ? -1 : lo>=175 && hi-lo<24 ? 1 : 0;
      if(v===1){a=Math.min(a,x);b=x;}
      if(v && v===-last) flips++;
      if(v)last=v;
    }
    if(flips<10 || b-a<w*.022 || b-a>w*.14) continue;
    lefts.push(a);rights.push(b);top=Math.min(y,top);bottom=y;
  }
  if(lefts.length<6 || bottom-top>h*.09) return;
  // Ignore isolated white highlights at the edge of the garment.
  const left=lefts.sort((a,b)=>a-b)[Math.floor(lefts.length*.2)];
  const right=rights.sort((a,b)=>b-a)[Math.floor(rights.length*.2)];
  if(right-left>w*.14 || right-left<w*.022) return;
  // Extend to the outline, stopping at rows with no white ink.
  const edge=(y:number)=>{
    for(let x=left;x<=right;x++){
      const i=(y*w+x)*4;
      if(mask[y*w+x]!==2 && Math.min(data[i],data[i+1],data[i+2])>=150)return true;
    }
    return false;
  };
  while(top>h*.65 && edge(top-1)) top--;
  while(bottom<h-1 && edge(bottom+1)) bottom++;
  if(bottom-top>h*.09) return;
  for(let y=top-1;y<=bottom+1;y++) mask.fill(2,y*w+left-2,y*w+right+3);
}

// Hue separates ink from fabric even in folds. Use brightness and saturation
// as tie breakers for similar hues and the primary criteria for neutrals.
function identify(palette:ReturnType<typeof describe>[], r:number,g:number,b:number) {
  const hi=Math.max(r,g,b), d=hi-Math.min(r,g,b), t=tone(r,g,b);
  const h=hue(r,g,b,hi,d), s=d/(hi||1);
  let best=Infinity, slot=0, weight=0;
  for(let j=0;j<palette.length;j++){
    const c=palette[j], dt=Math.abs(c.t-t);
    let confidence=0, distance=0;
    if(c.gray){
      const limit=c.t<61 ? unit((139-t)/50) : c.t>200 ? unit((t-156)/53) : unit((108-dt)/46);
      confidence=limit*unit((Math.max(14,hi*.22)-d)/Math.max(6,hi*.115));
      distance=dt*.7+Math.min(1,d/Math.max(14,hi*.26))*48;
    }else{
      const gap=Math.abs(h-c.h), dh=Math.min(gap,360-gap);
      confidence=unit((44-dh)/21)*unit((d-2)/Math.max(5,hi*.095))*unit((s-.055)/.1);
      distance=dh+dt*.2+Math.abs(c.s-s)*16;
    }
    const cost=distance+(1-confidence)*35;
    if(confidence>0 && cost<best){best=cost;slot=j+1;weight=confidence;}
  }
  return (slot<<8) | Math.round(255*weight);
}

function shades(color:string,mid:number) {
  const channels=rgb(color), curve=new Uint8ClampedArray(256*3);
  const brightest=Math.max(...channels);
  // Leave room for highlights on light replacements and weave on dark ones.
  const headroom=mid<150 && brightest>220 ? 1-0.105*(brightest-220)/35 : 1;
  for(let t=0;t<=255;t++){
    const shadow=Math.pow(Math.min(1,t/mid),mid<70?.57:.88);
    // Near-white letters have only a few levels above the median. Stretching
    // that tiny interval to pure white would turn the weave into speckles.
    const shine=Math.max(0,t-mid)/Math.max(100,256-mid);
    for(let j=0;j<3;j++){
      const ink=channels[j]*headroom;
      curve[t*3+j]=ink*shadow+(255-ink)*shine*(mid<75?1.22:.96);
    }
  }
  return curve;
}

export function separateJersey(data:Uint8ClampedArray,width:number,height:number,source:string[]) {
  const n=width*height;
  if(!Number.isSafeInteger(n)||n<=0||n*4!==data.length || source.length>6) throw new Error("Invalid source artwork.");
  const palette=source.map(describe), ids=new Uint8Array(n), strength=new Uint8Array(n);
  const totals=source.map(()=>0), bins=source.map(()=>new Uint32Array(256));
  const mask=exterior(data,width,height);
  protectTag(data,width,height,mask);
  const lookup=new Int16Array(1<<18).fill(-1);
  for(let i=0;i<n;i++){
    if(mask[i]===2) continue;
    const k=i*4,r=data[k],g=data[k+1],b=data[k+2];
    const code=((r>>2)<<12)|((g>>2)<<6)|(b>>2);
    // Quantized centers, independent of where the pixel first appears.
    const match=lookup[code]<0 ? (lookup[code]=identify(palette,(r&252)|2,(g&252)|2,(b&252)|2)) : lookup[code];
    const id=match>>8;
    if(!id) continue;
    ids[i]=id;
    strength[i]=match&255;
    if(strength[i]>=170){bins[id-1][tone(r,g,b)]++;totals[id-1]++;}
  }
  const medians=bins.map((hist,j)=>{
    let sum=0;
    for(let t=0;t<256;t++){
      sum+=hist[t];
      if(sum>totals[j]*.5) return Math.max(4,t);
    }
    return palette[j].t || 1;
  });
  const render=(out:Uint8ClampedArray,target:string[])=>{
    if(target.length!==source.length || out.length!==data.length) throw new Error("Check the color pairs.");
    const maps=target.map((hex,i)=>hex.toUpperCase()===source[i].toUpperCase() ? null : shades(hex,medians[i]));
    out.set(data);
    if(!maps.some(Boolean)) return;
    for(let i=0;i<n;i++){
      const map=maps[ids[i]-1];
      if(!map)continue;
      const k=i*4, pos=3*tone(data[k],data[k+1],data[k+2]), amount=strength[i]/255;
      for(let j=0;j<3;j++)out[k+j]=data[k+j]+(map[pos+j]-data[k+j])*amount;
    }
  };
  return {render,totals};
}

// Server path. Always start from the original, never a previously edited PNG.
export function recolorPixels(data:Uint8ClampedArray,width:number,height:number,source:string[],target:string[]) {
  if(source.length===target.length && source.every((hex,j)=>hex===target[j])) return;
  separateJersey(data.slice(),width,height,source).render(data,target);
}

export function minimumJerseyPixels(width:number,height:number) {
  return Math.max(2, Math.floor(width*height*.00004));
}
