// Migrated marketing / team / drop photography from the original site.
import media from "@/data/site-media.json";
import keep from "@/data/gallery-keep.json";

export type MediaItem = { id: number; file: string; alt: string; title: string; sourceUrl: string };
export type GalleryCategory = "Youth Baseball" | "Softball" | "Flag Football" | "Volleyball" | "Custom Jerseys";
export type GalleryPhoto = Pick<MediaItem, "file" | "alt"> & { category: GalleryCategory; caption: string };

// Keep sport collections separate from the baseball/softball photo rotation.
export const flagFootballPhotos = {
  huddle: {
    file: "/sports/teams/flag-football-devils-huddle.webp",
    alt: "Coginchaug Devils youth flag football players link arms in blue and white jerseys with yellow flags at their waists.",
    caption: "The Coginchaug Devils huddle up for flag football.",
    category: "Flag Football",
  },
  team: {
    file: "/sports/teams/flag-football-devils-team.webp",
    alt: "The 2026 Coginchaug Devils youth flag football team in white, gray, royal blue and camouflage jerseys.",
    caption: "Four short-sleeve jersey designs share the Devils name and trident.",
    category: "Flag Football",
  },
  sideline: {
    file: "/sports/teams/flag-football-devils-sideline.webp",
    alt: "A coach holds a football as Devils players in gray jerseys and yellow flag belts gather on the turf.",
    caption: "Yellow flags stand out against the Devils’ gray and blue jerseys.",
    category: "Flag Football",
  },
} satisfies Record<string, GalleryPhoto>;

export const volleyballPhotos = {
  action: {
    file: "/sports/teams/volleyball-bulldogs-action.webp",
    alt: "A Kettering Bulldogs player in yellow and royal blue spikes the ball past a block.",
    caption: "Kettering Bulldogs at the net",
    category: "Volleyball",
  },
  team: {
    file: "/sports/teams/volleyball-bulldogs-team.webp",
    alt: "The Kettering Bulldogs volleyball team poses at the net in yellow jerseys with the libero in blue.",
    caption: "The Bulldogs crest ties the yellow team jerseys and royal blue libero jersey together.",
    category: "Volleyball",
  },
  huddle: {
    file: "/sports/teams/volleyball-bulldogs-huddle.webp",
    alt: "A Bulldogs huddle shows the backs of the yellow and blue volleyball jerseys and striped sleeves.",
    caption: "Player names curve above the numbers on both jersey colors.",
    category: "Volleyball",
  },
} satisfies Record<string, GalleryPhoto>;

export const allMedia: MediaItem[] = media as MediaItem[];

// Per the owner: the gallery should ONLY show photos of real people wearing /
// holding the gear - not flat product mockups. This keep-list was produced by
// visually classifying every migrated image.
const keepSet = new Set(keep as string[]);

const youthBaseballIds = new Set([2463, 2163, 2095, 2094, 2093, 2092, 2091, 2090, 2089, 2088, 2087, 2086, 2085, 2084]);
const softballActionIds = new Set([2622, 1921, 1815, 1814, 1807, 1799, 1798, 1797, 1796]);

const baseballDetails: Partial<Record<number, Pick<GalleryPhoto, "caption" | "alt">>> = {
  2084: {
    caption: "American Outlaws jerseys, front and back",
    alt: "Two American Outlaws players show the stars and stripes in the team lettering and the number 23",
  },
  2095: {
    caption: "Number 11 slides home",
    alt: "A runner in a white and black jersey with a flag-patterned number 11 slides into home plate",
  },
  2087: {
    caption: "Sleeve detail behind the plate",
    alt: "A catcher in red gear reaches for the ball, showing a striped flag patch on a white jersey sleeve",
  },
  2090: {
    caption: "Matching Outlaws cap and jersey",
    alt: "An American Outlaws infielder in a matching cap and jersey waits for the throw as a runner slides headfirst",
  },
  2093: {
    caption: "White pinstripes at the waist",
    alt: "An American Outlaws player throws from the grass in a white jersey that fades to black with thin white pinstripes",
  },
};

export const galleryPhotos: (MediaItem & GalleryPhoto)[] = allMedia
  .filter((m) => keepSet.has(m.file))
  .map((m) => {
    const category: GalleryCategory = youthBaseballIds.has(m.id)
      ? "Youth Baseball"
      : softballActionIds.has(m.id)
        ? "Softball"
        : "Custom Jerseys";
    const detail = baseballDetails[m.id];
    if (detail) return { ...m, category, ...detail };
    const caption = category === "Youth Baseball"
      ? "Youth baseball uniforms in game action"
      : category === "Softball"
        ? "Custom softball jerseys on the field"
        : "Slugger Athletics custom jersey detail";
    return {
      ...m,
      category,
      caption,
      alt: `${caption} by Slugger Athletics`,
    };
  });

// Use the SAME hero banner as the current sluggerathletics.com (team-with-bats
// group photo), falling back to other real team photos if it's ever removed.
export const heroPhoto =
  allMedia.find((m) => /455266330_495425179888463/i.test(m.file))?.file ??
  galleryPhotos.find((m) => /dscf/i.test(m.file))?.file ??
  galleryPhotos[0]?.file ??
  null;
