import { STANDARD_PRODUCTION_COPY } from "@/lib/customer-policy";
import type { SportPage } from "@/lib/sport-pages";

export const BADMINTON_PAGE: SportPage = {
  slug: "custom-badminton-uniforms",
  sport: "Badminton",
  h1: "Custom Badminton Jerseys & Team Uniforms",
  metaTitle: "Custom Badminton Jerseys & Uniforms",
  metaDescription: "Design custom badminton jerseys for your school or club. Crew necks start at $28 with names and logos included. Review a free proof before ordering.",
  intro: "Bring your club colors to the court with a custom badminton jersey. Choose a $28 crew neck or a $30 V-neck, then add your club crest, player names and sponsor logos. Matching shorts are $25.",
  mockup: "/styles/crew.jpg",
  mockupAlt: "Front and back of a navy crew-neck sample jersey with a cream collar, player name and number",
  mockupDimensions: { width: 1400, height: 1055 },
  conceptOnly: true,
  heroCaption: "This crew-neck example shows the cut. Your proof will show your own club colors and artwork.",
  offerings: [
    { t: "Crew-neck jerseys", d: "A round neckline with a choice of mesh or dry-fit fabric. Tell us which feel you prefer when you request your design." },
    { t: "V-neck jerseys", d: "Choose a V-neck if you like a more open collar. Include your preferred trim color in the design brief." },
    { t: "Matching shorts", d: "A crew-neck jersey and shorts cost $53 per player before tax and shipping. List jersey and shorts sizes separately." },
    { t: "Player details", d: "Use the same crest and colors for the whole squad and give each player an individual name or number." },
  ],
  buyingGuide: [
    { title: "Plan for singles and doubles", body: "Count the players, coaches and supporters who need the same design. If you need alternate colors for tournament play, include a separate count for each version." },
    { title: "Check your tournament rules", body: "Send the organizer’s requirements for player names, lettering and sponsors along with your artwork. Review the layout and spelling on the proof before you approve it." },
  ],
  deepDive: [
    "When choosing a size, try an overhead reach in a jersey you already own. If it feels comfortable through the shoulders and stays long enough as you reach, compare its flat width and length with the jersey size guide.",
    "A club crest on the chest leaves the back open for a player’s surname and club name. Send a photo of your current kit if you want the new uniforms to match it.",
  ],
  localBody: "Slugger Athletics is based in Ocala, Florida. Badminton clubs and school teams can review designs online and have their jerseys shipped nationwide.",
  faqs: [
    {
      q: "How much are custom badminton jerseys?",
      a: "Crew-neck jerseys are $28 each and V-necks are $30. Add $25 for matching shorts. Sublimated artwork, player names and sponsor logos are included. Tax and shipping are additional.",
      links: { "Crew-neck jerseys": "/pricing#jersey-styles" },
    },
    {
      q: "Can doubles partners order two shirts?",
      a: "The minimum is six shirts per design. You can include teammates or coaches in the same design with different names and sizes. Give us the count for each color when you request a free badminton mockup.",
      links: { "request a free badminton mockup": "/design?sport=Badminton" },
    },
    {
      q: "Can we mix youth and adult sizes?",
      a: "Yes. Compare the youth and adult jersey measurements with a shirt that leaves enough room for an overhead swing. List the jersey and shorts sizes separately for each player.",
      links: { "youth and adult jersey measurements": "/size-guide#jerseys" },
    },
    {
      q: "When should we order for a tournament?",
      a: `${STANDARD_PRODUCTION_COPY} Allow additional time for shipping. Include your tournament date with your request so we can review the schedule.`,
      links: { "shipping": "/shipping" },
    },
  ],
  pricing: [
    { label: "Crew-neck jersey", cents: 2800 },
    { label: "V-neck jersey", cents: 3000 },
    { label: "Matching shorts", cents: 2500 },
    { label: "Crew neck + shorts", cents: 5300 },
  ],
  priceNote: "Plus tax and shipping · custom design and personalization included · 6-piece minimum per design",
};
