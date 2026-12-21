import { cookies } from "next/headers";
import { Workspace } from "./workspace";

export async function WorkspaceShell({children, admin}: {children: React.ReactNode; admin?: boolean}) {
  const dark = (await cookies()).get("slugger-workspace")?.value === "dark";
  return <Workspace initialDark={dark} admin={admin}>{children}</Workspace>;
}
