import Image from "next/image";
import type { ReactNode } from "react";
import css from "./shop-intro.module.css";

export type TeamPhoto = { src: string; alt: string; position?: string };

export function ShopIntro({ children, photo, art }: {
  children: ReactNode;
  photo?: TeamPhoto;
  art?: ReactNode;
}) {
  return (
    <section className={`${css.intro} ${photo || art ? css.split : css.center}`}>
      <div className={css.copy}>{children}</div>
      {photo && (
        <figure className={css.frame}>
          <Image src={photo.src} alt={photo.alt} fill preload
            sizes="(max-width: 760px) 91vw, (max-width: 1450px) 41vw, 596px"
            style={{ objectFit: "cover", objectPosition: photo.position || "center" }} />
        </figure>
      )}
      {art}
    </section>
  );
}
