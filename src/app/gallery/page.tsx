import Link from "next/link";
import css from "@/components/shopping.module.css";
import type { Metadata } from "next";
import { flagFootballPhotos, galleryPhotos, volleyballPhotos } from "@/lib/gallery";
import { GalleryGrid } from "@/components/gallery-grid";

export const metadata: Metadata = {
  alternates: { canonical: "/gallery" },
  title: "Gallery - Custom Uniforms, Jerseys & Drops",
  description:
    "See custom team uniforms, embroidered hats, hype chains, and limited drops made by Slugger Athletics.",
};

export default function GalleryPage() {
  return (
    <div className={css.shop}>
      <header className={`${css.wrap} ${css.galleryIntro}`}>
        <div>
          <p className={css.kicker}>Our work</p>
          <h1 className={css.title}>Gallery</h1>
          <p className={css.intro}>
            See real teams in Slugger Athletics custom jerseys, uniforms and embroidered hats.
            Tap a photo to see the details.
          </p>
        </div>
        <div className={css.actions}>
          <Link className={css.gold} href="/custom-jersey-maker">Design with AI</Link>
          <Link className={css.outline} href="/design">Get a free mockup</Link>
        </div>
      </header>
      <GalleryGrid photos={[
        { file: "/sports/teams/calesa-legends.webp", category: "Softball", caption: "Calesa Township Legends", alt: "Calesa Township Legends in navy team jerseys on the diamond" },
        flagFootballPhotos.huddle,
        ...galleryPhotos.slice(0,2),
        volleyballPhotos.action,
        { file: "/sports/teams/bowling.webp", category: "Bowling", caption: "Gutter Balls bowling team", alt: "Gutter Balls bowlers wearing their matching Slugger shirts" },
        { file: "/sports/teams/calesa-crushers.webp", category: "Kickball", caption: "Calesa Crushers kickball jerseys", alt: "Calesa Crushers players wearing their blue and gold uniforms" },
        ...galleryPhotos.slice(2, 7),
        volleyballPhotos.team,
        { ...flagFootballPhotos.team, showWholePhoto: true },
        ...galleryPhotos.slice(7, 13),
        { file: "/sports/teams/bowlBack.webp", category: "Bowling", caption: "Gutter Balls jersey backs", alt: "Gutter Balls bowling jerseys from behind with white lettering and blue graphics" },
        volleyballPhotos.huddle,
        flagFootballPhotos.sideline,
        ...galleryPhotos.slice(13),
      ]} />
    </div>
  );
}
