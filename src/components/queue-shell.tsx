import Link from "next/link";
import { AdminIcon } from "@/components/admin-icons";
import "./queue-shell.css";

const pages = [
  { key: "orders", href: "/admin/team-orders", title: "Team orders", icon: "box" },
  { key: "designs", href: "/admin/design-requests", title: "Design requests", icon: "pen" },
] as const;

type Page = typeof pages[number]["key"];

export function QueueNav({ page }: { page: Page }) {
  return (
    <nav className="sq-nav" aria-label="Order and design queues">
      {pages.map(({ key, href, title, icon }) => (
        <Link key={key} href={href} aria-current={page === key ? "page" : undefined}>
          <AdminIcon name={icon} className="size-4" />{title}
        </Link>
      ))}
    </nav>
  );
}

export function QueueShell({ page, children }: { page: Page; children: React.ReactNode }) {
  return <div className="sq-shell" data-queue={page}>{children}</div>;
}
