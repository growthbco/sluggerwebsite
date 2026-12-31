// Shared size-chart tables, used by /size-guide and embedded in team stores.
// Measurements from Slugger Athletics' official size charts (inches).

export const JERSEYS_ADULT = [
  ["AS", "22", "28.5"], ["AM", "23", "29.5"], ["AL", "24", "30.5"], ["AXL", "25", "31.5"],
  ["A2XL", "26", "32.5"], ["A3XL", "27", "33.5"], ["A4XL", "28", "34.5"], ["A5XL", "29", "35.5"],
];
export const JERSEYS_YOUTH = [
  ["YS", "18.5", "24"], ["YM", "19", "24.5"], ["YL", "19.5", "25"], ["YXL", "20", "25.5"],
];
// Basketball uniform-top measurements. These use a different sleeveless cut
// from the relaxed all-sport jersey above.
export const BASKETBALL_ADULT = [
  ["AXS", "21", "28"], ["AS", "22", "29"], ["AM", "23", "30"],
  ["AL", "24", "31"], ["AXL", "25", "32"], ["2XL", "26", "33"],
];
export const BASKETBALL_YOUTH = [
  ["YS", "17", "24"], ["YM", "18", "25"], ["YL", "19", "26"], ["YXL", "20", "27"],
];
// Girls' volleyball V-neck jerseys use their own fitted block. Keep this
// separate from the relaxed-fit all-sport jersey chart above.
export const VOLLEYBALL_GIRLS_ADULT = [
  ["AXS", "18.5", "26"], ["S", "19.5", "27"], ["M", "20.5", "28"],
  ["L", "21.5", "29"], ["XL", "22.5", "30"], ["2XL", "23.5", "31"],
];
export const VOLLEYBALL_GIRLS_YOUTH = [
  ["YXS", "13.5", "21"], ["YS", "14.5", "22"], ["YM", "15.5", "23"],
  ["YL", "16.5", "24"], ["YXL", "17.5", "25"],
];
export const HOODIES = [
  ["S", "23", "29"], ["M", "24.5", "30"], ["L", "26", "32"], ["XL", "27.5", "33"],
  ["2XL", "29", "35"], ["3XL", "31.5", "36"], ["4XL", "33", "37"], ["5XL", "34", "38"],
];
// Keep the interim youth hoodie guide independent of jersey sizing pending supplier confirmation.
const HOODIES_YOUTH = [
  ["YS", "18.5", "24"], ["YM", "19", "24.5"], ["YL", "19.5", "25"], ["YXL", "20", "25.5"],
];
// Slugger's published adult Zip-Up & Rain Jackets chart (November 2026).
// The factory confirmed HOODIES for hoodies only. Do not present it as confirmed quarter-zip sizing.
const FULL_ZIP_JACKETS = [
  ["AS", "23", "29.5"], ["AM", "24", "30.5"], ["AL", "25", "31.5"], ["AXL", "26", "32.5"],
  ["A2XL", "27", "33.5"], ["A3XL", "28", "34.5"], ["A4XL", "29", "35.5"], ["A5XL", "30", "36.5"],
];
// Size, relaxed waist, hip, knicker inseam, proposed open-bottom inseam (inches).
// The number in parentheses is a youth clothing size, not an age.
const PANTS_YOUTH = [
  ["XXS (3T–4T)", "19.5", "25", "11.75", "20"],
  ["XS (4–5)", "21.5", "27.5", "15", "22.5"],
  ["S (6–8)", "23.5", "29.5", "17", "24"],
  ["M (10–12)", "26.5", "32", "19", "25.5"],
  ["L (14–16)", "29.5", "36", "21", "27"],
  ["XL (18–20)", "32", "38", "23", "28"],
];
const PANTS_ADULT = [
  ["S", "29.5", "34.75", "23", "31"],
  ["M", "33.5", "39", "23.5", "32"],
  ["L", "37.5", "43", "24", "33"],
  ["XL", "41.5", "46.5", "24.75", "34"],
  ["2XL", "45.5", "50", "25.5", "35"],
];

// Fitted hats: hat-size ranges for the two cap brands we use. We match the
// brand to the team's design, so both are listed.
export const FITTED_HATS = [
  ["XS", '6 1/2" - 6 7/8"', '6 3/8" - 6 7/8"'],
  ["S/M", '7" - 7 3/8"', '6 7/8" - 7 1/4"'],
  ["L/XL", '7 3/8" - 7 7/8"', '7 3/8" - 8"'],
  ["XXL", '7 7/8" - 8 1/4"', "-"],
];
export const FITTED_HAT_HEADERS = ["Size", "Cap America", "Pacific Headwear"];

// Flag football = SLEEVELESS COMPRESSION uniform. Width = across the chest 1"
// below the armhole; length = highest point of shoulder to hem (inches).
export const FLAG_FOOTBALL = [
  ["Youth XS", "12", "20"], ["Youth S", "13", "21"], ["Youth M", "14", "22"],
  ["Youth L", "15", "23"], ["Youth XL", "16", "24"],
  ["XS", "17", "25"], ["S", "18", "26"], ["M", "19", "27"], ["L", "20", "28"],
  ["XL", "21", "29"], ["2XL", "22", "30"], ["3XL", "23", "31"],
];

// Supplier finished-item measurements in inches. The waist range
// belongs to the skirt/bottom, while chest and sleeve measurements belong to
// the top. Row labels mirror CHEER_SIZES in order-items.ts.
export const CHEER_SET_HEADERS = [
  "Size",
  "Garment length",
  "Chest",
  "Skirt waist",
  "Sleeve length",
  "Sock thigh circumference",
  "Sock length",
];
export const CHEER_SET = [
  ["6", '18"', '22.5"', '20.5-27.5"', '14.5"', '7.1-18.9"', '15.7"'],
  ["8", '20"', '24.5"', '22-29"', '15.5"', '7.1-18.9"', '15.7"'],
  ["10", '22"', '26.5"', '23.5-30.5"', '17"', '7.1-18.9"', '18.9"'],
  ["12", '23.5"', '28.5"', '25-32"', '18.5"', '7.1-18.9"', '18.9"'],
  ["14", '25.5"', '30.5"', '27-33.5"', '19.5"', '7.1-18.9"', '18.9"'],
  ["16", '27.5"', '32.5"', '28.5-35"', '21"', '7.1-18.9"', '18.9"'],
];

export function ChartTable({ headers, rows, wide = false }: { headers: string[]; rows: string[][]; wide?: boolean }) {
  return (
    <div className="overflow-x-auto border border-line">
      <table className={`w-full text-left text-sm ${wide ? "min-w-[1050px]" : ""}`}>
        <thead>
          <tr className="bg-brand text-on-brand display">
            {headers.map((h) => (
              <th key={h} className="px-4 py-2.5 font-normal">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r[0]} className={i % 2 ? "bg-steel" : "bg-ink"}>
              {r.map((cell, j) => (
                <td key={j} className={`px-4 py-2.5 ${j === 0 ? "display text-foreground" : "text-muted"} ${wide ? "whitespace-nowrap" : ""}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CheerSizingNotes() {
  return (
    <div className="mt-3 max-w-2xl border border-line bg-steel p-4 text-sm text-muted">
      <p className="font-medium text-foreground">Before choosing cheer sizes</p>
      <ul className="mt-2 list-disc space-y-1.5 pl-5">
        <li>The chart lists finished-item measurements, not body measurements. Measure the athlete instead of relying on age or a usual clothing size.</li>
        <li>Choose the top by chest and the skirt/bottom by the skirt waist measurement. Top and skirt sizes may be different.</li>
        <li>If a measurement falls between two sizes, choose the larger size.</li>
        <li>Sock thigh circumference is the stretch range. Garments are measured by hand, so minor measurement variation is normal.</li>
        <li>Review both sizes before the roster closes. Custom uniforms cannot be returned or exchanged for a sizing change; manufacturing defects are covered under our <a href="/returns" className="text-brand hover:underline">Returns &amp; Exchanges policy</a>.</li>
      </ul>
    </div>
  );
}

// Each chart section, standalone so pages can show only what's being ordered.
function JerseySection() {
  return (
    <section>
      <h3 className="display text-lg text-foreground">Jerseys & Shirts</h3>
      <div className="mt-3 grid md:grid-cols-2 gap-6">
        <div>
          <h4 className="display text-sm text-brand mb-2">Adult</h4>
          <ChartTable headers={["Size", "Width", "Length"]} rows={JERSEYS_ADULT} />
        </div>
        <div>
          <h4 className="display text-sm text-brand mb-2">Youth</h4>
          <ChartTable headers={["Size", "Width", "Length"]} rows={JERSEYS_YOUTH} />
        </div>
      </div>
    </section>
  );
}
export function BasketballSection() {
  return (
    <section>
      <h3 className="display text-lg text-foreground">Basketball Jerseys &amp; Uniform Tops</h3>
      <p className="mt-2 text-sm text-muted">Sleeveless basketball cut. Width is measured across the chest 1&quot; below the armhole; length is measured from the highest shoulder point to the bottom hem.</p>
      <div className="mt-3 grid md:grid-cols-2 gap-6">
        <div>
          <h4 className="display text-sm text-brand mb-2">Adult</h4>
          <ChartTable headers={["Size", "Width", "Length"]} rows={BASKETBALL_ADULT} />
        </div>
        <div>
          <h4 className="display text-sm text-brand mb-2">Youth</h4>
          <ChartTable headers={["Size", "Width", "Length"]} rows={BASKETBALL_YOUTH} />
        </div>
      </div>
    </section>
  );
}
function VolleyballSection() {
  return (
    <section>
      <h3 className="display text-lg text-foreground">Girls&apos; Volleyball Jerseys</h3>
      <p className="mt-2 text-sm text-muted">Fitted volleyball cut. Width is measured across the chest; length is shoulder to hem.</p>
      <div className="mt-3 grid md:grid-cols-2 gap-6">
        <div>
          <h4 className="display text-sm text-brand mb-2">Adult</h4>
          <ChartTable headers={["Size", "Width", "Length"]} rows={VOLLEYBALL_GIRLS_ADULT} />
        </div>
        <div>
          <h4 className="display text-sm text-brand mb-2">Youth</h4>
          <ChartTable headers={["Size", "Width", "Length"]} rows={VOLLEYBALL_GIRLS_YOUTH} />
        </div>
      </div>
    </section>
  );
}
export function HoodieCharts() {
  return (
    <>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        Width and length are in inches. Use the youth measurements as a guide and{" "}
        <a className="text-brand underline underline-offset-2" href="/contact">confirm the fit for your chosen hoodie weight</a>{" "}
        before ordering.
      </p>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <div className="min-w-0">
          <h3 className="display text-sm text-brand mb-2">Adult</h3>
          <ChartTable headers={["Size", "Width", "Length"]} rows={HOODIES} />
        </div>
        <div className="min-w-0">
          <h3 className="display text-sm text-brand mb-2">Youth</h3>
          <ChartTable headers={["Size", "Width", "Length"]} rows={HOODIES_YOUTH} />
        </div>
      </div>
    </>
  );
}

function HoodieSection() {
  return (
    <section>
      <h3 className="display text-lg text-foreground">Hoodies & Pullovers</h3>
      <HoodieCharts />
    </section>
  );
}
function JacketFitNotes() {
  return (
    <p className="mt-2 max-w-2xl text-sm text-muted">
      Use these adult garment measurements as a guide. Zip up a jacket that fits over your uniform and lay it flat.
      Measure in inches across the chest and from shoulder to hem.{" "}
      <a href="/contact" className="text-brand underline underline-offset-2">Ask us to confirm your cut and youth sizes</a>{" "}
      before finalizing your roster.
    </p>
  );
}

export function JacketCharts() {
  return (
    <>
      <JacketFitNotes />
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <div className="min-w-0">
          <h3 className="display text-sm text-brand mb-2">Full-zip warm-up jacket · Adult</h3>
          <ChartTable headers={["Size", "Width", "Length"]} rows={FULL_ZIP_JACKETS} />
        </div>
        <div className="min-w-0">
          <h3 className="display text-sm text-brand mb-2">Quarter-zip fit reference · Adult</h3>
          <ChartTable headers={["Size", "Width", "Length"]} rows={HOODIES} />
          <p className="mt-2 text-sm text-muted">These measurements are for our hoodies. Please <a className="underline underline-offset-2" href="/contact">confirm quarter-zip sizing with us</a> before choosing sizes.</p>
        </div>
      </div>
    </>
  );
}

function JacketSection() {
  return (
    <section>
      <h3 className="display text-lg text-foreground">Full-zip warm-up jacket · Adult</h3>
      <JacketFitNotes />
      <div className="mt-3 max-w-md">
        <ChartTable headers={["Size", "Width", "Length"]} rows={FULL_ZIP_JACKETS} />
      </div>
    </section>
  );
}
function HatSection() {
  return (
    <section>
      <h3 className="display text-lg text-foreground">Hats</h3>
      <p className="mt-2 text-foreground">
        🧢 <strong>Snapback Hats: one size fits most</strong>{" "}
        <span className="text-muted">- adjustable, no size to pick.</span>
      </p>
      <p className="mt-3 text-sm text-muted">Fitted hats by hat size:</p>
      <div className="mt-2 max-w-md">
        <ChartTable headers={FITTED_HAT_HEADERS} rows={FITTED_HATS} />
      </div>
    </section>
  );
}
function CheerSection() {
  return (
    <section>
      <h3 className="display text-lg text-foreground">Cheer Sets</h3>
      <CheerSizingNotes />
      <div className="mt-3">
        <p className="mb-2 text-xs text-muted sm:hidden">Swipe sideways to see all measurements.</p>
        <ChartTable headers={CHEER_SET_HEADERS} rows={CHEER_SET} wide />
      </div>
    </section>
  );
}
type PantsCut = "knickers" | "long_pants";

export function PantsCharts({ cut, heading: Heading = "h3" }: { cut: PantsCut; heading?: "h3" | "h4" }) {
  const headers = ["Size", "Relaxed waist", "Hip", "Inseam"];
  const long = cut === "long_pants";
  const forCut = ([size, waist, hip, knickerInseam, longInseam]: string[]) =>
    [size, waist, hip, long ? longInseam : knickerInseam];
  const adults = PANTS_ADULT.map(forCut);
  // Only the inseam is available for adult 3XL. Never infer the waist or hip.
  if (long) adults.push(["3XL", "—", "—", "36"]);

  return (
    <>
      <p className="mt-2 text-sm text-muted">
        {long ? "Proposed garment measurements in inches, pending supplier confirmation." : "Finished garment measurements in inches."}{" "}
        Youth clothing sizes are shown in parentheses.
      </p>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <div className="min-w-0">
          <Heading className="display text-sm text-brand mb-2">Youth</Heading>
          <ChartTable headers={headers} rows={PANTS_YOUTH.map(forCut)} />
        </div>
        <div className="min-w-0">
          <Heading className="display text-sm text-brand mb-2">Adult</Heading>
          <ChartTable headers={headers} rows={adults} />
          {long && (
            <p className="mt-2 text-sm text-muted">
              <a className="text-brand underline" href="mailto:apparel@sluggerathletics.com">Contact Slugger Athletics</a> for 3XL waist and hip measurements or larger sizes.
            </p>
          )}
        </div>
      </div>
    </>
  );
}

function PantsSection({ cut }: { cut: PantsCut }) {
  return (
    <section>
      <h3 className="display text-lg text-foreground">{cut === "knickers" ? "Knickers" : "Long pants (open bottom)"}</h3>
      <PantsCharts cut={cut} heading="h4" />
    </section>
  );
}

function BottomsHelp({ style }: { style: string }) {
  return (
    <section>
      <h3 className="display text-lg text-foreground">{style}</h3>
      <p className="mt-2 text-sm text-muted">
        <a className="text-brand underline" href="mailto:apparel@sluggerathletics.com">Ask us to confirm your team’s measurements</a>.
      </p>
    </section>
  );
}

function FlagFootballSection() {
  return (
    <section>
      <h3 className="display text-lg text-foreground">Flag Football (sleeveless compression)</h3>
      <p className="mt-2 text-sm text-muted">A snug compression fit. Width = across the chest 1&quot; below the armhole; length = shoulder to hem. Want a looser fit? Choose a standard crew-neck jersey instead.</p>
      <div className="mt-3 max-w-md">
        <ChartTable headers={["Size", "Width", "Length"]} rows={FLAG_FOOTBALL} />
      </div>
    </section>
  );
}

// Map an order-item key to the chart section it needs. Socks (self-explanatory
// S/M, L/XL) have no chart. Keep in sync with ITEM_TYPES in order-items.ts.
type ChartGroup = "jersey" | "basketball" | "volleyball" | "flag_football" | "hoodie" | "jacket" | "hats" | "cheer" | "knickers" | "long_pants" | "other_bottoms";
function chartGroup(itemKey: string, sport?: string | null): ChartGroup | null {
  const k = itemKey.toLowerCase();
  if (/cheer/.test(k)) return "cheer";
  if (/flag[_\s-]?football/.test(k)) return "flag_football"; // before /jersey/
  if (/basketball/.test(k) || (/basketball/i.test(sport ?? "") && /jersey|shirt|short/.test(k))) return "basketball";
  if (k === "jacket" && !/bowling|billiard|pool/i.test(sport ?? "")) return "jacket";
  if (/hoodie|pullover|jacket/.test(k)) return "hoodie";
  if (/hat|beanie|cap/.test(k)) return "hats";
  if (/knicker/.test(k)) return "knickers";
  if (k === "baseball_pants" || /long[_ -]?pant/.test(k)) return "long_pants";
  if (/pant|short/.test(k)) return "other_bottoms";
  if (/jersey|shirt/.test(k) && /volleyball/i.test(sport ?? "")) return "volleyball";
  if (/jersey|shirt|polo/.test(k)) return "jersey";
  return null; // socks, unknown
}

const GROUP_SECTION: Record<ChartGroup, () => React.ReactElement> = {
  jersey: JerseySection,
  basketball: BasketballSection,
  volleyball: VolleyballSection,
  flag_football: FlagFootballSection,
  hoodie: HoodieSection,
  jacket: JacketSection,
  hats: HatSection,
  cheer: CheerSection,
  knickers: () => <PantsSection cut="knickers" />,
  long_pants: () => <PantsSection cut="long_pants" />,
  other_bottoms: () => <BottomsHelp style="Other pants &amp; shorts" />,
};
// Show groups in a stable, sensible order regardless of item order.
const GROUP_ORDER: ChartGroup[] = ["jersey", "basketball", "volleyball", "flag_football", "cheer", "hoodie", "jacket", "hats", "knickers", "long_pants", "other_bottoms"];

/** Only the charts an order actually needs, based on its item keys. Falls back
 *  to the jersey chart if nothing maps (e.g. a socks-only or unknown order). */
export function SizeChartsFor({ items, sport }: { items: string[]; sport?: string | null }) {
  const groups = new Set<ChartGroup>();
  for (const k of items) {
    const g = chartGroup(k, sport);
    if (g) groups.add(g);
  }
  const ordered = GROUP_ORDER.filter((g) => groups.has(g));
  if (ordered.length === 0) ordered.push("jersey");
  return (
    <div className="space-y-8">
      {ordered.map((g) => {
        const Section = GROUP_SECTION[g];
        return <Section key={g} />;
      })}
    </div>
  );
}

/** The full chart set (every product) as one block - used by /size-guide. */
export function AllSizeCharts() {
  return (
    <div className="space-y-8">
      <JerseySection />
      <BasketballSection />
      <FlagFootballSection />
      <HoodieSection />
      <JacketSection />
      <HatSection />
      <CheerSection />
      <PantsSection cut="knickers" />
      <PantsSection cut="long_pants" />
    </div>
  );
}
