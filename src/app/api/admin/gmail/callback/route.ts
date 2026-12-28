import { NextRequest, NextResponse } from "next/server";
import { authorize, finish, home, MailError } from "@/lib/gmail/session";

export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  try {
    const { cfg, binding } = authorize(request);
    if (!cfg) return new NextResponse(null, { status: 503, headers });
    const target = new URL(home, cfg.origin);
    const res = NextResponse.redirect(target, { status: 303, headers });
    try {
      await finish(request, { cfg, binding }, res);
    } catch (error) {
      const reason =
        error instanceof MailError && error.status === 403
          ? "account"
          : error instanceof MailError && error.status === 503
            ? "setup"
            : "denied";
      target.searchParams.set("gmailError", reason);
      res.headers.set("Location", target.href);
    }
    return res;
  } catch (error) {
    return new NextResponse(null, { status: error instanceof MailError ? error.status : 500, headers });
  }
}
