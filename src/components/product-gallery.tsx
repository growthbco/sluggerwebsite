"use client";

import { useRef, useState } from "react";
import Image from "next/image";

export function ProductGallery({ images, name }: { images: { src: string; alt: string }[]; name: string }) {
  const [active, setActive] = useState(0);
  const viewer = useRef<HTMLDialogElement>(null);
  const main = images[active] ?? images[0];

  return (
    <div>
      <div className="relative aspect-square rounded-md bg-white overflow-hidden">
        {main && (
          <button type="button" onClick={() => viewer.current?.showModal()} className="absolute inset-0 group" title="Click to expand" aria-label={`Expand ${main.alt || name}`}>
            <Image src={main.src} alt={main.alt || name} fill sizes="(max-width: 800px) 100vw, 46vw" className="object-contain cursor-zoom-in" preload unoptimized />
            <span className="absolute bottom-3 right-3 grid size-10 place-items-center rounded-full bg-black/75 text-white" aria-hidden>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <circle cx="10.5" cy="10.5" r="7.5" /><path d="m16 16 5 5M7.5 10.5h6M10.5 7.5v6" />
              </svg>
            </span>
          </button>
        )}
      </div>
      {main && (
        <dialog ref={viewer} aria-label={main.alt || name} className="m-auto max-h-[96dvh] max-w-[96vw] rounded-md backdrop:bg-black/85" onClick={() => viewer.current?.close()}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={main.src} alt={main.alt || name} className="max-h-[95dvh] max-w-[95vw] object-contain cursor-zoom-out bg-white" />
          <button type="button" className="absolute top-3 right-3 rounded-full size-11 bg-black/80 text-white text-3xl leading-none" aria-label="Close">×</button>
        </dialog>
      )}
      {images.length > 1 && (
        <div className="mt-3 grid grid-cols-5 gap-2.5">
          {images.map((img, i) => (
            <button
              key={img.src}
              type="button"
              aria-pressed={i === active}
              aria-label={`View photo ${i + 1} of ${images.length}`}
              onClick={() => setActive(i)}
              className={`relative aspect-square bg-white rounded-md overflow-hidden outline-2 outline-offset-2 ${i === active ? "outline-brand" : "outline-transparent hover:outline-brand/50"}`}
            >
              <Image src={img.src} alt={img.alt || name} fill sizes="(max-width:800px) 18vw, 10vw" className="object-contain" unoptimized />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
