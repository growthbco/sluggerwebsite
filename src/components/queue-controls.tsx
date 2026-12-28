"use client";

import { useId, useRef, useState, type ReactNode } from "react";

// Both queues keep the same controls and detail components mounted across
// widths. Folding can fire several resizes, including while editing a draft.
export function QueueControls({ label, filters, children, active, filtersClass, toolsClass }: {
  label: string;
  filters: ReactNode;
  children: ReactNode;
  active: boolean;
  filtersClass: string;
  toolsClass: string;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const rail = useRef<HTMLElement>(null);
  function toggle() {
    setExpanded(!expanded);
    if (expanded) requestAnimationFrame(() => {
      rail.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: "nearest", block: "nearest" });
    });
  }
  return <div className="sq-controls" data-expanded={expanded}>
    <div className="sq-controls-row">
      <nav ref={rail} className={filtersClass} aria-label={label} onClick={event => {
        const button = (event.target as HTMLElement).closest("button");
        if (button && event.currentTarget.scrollWidth > event.currentTarget.clientWidth) {
          button.scrollIntoView({ inline: "nearest", block: "nearest" });
        }
      }}>{filters}</nav>
      <button className="sq-refine" type="button" aria-label="Filter and sort" title="Filter and sort"
        data-active={active} aria-controls={id} aria-expanded={expanded} onClick={toggle}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>
        </svg>
      </button>
    </div>
    <div id={id} className={toolsClass}>{children}</div>
  </div>;
}

export function useQueuePanels(setSelected: (id: string) => void, reset: (page: number) => void, currentPage: number) {
  const list = useRef<HTMLElement>(null);
  const panel = useRef<HTMLElement>(null);

  function select(id: string) {
    setSelected(id);
    requestAnimationFrame(() => {
      const detail = panel.current;
      if (!detail) return;
      detail.scrollTop = 0;
      if (list.current?.offsetWidth === 0) {
        detail.focus({ preventScroll: true });
        detail.scrollIntoView({ block: "start" });
      } else if (detail.getBoundingClientRect().top < 0) {
        detail.scrollIntoView({ block: "start" });
      }
    });
  }

  function back() {
    const button = list.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]:is([data-request],[data-order])');
    reset(currentPage);
    requestAnimationFrame(() => {
      button?.focus({ preventScroll: true });
      button?.scrollIntoView({ block: "nearest" });
    });
  }
  return { list, panel, select, back };
}
