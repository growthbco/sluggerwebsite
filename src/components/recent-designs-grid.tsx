"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import styles from "./home-sections.module.css";

type Design = { reference: string; teamName: string | null; image: string };

// Native lazy loading can fetch megabytes of original artwork several cards
// beyond the visible strip. Reserve each card and reveal the same original
// just before it comes into view. Expanded rows use the viewport instead of the strip.
function OriginalPreview({ image, alt, expanded }: { image: string; alt: string; expanded: boolean }) {
  const slot = useRef<HTMLPictureElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const photo = slot.current;
    if (!photo || ready) return;
    if (!window.IntersectionObserver) {
      const frame = requestAnimationFrame(() => setReady(true));
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        setReady(true);
      }
    }, expanded
      ? { rootMargin: "640px 0px" }
      : { root: photo.closest("#design-showcase"), rootMargin: "0px 400px" });
    observer.observe(photo);
    return () => observer.disconnect();
  }, [expanded, ready]);

  return (
    <picture ref={slot} data-waiting={!ready || undefined}>
      <img src={image} alt={alt} loading="lazy" decoding="async" />
    </picture>
  );
}

function DesignThumbnail({ design, expanded }: { design: Design; expanded: boolean }) {
  const [fallback, setFallback] = useState(false);
  const alt = `${design.teamName ?? "Custom"} design mockup`;
  if (!fallback && design.reference.startsWith("featured-") &&
      design.image.startsWith("https://wnbdipjkyfozqxrj.public.blob.vercel-storage.com/featured/")) {
    return <Image src={design.image} alt={alt} width={500} height={400} loading="lazy"
      sizes="(max-width:540px) 60vw, (max-width:760px) 42vw, (max-width:935px) 31vw, (max-width:1440px) 24vw, 340px"
      style={{height: "auto"}} onError={() => setFallback(true)} />;
  }
  if (!fallback) return <OriginalPreview image={design.image} alt={alt} expanded={expanded} />;
  // A failed featured thumbnail should fall back immediately.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={design.image} alt={alt} loading="lazy" decoding="async" />;
}

export function RecentDesignsGrid({ designs }: { designs: Design[] }) {
  const [zoom, setZoom] = useState<Design | null>(null);
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!zoom || !dialog.current) return;
    const modal = dialog.current;
    const overflow = document.body.style.overflow;
    modal.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      modal.close();
      document.body.style.overflow = overflow;
    };
  }, [zoom]);

  return (
    <>
      <div
        id="design-showcase"
        className={expanded ? styles.gallery : styles.rail}
        role="region"
        aria-label="Recent team designs"
      >
        {designs.map((design) => (
          <button
            key={design.reference}
            type="button"
            onClick={() => setZoom(design)}
            className={styles.proof}
            aria-label={`Enlarge ${design.teamName ?? "design"} mockup`}
            aria-haspopup="dialog"
          >
            <DesignThumbnail design={design} expanded={expanded} />
            {design.teamName && <span>{design.teamName}</span>}
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-controls="design-showcase"
        aria-expanded={expanded}
        className={styles.textLink}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? "Show fewer designs" : `Show all ${designs.length} designs`}
      </button>
      <dialog
        ref={dialog}
        className={styles.lightbox}
        aria-label={`${zoom?.teamName ?? "Custom"} design preview`}
        onClose={() => setZoom(null)}
        onClick={() => dialog.current?.close()}
      >
        <button type="button" aria-label="Close preview">×</button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {zoom && <img src={zoom.image} alt={`${zoom.teamName ?? "Custom"} design mockup`} />}
      </dialog>
    </>
  );
}
