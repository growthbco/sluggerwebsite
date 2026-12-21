import { WorkspaceShell } from "@/components/workspace-shell";

export default function OrderLayout({children}: {children: React.ReactNode}) {
  return <WorkspaceShell>{children}</WorkspaceShell>;
}
