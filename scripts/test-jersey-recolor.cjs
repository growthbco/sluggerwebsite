// node --require tsx/cjs scripts/test-jersey-recolor.cjs
// No network or browser. The synthetic scene is sufficient in a standalone checkout.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { recolorPixels, separateJersey } = require("../src/lib/jersey-recolor");

const red = "#CD182A", blue = "#194FC4", gold = "#D4AF37", white = "#FFFFFF";
function recolored(scene, source, target) {
  const output = scene.pixels.slice();
  recolorPixels(output, scene.width, scene.height, [...source], [...target]);
  for (let i = 3; i < output.length; i += 4) {
    if (output[i] !== scene.pixels[i]) assert.fail("An edit changed pixel opacity");
  }
  return output;
}

function synthetic() {
  const width = 144, height = 72, pixels = new Uint8ClampedArray(width * height * 4);
  const scene = { width, height, pixels };
  const offset = (x, y) => 4 * (y * width + x);
  const pixel = (data, x, y) => Array.from(data.subarray(offset(x, y), offset(x, y) + 4));
  function rect(x, y, w, h, rgba) {
    for (let row = y; row < y+h; row++) {
      for (let col = x; col < x+w; col++) pixels.set(rgba, offset(col, row));
    }
  }
  rect(0, 0, width, height, [255, 255, 255, 255]);
  rect(0, 12, width, 6, [238, 238, 238, 255]); // watermark crosses the gap
  rect(8, 8, 58, 56, [205, 24, 42, 255]);
  rect(8, 50, 58, 14, [136, 16, 28, 255]); // fold in red fabric
  rect(78, 8, 58, 56, [25, 79, 196, 255]);
  rect(28, 21, 14, 19, [255, 255, 255, 255]); // enclosed lettering
  rect(114, 27, 10, 20, [255, 255, 255, 255]);
  rect(128, 40, 8, 10, [25, 79, 196, 121]);
  rect(0, 0, 4, 4, [205, 24, 42, 0]);
  const palette = [red, blue, white];
  assert(recolored(scene, palette, palette).every((v,i) => v === pixels[i]), "An unchanged palette must be a pixel-exact no-op");

  const swap = recolored(scene, palette, [blue, red, white]);
  const front = pixel(swap, 16, 30), back = pixel(swap, 95, 30);
  assert(front[2] > front[0] + 45 && back[0] > back[2] + 45, "Swap from the original palette, never the prior replacement");
  assert(front[2] > pixel(swap, 16, 56)[2] + 5, "Fabric shading was lost");
  assert.deepEqual(pixel(swap, 34, 30), pixel(pixels, 34, 30), "Unedited lettering changed");

  const letters = recolored(scene, palette, [red, blue, gold]);
  for (const x of [34, 118]) {
    const [r, g, b] = pixel(letters, x, 30);
    assert(r > b + 40 && g > b + 20, "An enclosed white number should turn gold");
  }
  for (const [x,y] of [[70,14],[70,35],[4,50]]) {
    assert.deepEqual(pixel(letters,x,y), pixel(pixels,x,y), "A background or watermark pixel changed");
  }

  // Exercise black-to-color even when the real Comets file isn't available.
  rect(8, 8, 58, 56, [17, 17, 17, 255]);
  rect(8, 40, 58, 16, [32, 32, 32, 255]);
  rect(28, 21, 14, 19, [212, 175, 55, 255]);
  const fromBlack = recolored(scene, ["#111111",gold], [red,gold]);
  const [r,g,b] = pixel(fromBlack, 18, 30);
  assert(r > Math.max(g,b) + 45, "Black body fabric didn't recolor");
  assert.deepEqual(pixel(fromBlack, 34, 30), pixel(pixels, 34, 30), "Gold trim should remain gold");
  console.log("PASS no-op, opacity, swaps, black fabric, shading, lettering and background isolation");
}

// Only sample solid interiors, leaving antialiased boundaries free to blend.
function core(hawks, r, g, b, x, y) {
  if (hawks) {
    if (r < 45 && b > r+21 && g > r && b > g+16) return 0;
    if (g > 195 && r < 170 && b > 140 && b < 225 && g > r+40 && g > b+20) return 1;
    const letters = (x > .165 && x < .335 && y > .19 && y < .41) ||
      (x > .67 && x < .83 && y > .16 && y < .52);
    if (letters && Math.min(r,g,b) > 237 && Math.max(r,g,b)-Math.min(r,g,b) < 8) return 2;
  } else {
    if (r >= 8 && r <= 46 && Math.max(r,g,b)-Math.min(r,g,b) < 6) return 0;
    if (r > 179 && g > 125 && b < 100 && r > g+25 && g > b+60) return 1;
  }
  return -1;
}

async function sample(name, file, palette) {
  const src = path.resolve(__dirname, "../../../../output", file);
  if (!fs.existsSync(src)) return console.log("SKIP optional local sample", name);
  const { data, info: {width, height} } = await require("sharp")(src).ensureAlpha().raw().toBuffer({ resolveWithObject:true });
  const pixels = new Uint8ClampedArray(data);
  const cached = separateJersey(pixels, width, height, palette);
  const preview = pixels.slice();
  for (const [slot, code] of palette.entries()) {
    const target = palette.slice();
    target[slot] = red;
    const out = recolored({width,height,pixels}, palette, target);
    cached.render(preview, target);
    assert(Buffer.from(preview.buffer).equals(Buffer.from(out.buffer)), name+" cached preview diverged from the clean render");
    const halves = ["front", "back"].map(side => ({side, matched:0, changed:0, other:0, spill:0}));
    for (let i = 0; i < pixels.length; i += 4) {
      const x = (i/4 % width)/width, y = Math.floor(i/4/width)/height;
      const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
      const shift = Math.max(Math.abs(out[i]-r), Math.abs(out[i+1]-g), Math.abs(out[i+2]-b));
      if (y > .58 && (x < .085 || x > .915 || (x > .482 && x < .518)) && shift > 0) {
        assert.fail(name+" changed the backdrop below the sleeves when editing "+code);
      }
      const inTag = name==="Comets" ? (x>.329 && x<.395 && y>.806 && y<.84)
        : (x>.342 && x<.405 && y>.835 && y<.861);
      if (inTag && shift > 0) assert.fail(name+" size tag changed at "+(i/4%width)+","+Math.floor(i/4/width));
      const idx = core(name === "Hawks", r,g,b,x,y);
      if (idx < 0) continue;
      const stat = halves[Number(x >= .5)];
      if (idx === slot) {
        stat.matched++;
        if (out[i] > out[i+1]+28 && out[i] > out[i+2]+28 && shift > 25) stat.changed++;
      } else {
        stat.other++;
        if (shift > 20) stat.spill++;
      }
    }
    const summary = halves.map(s => {
      const label = name+" "+code+" "+s.side;
      assert(s.matched > 1000 && s.other > 1000, label+" sample regions missing");
      const hit = s.changed/s.matched, spill = s.spill/s.other;
      assert(hit > .8, label+" changed only "+(100*hit).toFixed(1)+"% of intended pixels");
      assert(spill < .03, label+" bled into "+(100*spill).toFixed(1)+"% of other colors");
      return s.side+" "+(100*hit).toFixed(1)+"%";
    });
    console.log("PASS", name, code, "to red", summary.join(", "));
  }
  cached.render(preview, palette);
  assert(data.equals(Buffer.from(preview.buffer)), name+" reset didn't restore the original");
  assert(data.equals(Buffer.from(pixels.buffer)), name+" cache mutated the source");
}

(async () => {
  synthetic();
  await sample("Hawks", "Slugger-Sunburst-Review/Harbor-Hawks-Sunburst.png", ["#112443","#8AE1C2",white]);
  await sample("Comets", "slugger-storefront/sunburst-high-release/QA-Comets-live.png", ["#111111",gold]);
})().catch(e => { console.error(e); process.exitCode = 1; });
