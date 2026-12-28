"use client";

import { useMemo, useState } from "react";
import { ExpandableImage } from "@/components/expandable-image";
import css from "./shopping.module.css";
import type { GalleryCategory, GalleryPhoto } from "@/lib/gallery";

type TeamPhoto = Pick<GalleryPhoto, "file" | "alt" | "caption"> & { category: GalleryCategory | "Bowling" | "Kickball"; showWholePhoto?: boolean };
const categories: Array<"All work" | TeamPhoto["category"]> = ["All work", "Youth Baseball", "Softball", "Flag Football", "Volleyball", "Bowling", "Kickball", "Custom Jerseys"];

export function GalleryGrid({ photos }: { photos: TeamPhoto[] }) {
  const [category, setCategory] = useState<(typeof categories)[number]>("All work");
  const visible = useMemo(
    () => category === "All work" ? photos : photos.filter((photo) => photo.category === category),
    [category, photos],
  );

  return (
    <>
      <div className={css.jumps}>
        <div className={`${css.filters} ${css.wrap}`} role="group" aria-label="Filter gallery by category">
          {categories.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setCategory(option)}
              aria-pressed={category === option}
            >
              {option}
              <small aria-hidden="true">{option === "All work" ? photos.length : photos.filter(p => p.category === option).length}</small>
            </button>
          ))}
        </div>
      </div>
      <div className={css.paper}>
        <p className="sr-only" aria-live="polite">{visible.length} photos in {category}</p>
        <div className={`${css.photos} ${css.wrap}`} data-category={category}>
          {visible.map((photo) => (
            <figure key={photo.file}>
              <div className={photo.showWholePhoto ? css.fullPhoto : undefined}>
                <ExpandableImage
                  src={photo.file}
                  alt={photo.alt}
                  imgClassName={photo.showWholePhoto ? "object-contain" : "object-cover"}
                  sizes={category === "Flag Football" || category === "Volleyball"
                    ? "(max-width:700px) 91vw, 30vw"
                    : "(max-width:650px) 44vw, (max-width:1000px) 30vw, 22vw"}
                />
              </div>
              <figcaption>
                {photo.category}
                <p>{photo.caption}</p>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </>
  );
}
