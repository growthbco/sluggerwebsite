"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

function TextSupport() {
  return <a className="whitespace-nowrap text-brand underline" href="sms:+13524147270">text (352) 414-7270</a>;
}

export function PortalRequestForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(false);
  const [request, setRequest] = useState<"idle" | "requested" | "delayed">("idle");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit() {
    if (!email.trim() || busy) return;
    setBusy(true);
    setErr("");
    try {
      if (usePassword) {
        const r = await fetch("/api/portal/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim(), password }),
        });
        const d = await r.json();
        if (!r.ok) { setErr(d.error || "Something went wrong"); return; }
        router.push(`/portal/${d.token}`);
        return;
      }
      const r = await fetch("/api/portal/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) {
        setErr(r.status === 400 ? "Enter a valid email address." : "We couldn’t process your request. Please try again later.");
        return;
      }
      setRequest(d.delayed ? "delayed" : "requested");
    } catch {
      setErr("Connection problem - try again.");
    } finally {
      setBusy(false);
    }
  }

  if (request !== "idle") {
    return (
      <div className="bg-steel border border-line p-6">
        <h2 role="status" className="display text-xl text-foreground">
          {request === "delayed" ? "Email links may be delayed" : "Portal link requested"}
        </h2>
        <p className="mt-2 text-muted">
          If you used <strong className="text-foreground break-all">{email.trim()}</strong> to order or request a design,
          look for &ldquo;Your Slugger Athletics orders&rdquo; in your inbox or spam folder. Links expire 45 minutes after you request them.
        </p>
        <p className="mt-3 text-sm text-muted">
          {request === "delayed"
            ? "If your link doesn’t arrive, please try again later or "
            : "Nothing after a few minutes? Double-check your email address, try again later or "}
          <TextSupport /> for help.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-5">
          <button type="button" onClick={() => { setUsePassword(true); setRequest("idle"); }}
            className="min-h-11 rounded bg-brand hover:bg-brand-dark text-on-brand display px-4 py-2">
            Log in with a password
          </button>
          <button type="button" onClick={() => setRequest("idle")} className="min-h-11 text-sm text-brand hover:underline">
            Request another link
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="bg-steel border border-line p-6"
      onSubmit={(event) => { event.preventDefault(); void submit(); }}
    >
      <label htmlFor="portal-email" className="display text-sm text-foreground">Your email</label>
      <p className="text-sm text-muted mt-1">
        {usePassword
          ? "Log in with the password you set on your portal."
          : "Use the email from your order or design request. No password needed."}
      </p>
      <div className="mt-3 flex flex-col gap-2">
        <input
          id="portal-email"
          name="email"
          type="email"
          disabled={busy}
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@email.com"
          className="min-h-11 w-full bg-ink border border-line px-3 py-2.5 text-base sm:text-sm text-foreground placeholder:text-muted/60 focus:border-brand focus:outline-none"
        />
        {usePassword && (
          <div>
            <label htmlFor="portal-password" className="sr-only">Password</label>
            <input
              id="portal-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your password"
              className="min-h-11 w-full bg-ink border border-line px-3 py-2.5 text-base sm:text-sm text-foreground placeholder:text-muted/60 focus:border-brand focus:outline-none"
            />
          </div>
        )}
        <button
          type="submit"
          disabled={busy || !email.trim() || (usePassword && !password)}
          className="min-h-11 rounded bg-brand hover:bg-brand-dark text-on-brand display px-6 py-2.5 disabled:opacity-50"
        >
          {busy ? (usePassword ? "Logging in…" : "Requesting…") : usePassword ? "Log in" : "Request a portal link"}
        </button>
      </div>
      {err && <p role="alert" className="mt-2 text-sm text-red-400">
        {err} <span className="text-muted">For help, <TextSupport />.</span>
      </p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => { setUsePassword(!usePassword); setErr(""); }}
        className="mt-4 min-h-11 text-sm text-brand hover:underline"
      >
        {usePassword ? "Email me a link instead (no password)" : "Have a password? Log in instead"}
      </button>
    </form>
  );
}
