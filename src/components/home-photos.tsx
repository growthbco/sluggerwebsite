"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styles from "./team-home.module.css";

const teams = [
  { name: "Calesa Legends", file: "calesa-legends", position: "50% 5%", alt: "Calesa Township Legends in navy and white jerseys at the ballfield" },
  { name: "Kettering Bulldogs", file: "volleyball-bulldogs-team", position: "48% 45%", alt: "Kettering Bulldogs volleyball team in yellow jerseys with their libero in royal blue", href: "/custom-volleyball-uniforms" },
  { name: "Devils Flag\u00a0Football", file: "flag-football-devils-team", portrait: true, position: "50% 50%", alt: "The 2026 Coginchaug Devils youth flag football team in white, gray, royal blue and camouflage jerseys", href: "/custom-flag-football-uniforms" },
  { name: "Gutter Balls", file: "bowling", position: "50% 34%", alt: "Gutter Balls bowlers in matching blue and black team shirts" },
  { name: "Slugger ’90s", file: "softball", position: "49% 21%", alt: "Softball player wearing a bright Slugger ’90s jersey at the ballfield" },
  { name: "Mamba Baseball", file: "play", position: "40% 33%", alt: "Mamba Baseball player running from home plate" },
];

export function HomePhotos() {
  const frame = useRef<HTMLDivElement>(null);
  const touch = useRef<{x: number; y: number} | null>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(false);
  const [tabActive, setTabActive] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [userStarted, setUserStarted] = useState(false);
  const [failed, setFailed] = useState<number[]>([]);
  const stopped = paused || (reduceMotion && !userStarted);
  const available = teams.map((_, id) => id).filter(id => !failed.includes(id));
  const adjacent = (step: number) => available[(available.indexOf(index) + available.length + step) % available.length] ?? 0;
  const next = adjacent(1);
  const active = teams[index];

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    function motion() { setReduceMotion(query.matches); setUserStarted(false); }
    function visibility() { setTabActive(!document.hidden); }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    if (frame.current) observer.observe(frame.current);
    motion();
    visibility();
    query.addEventListener("change", motion);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      observer.disconnect();
      query.removeEventListener("change", motion);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  useEffect(() => {
    if (stopped || !visible || !tabActive || index === next) return;
    const timer = window.setTimeout(() => setIndex(next), 6000);
    return () => window.clearTimeout(timer);
  }, [index, next, stopped, visible, tabActive]);

  function choose(id: number) {
    setPaused(true);
    setIndex(id);
  }

  return (
    <div ref={frame} className={styles.photos} data-slide={active.file} role="region" aria-label="Teams in Slugger uniforms"
      onTouchStart={e => { touch.current = {x:e.touches[0].clientX, y:e.touches[0].clientY}; }}
      onTouchEnd={e => {
        if (!touch.current || !e.changedTouches[0]) return;
        const dx = e.changedTouches[0].clientX - touch.current.x;
        const dy = e.changedTouches[0].clientY - touch.current.y;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) choose(adjacent(dx < 0 ? 1 : -1));
        touch.current = null;
      }}>
      {teams.map((team, id) => (
        <Image key={team.file} fill src={`/sports/teams/${team.file}.webp`} alt={team.alt}
          preload={id === 0} fetchPriority={id === 0 ? "high" : "low"}
          sizes="(max-width: 660px) 100vw, (max-width: 1540px) 59vw, 900px"
          aria-hidden={index !== id}
          className={team.portrait ? `${styles.slide} ${styles.portrait}` : styles.slide}
          style={{ objectPosition: team.position, opacity: index === id ? 1 : 0 }}
          onError={() => {
            setFailed(prev => prev.includes(id) ? prev : [...prev, id]);
            if (index === id) setIndex(next);
          }} />
      ))}
      {available.length > 1 && <div className={styles.playback}>
        <span aria-live={stopped ? "polite" : "off"}>
          {active.href ? (
            <Link href={active.href} onFocus={() => setPaused(true)}>{active.name} <span aria-hidden="true">→</span></Link>
          ) : active.name}
        </span>
        <div className={styles.dots}>
          {available.map(id => (
            <button key={id} type="button" aria-label={`Show ${teams[id].name} photo`}
              aria-pressed={index === id} onClick={() => choose(id)} />
          ))}
        </div>
        <button type="button" className={styles.pause} aria-label={stopped ? "Play team photos" : "Pause team photos"}
          onClick={() => { setUserStarted(stopped); setPaused(!stopped); }}>
          {stopped ? "Play" : <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" fill="currentColor"><rect x="3" y="1" width="2.6" height="12" rx="1"/><rect x="8.4" y="1" width="2.6" height="12" rx="1"/></svg>}
        </button>
      </div>}
    </div>
  );
}
