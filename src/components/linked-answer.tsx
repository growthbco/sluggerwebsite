import Link from "next/link";
import type { ReactNode } from "react";

export type LinkedFaq = {
  q: string;
  a: string;
  /** Exact phrases in the answer and their on-site destinations. */
  links?: Record<string, string>;
};

// Keep a single plain-text answer for both the page and the FAQ schema.
export function LinkedAnswer({ faq: { a, links } }: { faq: LinkedFaq }) {
  if (!links) return a;

  const phrases = Object.entries(links)
    .map(([label, href]) => ({ label, href, index: a.indexOf(label) }))
    .sort((first, second) => first.index - second.index);

  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const { label, href, index } of phrases) {
    if (!label || index < cursor || !/^\/(?![\\/])/.test(href)) continue;
    parts.push(a.slice(cursor, index));
    parts.push(
      <Link
        key={index}
        href={href}
        prefetch={false}
        className="text-brand underline underline-offset-2"
        style={{ display: "inline", marginTop: 0 }}
      >
        {label}
      </Link>,
    );
    cursor = index + label.length;
  }
  parts.push(a.slice(cursor));
  return <>{parts}</>;
}
