import { HomeNav } from "@/components/home-nav";
import { SPORT_PAGES } from "@/lib/sport-pages";

// Resolve the full catalog on the server. Only the link names and paths
// need to travel to the interactive menu.
const uniforms = [
  { href: "/team-uniforms", label: "All team uniforms" },
  ...[
    ...SPORT_PAGES.map(({ sport, slug }) => ({ href: "/" + slug, label: sport })),
    { href: "/custom-kickball-jerseys", label: "Kickball" },
  ].sort((a, b) => a.label.localeCompare(b.label)),
];

export function SiteHeader() {
  return <HomeNav uniforms={uniforms} />;
}
