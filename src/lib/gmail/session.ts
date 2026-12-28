import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE, parseSessionValue } from "@/lib/admin-auth";

export const MAILBOX = "apparel@sluggerathletics.com";
const scopes = ["gmail.readonly", "gmail.send"].map((s) => "https://www.googleapis.com/auth/" + s);
const flow = "sa_gmail_flow";
const grant = "sa_gmail";
const callbackPath = "/api/admin/gmail/callback";
export const home = "/admin/texts?tab=gmail";
export class MailError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export function config() {
  const client = process.env.GMAIL_CLIENT_ID?.trim();
  const secret = process.env.GMAIL_CLIENT_SECRET?.trim();
  const key = Buffer.from(process.env.GMAIL_SESSION_KEY || "", "base64");
  if (!client || !secret || key.length !== 32) return null;
  const origin = new URL(process.env.GMAIL_ORIGIN || "https://sluggerathletics.com").origin;
  if (!origin.startsWith("https://") && !/^http:\/\/localhost:\d+$/.test(origin)) return null;
  return { client, secret, key, origin, redirect: origin + callbackPath };
}
type Config = NonNullable<ReturnType<typeof config>>;
export function authorize(req: NextRequest) {
  const raw = req.cookies.get(ADMIN_COOKIE)?.value;
  const session = parseSessionValue(raw);
  if (!session || !raw) throw new MailError("Sign in to Slugger again.", 401);
  if (session.role !== "owner") throw new MailError("Only the owner can open Gmail.", 403);
  const cfg = config();
  if (req.method === "POST" && (!cfg || req.headers.get("origin") !== cfg.origin))
    throw new MailError("Open Gmail from your Slugger dashboard.", 403);
  return { cfg, binding: createHash("sha256").update(raw).digest("hex") };
}
type Session = { cfg: Config; binding: string };
function put(res: NextResponse, session: Session, name: string, data: object | null, seconds: number) {
  const { cfg, binding } = session;
  let value = "";
  if (data) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", cfg.key, iv);
    cipher.setAAD(Buffer.from([binding, name, cfg.client, cfg.origin, MAILBOX].join("|")));
    const body = JSON.stringify({ ...data, expires: Date.now() + seconds * 1000 });
    value = Buffer.concat([iv, cipher.update(body), cipher.final(), cipher.getAuthTag()]).toString(
      "base64url",
    );
    if (value.length > 3800) throw new MailError("Google session is too large. Reconnect Gmail.");
  }
  res.cookies.set(name, value, {
    httpOnly: true,
    secure: cfg.origin.startsWith("https:"),
    sameSite: "lax",
    path: "/api/admin/gmail",
    maxAge: data ? seconds : 0,
  });
}
function read(req: NextRequest, { cfg, binding }: Session, name: string) {
  try {
    const bytes = Buffer.from(req.cookies.get(name)?.value || "", "base64url");
    if (bytes.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", cfg.key, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from([binding, name, cfg.client, cfg.origin, MAILBOX].join("|")));
    decipher.setAuthTag(bytes.subarray(-16));
    const data = JSON.parse(
      Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString(),
    );
    return data.expires > Date.now() ? data : null;
  } catch {
    return null;
  }
}
export function start(session: Session, redirect: (url: URL) => NextResponse) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: session.cfg.client,
    redirect_uri: session.cfg.redirect,
    scope: scopes.join(" "),
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    login_hint: MAILBOX,
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  const response = redirect(url);
  put(response, session, flow, { state, verifier }, 600);
  return response;
}
async function exchange(cfg: Config, fields: Record<string, string>) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    body: new URLSearchParams({ client_id: cfg.client, client_secret: cfg.secret, ...fields }),
  });
  if (!response.ok)
    throw new MailError("Google authorization failed. Reconnect Gmail.", response.status === 400 ? 401 : 503);
  const token = z
    .object({
      access_token: z.string().min(1),
      refresh_token: z.string().optional(),
      expires_in: z.number().positive(),
      scope: z.string().optional(),
    })
    .parse(await response.json());
  if ((fields.code || token.scope) && !scopes.every((s) => token.scope?.split(" ").includes(s)))
    throw new MailError("Both read and send access are needed. Reconnect Gmail.", 401);
  return {
    access: token.access_token,
    refresh: token.refresh_token,
    until: Date.now() + token.expires_in * 1000,
  };
}
export async function finish(req: NextRequest, session: Session, res: NextResponse) {
  put(res, session, flow, null, 0);
  const attempt = read(req, session, flow);
  const params = req.nextUrl.searchParams;
  const code = params.get("code");
  if (!attempt || attempt.state !== params.get("state") || !code || params.has("error"))
    throw new MailError("Google connection canceled or expired.");
  const token = await exchange(session.cfg, {
    grant_type: "authorization_code",
    code,
    code_verifier: attempt.verifier,
    redirect_uri: session.cfg.redirect,
  });
  if (!token.refresh) throw new MailError("Reconnect Gmail.");
  const profile = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
    headers: { Authorization: "Bearer " + token.access },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!profile.ok) throw new MailError("Gmail is unavailable.", 503);
  if ((await profile.json()).emailAddress?.toLowerCase() !== MAILBOX)
    throw new MailError("Wrong mailbox.", 403);
  put(res, session, grant, token, 30 * 86400);
}
export function disconnect(res: NextResponse) {
  for (const name of [grant, flow]) {
    res.cookies.set(name, "", { httpOnly: true, path: "/api/admin/gmail", maxAge: 0 });
  }
}
export function connected(req: NextRequest, session: Session) {
  return Boolean(read(req, session, grant)?.refresh);
}
export async function credentials(req: NextRequest, session: Session) {
  const saved = read(req, session, grant);
  if (!saved?.refresh) throw new MailError("Please reconnect Gmail.", 401);
  if (saved.until > Date.now() + 60000) return { access: String(saved.access), update: () => {} };
  const fresh = await exchange(session.cfg, { grant_type: "refresh_token", refresh_token: saved.refresh });
  return {
    access: fresh.access,
    update: (res: NextResponse) =>
      put(
        res,
        session,
        grant,
        { ...fresh, refresh: fresh.refresh || saved.refresh },
        Math.max(1, Math.ceil((saved.expires - Date.now()) / 1000)),
      ),
  };
}
