import { formatDollars } from "@/lib/pricing";
import { itemPriceCents } from "@/lib/team-order-pricing";
import { STANDARD_PRODUCTION_COPY } from "@/lib/customer-policy";
import type { SportPage } from "@/lib/sport-pages";

const polo = itemPriceCents("polo");
const priceNote = "Per piece, plus tax and shipping · custom sublimated artwork and player names included · 6-piece minimum per design";
const timing = `${STANDARD_PRODUCTION_COPY} Allow additional time for shipping. Share your event date when you request a design so we can review the schedule.`;

export const RECREATION_SPORT_PAGES: SportPage[] = [
  {
    slug: "custom-pool-shirts",
    sport: "Pool & Billiards",
    h1: "Custom Pool & Billiards Team Shirts",
    metaTitle: "Custom Pool Team Shirts & Billiard Polos | $35 Polos",
    metaDescription: "Custom pool team polos for $35, with player names and sponsor logos included. Free design proof, 6-shirt minimum, and nationwide shipping from Slugger Athletics.",
    intro: "Bring your pool team to the table in matching custom shirts. Our sublimated polos are $35 each, including your team artwork, player names, and sponsor logos. Prefer a collarless style? Crew-neck jerseys are $28. Start with a free design proof for your league team, billiard room, or tournament group.",
    mockup: "/sports/recreation/pool-polo-concept.png",
    mockupAlt: "Front and back concept of a black and gold Corner Pocket pool team polo with a fold-over collar and player name",
    conceptOnly: true,
    heroCaption: "The polo shown is $35 with custom colors and artwork.",
    mockupDimensions: { width: 1254, height: 1254 },
    offerings: [
      { t: "Custom Pool Polos · $35", d: "A fold-over collar and short button placket, with a choice of Dri-Fit or Pin-Dot material. Your team design is sublimated into the fabric." },
      { t: "Crew-Neck Jerseys · $28", d: "A collarless option for casual league nights and team events. Confirm your event's dress code before choosing a style." },
      { t: "Player Names & Sponsor Logos", d: "Keep the same team design across mixed sizes, with individual names or nicknames. Send your sponsor artwork with your design request." },
      { t: "Matching Team Layers", d: "Add a coordinating $32 long-sleeve shirt or $40 heavyweight hoodie for travel and time between matches." },
    ],
    deepDive: [
      "Check the fit as you lean across the table. Measure a shirt that gives you room to reach and use the size chart for the style you choose. We can keep the main team name on the back and place a smaller room or sponsor logo on the chest, with each player's name easy to read.",
      "For a billiard room with several teams, start with one design direction and identify which teams need different colorways. We will confirm quantities for each design before the order is finalized. A free team store can let players choose sizes and pay individually, with the group's production schedule agreed before ordering opens.",
    ],
    buyingGuide: [
      { title: "Choose a shirt that fits your event", body: "Pool tournaments and local leagues can have different collar, sleeve, and logo requirements. Send the organizer's current dress code with your request. We can use those rules to plan your proof. Check the final design with the organizer." },
      { title: "What to send for your free pool shirt design", body: "Include your team or pool room name, colors, estimated quantity, shirt style, sponsor artwork, and the date the shirts must arrive. A sketch or inspiration photo is welcome. Before production, review the front and back artwork and confirm every player's name and size." },
    ],
    localBody: "Slugger Athletics is based in Ocala, Florida. We work with Central Florida pool teams and billiard rooms, offer local pickup, and ship custom shirts nationwide. Your design review and roster collection can be handled online.",
    faqs: [
      {
        q: "How much are custom pool team shirts?",
        a: `Custom pool polos are ${formatDollars(polo)} each. Crew-neck jerseys are $28, long-sleeve shirts are $32 and heavyweight hoodies are $40. Sublimated artwork, player names and sponsor logos are included. Tax and shipping are additional.`,
        links: { "pool polos": "/pricing#custom-polo", "heavyweight hoodies": "/custom-hoodies" },
      },
      {
        q: "What would six collared pool shirts cost?",
        a: `Six matching short-sleeve polos cost ${formatDollars(6 * polo)} before tax and shipping. Each player can use a different nickname and size. Include the pool room logo in your free shirt design request and check the front and back before you approve.`,
        links: { "free shirt design request": "/design?sport=Pool%20%26%20Billiards" },
      },
      {
        q: "What is the minimum order for billiard shirts?",
        a: "The minimum is six pieces per design. If your playing team is smaller, include captains, substitutes or supporters in the same design. A free team store lets everyone pick a size and pay individually.",
        links: { "free team store": "/team-stores" },
      },
      {
        q: "Can every player have a different name on the shirt?",
        a: "Yes. Players can use different names or nicknames on the same team design. Add the exact spelling for each player to your roster. Check placement and spelling on the final print file.",
        links: { "final print file": "/final-print-file-mockup" },
      },
      {
        q: "Will these shirts meet my pool tournament's dress code?",
        a: "Requirements vary by organizer and event. Send us your tournament rules before selecting a crew neck or polo. Your league has the final say on uniform approval.",
        links: { "Send us your tournament rules": "/contact" },
      },
      {
        q: "How do we choose sizes?",
        a: "Compare a shirt you can comfortably lean over the table in with the measurements in our size guide. For polos or sizes you don’t see listed, ask us to confirm the fit before ordering.",
        links: { "size guide": "/size-guide", "ask us to confirm the fit": "/contact" },
      },
      {
        q: "How long do custom pool shirts take?",
        a: timing,
        links: { "shipping": "/shipping", "request a design": "/design?sport=Pool%20%26%20Billiards" },
      },
      {
        q: "Can players pay individually or reorder later?",
        a: "Ask us to set up a free team store for individual size selection and payment. For a later reorder, send your order or design reference. We’ll confirm the current minimum, price and production schedule before you pay.",
        links: { "free team store": "/team-stores", "send your order or design reference": "/contact" },
      },
    ],
    pricing: [{ label: "Custom polo (shown)", cents: polo }, { label: "Crew-neck jersey", cents: 2800 }, { label: "Long-sleeve shirt", cents: 3200 }, { label: "Heavyweight hoodie", cents: 4000 }],
    priceNote,
  },
  {
    slug: "custom-dart-shirts",
    sport: "Darts",
    h1: "Custom Dart Shirts & Team Jerseys",
    metaTitle: "Custom Dart Shirts & Team Jerseys | $35 Polos",
    metaDescription: "Design custom dart team polos for $35 with names, team artwork, and sponsor logos included. Free proof, 6-piece minimum, and nationwide shipping.",
    intro: "Give your darts team a look of its own, from weekly league play to tournament weekends. Custom dart polos are $35 each with your team artwork, player names, and sponsor logos included. Crew-neck jerseys are $28. We create a free front-and-back design proof before you commit to production.",
    mockup: "/sports/recreation/darts-polo-concept.png",
    mockupAlt: "Front and back concept of a navy and teal Flight Club dart team polo with a collar, dart graphics, and player name",
    conceptOnly: true,
    heroCaption: "The polo shown is $35 with custom colors and artwork.",
    mockupDimensions: { width: 1254, height: 1254 },
    offerings: [
      { t: "Dart Team Polos · $35", d: "Collared, short-sleeve shirts in Dri-Fit or Pin-Dot material. Customize the chest, back, sleeves, and colors as part of your approved design." },
      { t: "Crew-Neck Dart Jerseys · $28", d: "An athletic collarless alternative for teams whose events allow it. Choose mesh or dry-fit material to suit your preference." },
      { t: "League & Venue Designs", d: "Build a recognizable look for your team, venue, or league. We can quote separate team colorways and organizer shirts together." },
      { t: "Names & Sponsor Placement", d: "Add individual names or nicknames and lay out sponsors where they can be read clearly. Sublimated logos are included in the shirt price." },
    ],
    deepDive: [
      "For a comfortable throw, start with a shirt that lets you move freely at the shoulder. Measure its width and length and compare those numbers with the size chart for your chosen style.",
      "For the artwork, a clear team name on the back can do more than a crowded collection of small graphics. Send your sponsor priorities and we will organize the chest, sleeves, and back into a readable design. Each player's name can change without changing the overall team look. You approve the layout before it goes into production.",
    ],
    buyingGuide: [
      { title: "Plan your dart league order", body: "Count regular players, substitutes, captains, and any supporters who want the same shirt. The minimum is 6 pieces per design. If you need several colorways or a different staff shirt, include the quantities for each so the quote reflects the actual order." },
      { title: "Check tournament clothing requirements early", body: "Tell us whether you need a collar and share any rules about sleeves, graphics, or sponsor placement. Your organizer can confirm which styles and designs are allowed." },
    ],
    localBody: "We design custom dart shirts for Ocala and Central Florida teams and ship nationwide. League captains can manage the design and roster online, with local pickup available from Slugger Athletics in Ocala.",
    faqs: [
      {
        q: "How much does a custom dart polo cost?",
        a: `The collared polo shown is ${formatDollars(polo)} per shirt with sublimated artwork, player names and sponsor logos included. Crew-neck jerseys are $28. Tax and shipping are separate, and the minimum is six pieces per design.`,
        links: { "collared polo": "/pricing#custom-polo" },
      },
      {
        q: "Can we order eight polos with a sponsor on each sleeve?",
        a: `Yes. Eight custom dart polos cost ${formatDollars(8 * polo)} before tax and shipping. Include both logos in your free dart polo design request and tell us which one goes on the player’s left. Check both sleeves on the proof.`,
        links: { "free dart polo design request": "/design?sport=Darts" },
      },
      {
        q: "Can I order a single personalized dart shirt?",
        a: "The minimum is six shirts per design. Players, substitutes and supporters can mix sizes and names within that design. Confirm your quantity before collecting payments.",
        links: { "Confirm your quantity": "/contact" },
      },
      {
        q: "Are names, nicknames, and sponsor logos included?",
        a: "Yes. Names, nicknames and sponsor logos are included as sublimated artwork. Submit the exact names on the roster and compare them with the final print file.",
        links: { "final print file": "/final-print-file-mockup" },
      },
      {
        q: "Can we choose a polo instead of a crew neck?",
        a: `Yes. The ${formatDollars(polo)} polo has a fold-over collar and button placket. The crew-neck jersey is $28. Check your event’s dress code before choosing a neckline.`,
        links: { "crew-neck jersey": "/pricing#jersey-styles" },
      },
      {
        q: "Do we see a proof before ordering?",
        a: "Yes. Start with a free design request and send your colors, team name, logos and inspiration. Review the front and back, then confirm player details and sizes before production begins.",
        links: { "free design request": "/design?sport=Darts" },
      },
      {
        q: "How long do custom dart shirts take?",
        a: timing,
        links: { "shipping": "/shipping", "request a design": "/design?sport=Darts" },
      },
      {
        q: "Can our players order through a team store?",
        a: "Yes. With a free team store, players can choose sizes and pay individually. We’ll agree on the order window, minimum quantity and production schedule for your group.",
        links: { "free team store": "/team-stores" },
      },
    ],
    pricing: [{ label: "Custom polo (shown)", cents: polo }, { label: "Crew-neck jersey", cents: 2800 }, { label: "Long-sleeve shirt", cents: 3200 }, { label: "Heavyweight hoodie", cents: 4000 }],
    priceNote,
  },
  {
    slug: "custom-cornhole-jerseys",
    sport: "Cornhole",
    h1: "Custom Cornhole Jerseys & Club Shirts",
    metaTitle: "Custom Cornhole Jerseys & Club Shirts | From $28",
    metaDescription: "Custom cornhole jerseys from $28 with player names, club artwork, and sponsor logos included. Free design proof, 6-piece minimum, and nationwide shipping.",
    intro: "Turn your club colors and team name into a custom cornhole jersey. Crew-neck jerseys are $28 each, including sublimated artwork, player names, and sponsor logos. Outfit your league team, club, or tournament group with a free design proof and a 6-piece minimum per design.",
    mockup: "/sports/recreation/cornhole-jersey-concept.png",
    mockupAlt: "Front and back concept of an orange and charcoal Bag Bandits crew-neck cornhole jersey with player name",
    conceptOnly: true,
    heroCaption: "The crew-neck jersey shown is $28 with names and artwork.",
    mockupDimensions: { width: 1254, height: 1254 },
    offerings: [
      { t: "Club Jerseys · $28", d: "Short-sleeve crew-neck jerseys in mesh or dry-fit material, customized with your colors and club artwork." },
      { t: "Long Sleeves · $32", d: "Carry the same design onto a long-sleeve shirt for a different coverage option. Confirm quantities by garment when requesting your quote." },
      { t: "Sponsor-Friendly Layouts", d: "Give your club name, player name, and sponsor logos their own space. Review the placement on the proof before printing." },
      { t: "Coordinated Club Gear", d: "Custom polos are $35 and heavyweight hoodies are $40. Build a matching collection for players and supporters." },
    ],
    deepDive: [
      "Cornhole jerseys can be bold without making the club name hard to read. Start with the colors and logo your players recognize, then choose where names and sponsors belong. We can carry a common visual theme from a short-sleeve jersey to long sleeves or a hoodie, with a proof for the garments in your order.",
      "If you play as a pair, consider ordering with your wider club or supporters to reach the 6-piece minimum for one design. Names and sizes can vary. If a league needs several distinct team designs, send the quantities separately so we can confirm each minimum and build a clear quote.",
    ],
    buyingGuide: [
      { title: "From a club idea to an approved jersey", body: "Send your club name, logo, preferred colors, player count, and required arrival date. Include sponsor files and any event clothing rules. Our designer prepares the layout. You review the garment style, spelling, and placements before approving production." },
      { title: "Order for the group without collecting every payment", body: "A free team store can give members one place to choose their size and pay. Agree on the order window and production schedule first, then share the link with players and supporters. These are made-to-order jerseys, so shipping time comes after the production period." },
    ],
    localBody: "Based in Ocala, Florida, Slugger Athletics offers custom cornhole apparel for local clubs and teams nationwide. Work with us online for design approval, choose local pickup where convenient, or have your order shipped.",
    faqs: [
      {
        q: "How much are custom cornhole jerseys?",
        a: `The crew-neck jersey shown is $28. Long-sleeve shirts are $32, custom polos are ${formatDollars(polo)} and heavyweight hoodies are $40. Sublimated artwork, names and sponsor logos are included. Tax and shipping are extra.`,
        links: { "custom polos": "/pricing#custom-polo", "heavyweight hoodies": "/custom-hoodies" },
      },
      {
        q: "Can two players order matching jerseys?",
        a: "The minimum is six jerseys per design. Doubles partners can include other club members or supporters in the same design, with different sizes and names. A free team store lets the group pay individually.",
        links: { "free team store": "/team-stores" },
      },
      {
        q: "Can we add a club logo and several sponsor logos?",
        a: "Yes. Upload your artwork with your free cornhole jersey design request and tell us which logos should stand out. Sublimated sponsor logos are included. Review the front, back and sleeves on your proof.",
        links: { "free cornhole jersey design request": "/design?sport=Cornhole" },
      },
      {
        q: "Are these official ACL or other league jerseys?",
        a: "No. These are custom sublimated jerseys for your club or team. Check your event’s rules and provide any required logo permissions before ordering.",
        links: { "custom sublimated jerseys": "/custom-sublimated-jerseys" },
      },
      {
        q: "How do we select sizes and a shirt style?",
        a: "Choose your jersey style, then compare the size chart with a shirt that feels comfortable when you throw. Tell us about youth or larger adult sizes so we can confirm availability.",
        links: { "jersey style": "/pricing#jersey-styles", "size chart": "/size-guide#jerseys" },
      },
      {
        q: "How long does production take?",
        a: timing,
        links: { "shipping": "/shipping", "request a design": "/design?sport=Cornhole" },
      },
      {
        q: "Can we order more shirts for new club members later?",
        a: "Contact us with your original design or order reference. We can review the artwork for a reorder and confirm current prices, minimum quantities, available garments and timing before you place it.",
        links: { "Contact us": "/contact" },
      },
    ],
    pricing: [{ label: "Crew-neck jersey (shown)", cents: 2800 }, { label: "Long-sleeve shirt", cents: 3200 }, { label: "Custom polo", cents: 3500 }, { label: "Heavyweight hoodie", cents: 4000 }],
    priceNote,
  },
];
