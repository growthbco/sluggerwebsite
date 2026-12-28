"use client";

import { useEffect } from "react";
import Image from "next/image";

type Props = {
  src: string;
  alt?: string;
  onClose: () => void;
};

/** Fullscreen lightbox for inspecting a proof up close. Closes on X, backdrop click, or Escape. */
export function ProofLightbox({ src, alt = "Proof", onClose }: Props) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    // Lock page scroll while the lightbox is open
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[110] grid h-dvh grid-rows-[auto_minmax(0,1fr)] bg-black/90 px-2 pt-1 pb-2"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Proof preview"
    >
      <div className="mb-1 flex items-center justify-between gap-3">
        <p className="min-w-0 truncate pl-1 text-sm font-semibold text-white">{alt}</p>
        <button
          type="button"
          aria-label="Close preview"
          className="grid size-11 shrink-0 place-items-center clip-slant bg-brand text-on-brand display text-lg hover:bg-brand-dark transition-colors"
        >
          ✕
        </button>
      </div>
      <div className="relative h-full w-full min-w-0 cursor-zoom-out">
        <Image src={src} alt={alt} fill sizes="100vw" className="object-contain" unoptimized />
      </div>
    </div>
  );
}
