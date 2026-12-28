import css from "@/components/shop-help.module.css";
import type { Metadata } from "next";
import Image from "next/image";
import { readdirSync } from "node:fs";
import path from "node:path";
import {
  ChartTable,
  CheerSizingNotes,
  JacketCharts,
  JERSEYS_ADULT,
  JERSEYS_YOUTH,
  BASKETBALL_ADULT,
  BASKETBALL_YOUTH,
  VOLLEYBALL_GIRLS_ADULT,
  VOLLEYBALL_GIRLS_YOUTH,
  CHEER_SET,
  CHEER_SET_HEADERS,
  HOODIES,
  PantsCharts,
  FLAG_FOOTBALL,
  FITTED_HATS,
  FITTED_HAT_HEADERS,
} from "@/components/size-charts";

export const metadata: Metadata = {
  alternates: { canonical: "/size-guide" },
  title: "Size Guide - Basketball, Jerseys, Cheer, Volleyball & More",
  description:
    "Youth and adult sizing charts for Slugger Athletics basketball uniforms, custom jerseys, cheer uniforms, girls volleyball jerseys, hoodies, and pants.",
};

function getUploadedCharts(): { file: string; title: string }[] {
  try {
    const dir = path.join(process.cwd(), "public", "size-charts");
    return readdirSync(dir)
      .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
      .sort()
      .map((f) => ({ file: `/size-charts/${f}`, title: f.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ") }));
  } catch {
    return [];
  }
}

export default function SizeGuidePage() {
  const uploaded = getUploadedCharts();

  return (
    <div>
      <header className={css.heading}>
        <span className="display text-brand text-sm">Sizing</span>
        <h1 className="display">Size <span>Guide</span></h1>
        <p className="mt-3 text-muted">
          All measurements are in inches. Use the product-specific chart whenever one is listed, and reach out if you want help comparing measurements.
        </p>
        <nav className={css.shortcuts} aria-label="Size chart sections">
          {[
            ["#jerseys", "Jerseys"],
            ["#basketball", "Basketball"],
            ["#flag-football", "Flag Football"],
            ["#girls-volleyball", "Girls' Volleyball"],
            ["#cheer", "Cheer"],
            ["#hoodies", "Hoodies"],
            ["#jackets", "Jackets & Pullovers"],
            ["#hats", "Hats"],
            ["#pants", "Knickers & Long Pants"],
          ].map(([href, label]) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
      </header>
      <div className="shop-paper">
        <div className={css.charts}>
          <div className="space-y-10">
            <section id="jerseys" className="scroll-mt-32">
              <h2 className="display text-2xl text-foreground">Jerseys</h2>
              <div className="mt-4 grid md:grid-cols-2 gap-6">
                <div>
                  <h3 className="display text-sm text-brand mb-2">Adult</h3>
                  <ChartTable headers={["Size", "Width", "Length"]} rows={JERSEYS_ADULT} />
                </div>
                <div>
                  <h3 className="display text-sm text-brand mb-2">Youth</h3>
                  <ChartTable headers={["Size", "Width", "Length"]} rows={JERSEYS_YOUTH} />
                </div>
              </div>
            </section>

            <section id="basketball" className="scroll-mt-32">
              <h2 className="display text-2xl text-foreground">Basketball Uniforms</h2>
              <p className="mt-2 max-w-2xl text-sm text-muted">
                Use this chart for our sleeveless basketball jerseys and uniform tops. Width is measured across the chest 1&quot; below the armhole. Length is measured from the highest shoulder point to the bottom hem.
              </p>
              <div className="mt-5 grid gap-6 md:grid-cols-2">
                <div>
                  <h3 className="display text-sm text-brand mb-2">Youth</h3>
                  <ChartTable headers={["Size", "Width", "Length"]} rows={BASKETBALL_YOUTH} />
                </div>
                <div>
                  <h3 className="display text-sm text-brand mb-2">Adult</h3>
                  <ChartTable headers={["Size", "Width", "Length"]} rows={BASKETBALL_ADULT} />
                </div>
              </div>
            </section>

            <section id="flag-football">
              <h2 className="display text-2xl">Flag Football</h2>
              <p className="mt-2 text-sm text-muted">Sleeveless compression fit. Measure width across the chest one inch below the armhole, and length from the highest point of the shoulder to the hem.</p>
              <div className="mt-4 max-w-2xl">
                <ChartTable headers={["Size", "Width", "Length"]} rows={FLAG_FOOTBALL} />
              </div>
            </section>

            <section id="girls-volleyball" className="scroll-mt-32">
              <h2 className="display text-2xl text-foreground">Girls&apos; Volleyball Jerseys</h2>
              <p className="mt-2 max-w-2xl text-sm text-muted">
                Use these measurements for our girls&apos; volleyball V-neck jerseys. Width and length are measured in inches.
              </p>
              <div className="mt-4 grid md:grid-cols-2 gap-6">
                <div>
                  <h3 className="display text-sm text-brand mb-2">Adult</h3>
                  <ChartTable headers={["Size", "Width", "Length"]} rows={VOLLEYBALL_GIRLS_ADULT} />
                </div>
                <div>
                  <h3 className="display text-sm text-brand mb-2">Youth</h3>
                  <ChartTable headers={["Size", "Width", "Length"]} rows={VOLLEYBALL_GIRLS_YOUTH} />
                </div>
              </div>
            </section>

            <section id="cheer" className="scroll-mt-32">
              <h2 className="display text-2xl text-foreground">Cheer Uniforms</h2>
              <CheerSizingNotes />
              <div className="mt-4">
                <p className="mb-2 text-xs text-muted sm:hidden">Swipe sideways to see all measurements.</p>
                <ChartTable headers={CHEER_SET_HEADERS} rows={CHEER_SET} wide />
              </div>
            </section>

            <section id="hoodies" className="scroll-mt-32">
              <h2 className="display text-2xl text-foreground">Hoodies</h2>
              <div className="mt-4 max-w-md">
                <ChartTable headers={["Size", "Width", "Length"]} rows={HOODIES} />
              </div>
            </section>

            <section id="jackets" className="scroll-mt-32">
              <h2 className="display text-2xl text-foreground">Jackets &amp; Pullovers</h2>
              <JacketCharts />
            </section>

            <section id="hats" className="scroll-mt-32">
              <h2 className="display text-2xl text-foreground">Fitted Hats</h2>
              <div className="mt-4 max-w-md">
                <ChartTable headers={FITTED_HAT_HEADERS} rows={FITTED_HATS} />
                <p className="mt-2 text-sm text-muted">Snapbacks are one-size adjustable.</p>
              </div>
            </section>

            <section id="pants" className="scroll-mt-32">
              <h2 className="display text-2xl text-foreground">Knickers</h2>
              <PantsCharts cut="knickers" />
              <h2 id="long-pants" className="display text-2xl text-foreground mt-8 scroll-mt-32">Long pants (open bottom)</h2>
              <PantsCharts cut="long_pants" />
            </section>

            {uploaded.length > 0 && (
              <section>
                <h2 className="display text-2xl text-foreground">More Charts</h2>
                <div className="mt-4 space-y-8">
                  {uploaded.map((c) => (
                    <figure key={c.file}>
                      <div className="relative bg-white border border-line p-2">
                        <Image src={c.file} alt={`${c.title} size chart`} width={1200} height={800} className="w-full h-auto" unoptimized />
                      </div>
                    </figure>
                  ))}
                </div>
              </section>
            )}
          </div>

          <p className="mt-12 text-sm text-muted">
            Need help choosing? Email <a href="mailto:apparel@sluggerathletics.com" className="text-brand hover:underline">apparel@sluggerathletics.com</a> or call <a href="tel:+13524147270" className="text-brand hover:underline">352-414-7270</a>.
          </p>
        </div>
      </div>
    </div>
  );
}
