"use client";

import { useEffect, useId, useRef, useState } from "react";
import { trackLead } from "@/lib/marketing-analytics";
import { upload } from "@vercel/blob/client";
import { SmsConsentNote } from "@/components/sms-consent";
import { loadRememberedContact, saveRememberedContact } from "@/lib/remembered-contact";
import {
  CONTACT_ATTACHMENT_ACCEPT,
  MAX_CONTACT_ATTACHMENTS,
  MAX_CONTACT_ATTACHMENT_BYTES,
  contactFileError,
  contactFileType,
  contactUploadPath,
  type ContactAttachment,
} from "@/lib/contact-attachments";

const SUBJECTS = ["Team order", "Custom design / quote", "Order status", "Delivery or order problem", "Returns & exchanges", "Something else"];

type AttachmentUpload = {
  id: string;
  file: File;
  status: "pending" | "uploading" | "ready" | "failed";
  url?: string;
  error?: string;
};

export function ContactForm({ initialSubject, initialMessage }: { initialSubject?: string; initialMessage?: string } = {}) {
  const formId = useId();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [subject, setSubject] = useState(SUBJECTS.includes(initialSubject ?? "") ? initialSubject! : SUBJECTS[0]);
  const [message, setMessage] = useState(initialMessage ?? "");
  const [status, setStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const [files, setFiles] = useState<AttachmentUpload[]>([]);
  const [selectionError, setSelectionError] = useState("");
  const [sentFileCount, setSentFileCount] = useState(0);
  const uploadControllers = useRef(new Map<string, AbortController>());
  const sending = useRef(false);

  useEffect(() => {
    const controllers = uploadControllers.current;
    return () => {
      for (const controller of controllers.values()) controller.abort();
      controllers.clear();
    };
  }, []);

  // Prefill for returning visitors (stored in their own browser only).
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const saved = loadRememberedContact();
      if (saved) {
        setName((v) => v || saved.name);
        setEmail((v) => v || saved.email);
        setPhone((v) => v || saved.phone);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const inputCls =
    "w-full bg-steel border border-line px-3 py-2.5 text-foreground placeholder:text-muted/60 focus:border-brand focus:outline-none";

  async function uploadFile(item: AttachmentUpload) {
    if (sending.current || uploadControllers.current.has(item.id)) return;
    const validationError = contactFileError(item.file);
    if (validationError) {
      setFiles((current) => current.map((file) => file.id === item.id
        ? { ...file, status: "failed", error: validationError }
        : file));
      return;
    }

    const controller = new AbortController();
    uploadControllers.current.set(item.id, controller);
    setFiles((current) => current.map((file) => file.id === item.id
      ? { ...file, status: "uploading", error: undefined }
      : file));
    try {
      const blob = await upload(contactUploadPath(item.file.name), item.file, {
        access: "public",
        handleUploadUrl: "/api/contact/upload",
        contentType: contactFileType(item.file),
        abortSignal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setFiles((current) => current.map((file) => file.id === item.id
        ? { ...file, status: "ready", url: blob.url, error: undefined }
        : file));
    } catch (e) {
      if (controller.signal.aborted) return;
      setFiles((current) => current.map((file) => file.id === item.id
        ? { ...file, status: "failed", error: e instanceof Error ? e.message : "Upload failed. Please retry." }
        : file));
    } finally {
      uploadControllers.current.delete(item.id);
    }
  }

  function chooseFiles(selected: FileList | null) {
    if (!selected?.length || sending.current) return;
    const remaining = MAX_CONTACT_ATTACHMENTS - files.length;
    if (selected.length > remaining) {
      setSelectionError(`You can attach up to ${MAX_CONTACT_ATTACHMENTS} files. Choose ${remaining} or fewer new files. None of the files in this selection were added.`);
      return;
    }
    setSelectionError("");
    const added: AttachmentUpload[] = Array.from(selected).map((file) => ({
      id: crypto.randomUUID(),
      file,
      status: "pending",
    }));
    setFiles((current) => [...current, ...added]);
    for (const file of added) void uploadFile(file);
  }

  function removeFile(id: string) {
    if (sending.current) return;
    uploadControllers.current.get(id)?.abort();
    uploadControllers.current.delete(id);
    setFiles((current) => current.filter((file) => file.id !== id));
    setSelectionError("");
  }

  const hasIncompleteFiles = files.some((file) => file.status !== "ready");

  async function submit() {
    if (sending.current || hasIncompleteFiles || selectionError) return;
    sending.current = true;
    setStatus("sending");
    setError("");
    const attachments: ContactAttachment[] = files.map((file) => ({ name: file.file.name.slice(0, 160), url: file.url! }));
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, phone, subject, message, attachments }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.ok !== true || (data.emailed !== true && data.notified !== true)) {
        throw new Error(typeof data?.error === "string" ? data.error : "Could not send your message. Please try again.");
      }
      if (subject === "Team order" || subject === "Custom design / quote") trackLead("contact_quote");
      setSentFileCount(attachments.length);
      setStatus("done");
      saveRememberedContact({ name, email, phone });
    } catch (e) {
      setStatus("error");
      setError(e instanceof Error ? e.message : "Could not send your message. Please try again.");
    } finally {
      sending.current = false;
    }
  }

  if (status === "done") {
    return (
      <div role="status" className="bg-steel border border-line p-8 text-center">
        <div className="mx-auto h-12 w-12 grid place-items-center clip-slant bg-brand text-on-brand display text-xl">✓</div>
        <h2 className="display text-2xl text-foreground mt-4">Message sent, {name || "thanks"}!</h2>
        <p className="mt-3 text-foreground">{sentFileCount} {sentFileCount === 1 ? "file" : "files"} included.</p>
        <p className="mt-3 text-muted">We&apos;ll get back to you within one business day.</p>
      </div>
    );
  }

  return (
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <fieldset disabled={status === "sending"} className="min-w-0 space-y-4">
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${formId}-name`} className="display text-sm text-foreground">Name *</label>
          <input id={`${formId}-name`} required autoComplete="name" className={`mt-2 ${inputCls}`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
        </div>
        <div>
          <label htmlFor={`${formId}-email`} className="display text-sm text-foreground">Email *</label>
          <input id={`${formId}-email`} required autoComplete="email" className={`mt-2 ${inputCls}`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" />
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${formId}-phone`} className="display text-sm text-foreground">Phone <span className="text-muted normal-case">(optional)</span></label>
          <input id={`${formId}-phone`} autoComplete="tel" className={`mt-2 ${inputCls}`} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(352) 414-7270" />
        </div>
        <div>
          <label htmlFor={`${formId}-subject`} className="display text-sm text-foreground">What&apos;s this about?</label>
          <select id={`${formId}-subject`} className={`mt-2 ${inputCls}`} value={subject} onChange={(e) => setSubject(e.target.value)}>
            {SUBJECTS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div className="sm:col-span-2">
          <SmsConsentNote />
        </div>
      </div>

      <div>
        <label htmlFor={`${formId}-message`} className="display text-sm text-foreground">Message *</label>
        <textarea
          id={`${formId}-message`}
          required
          className={`mt-2 ${inputCls} min-h-32 resize-y`}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Tell us about your team, your idea, or your question."
        />
      </div>

      <div>
        <label htmlFor={`${formId}-files`} className="display text-sm text-foreground">Photos or design files <span className="text-muted normal-case">(optional)</span></label>
        <p id={`${formId}-file-help`} className="mt-2 text-sm text-muted">
          Up to {MAX_CONTACT_ATTACHMENTS} files, {MAX_CONTACT_ATTACHMENT_BYTES / (1024 * 1024)}MB each. JPEG, PNG, WebP, GIF, HEIC, HEIF, or PDF.
        </p>
        <input
          id={`${formId}-files`}
          type="file"
          multiple
          accept={CONTACT_ATTACHMENT_ACCEPT}
          aria-describedby={`${formId}-file-help`}
          disabled={files.length >= MAX_CONTACT_ATTACHMENTS}
          className="mt-3 block w-full min-w-0 text-sm text-foreground file:mr-3 file:cursor-pointer file:border file:border-line file:bg-steel file:px-3 file:py-2 file:text-foreground disabled:opacity-60"
          onChange={(event) => {
            chooseFiles(event.target.files);
            event.target.value = "";
          }}
        />
        {selectionError && (
          <div className="mt-3 text-sm">
            <p role="alert" className="text-red-400">{selectionError}</p>
            <button type="button" onClick={() => setSelectionError("")} className="mt-1 min-h-11 text-foreground underline underline-offset-2">Continue without adding these files</button>
          </div>
        )}
        {files.length > 0 && (
          <ul className="mt-3 space-y-2" aria-label="Selected attachments">
            {files.map((file) => (
              <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 border border-line bg-steel p-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="break-all text-sm text-foreground">{file.file.name}</p>
                  <p role="status" className={`mt-1 break-words text-xs ${file.status === "failed" ? "text-red-400" : "text-muted"}`}>
                    <span className="sr-only">{file.file.name}: </span>
                    {file.status === "ready" ? "Ready to send" : file.status === "failed" ? `Upload failed: ${file.error}` : file.status === "pending" ? "Waiting to upload…" : "Uploading…"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  {file.status === "ready" && file.url && <a href={file.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${file.file.name}`} className="inline-flex min-h-11 items-center text-brand underline underline-offset-2">Open</a>}
                  {file.status === "failed" && <button type="button" onClick={() => void uploadFile(file)} aria-label={`Retry ${file.file.name}`} className="min-h-11 text-brand underline underline-offset-2">Retry</button>}
                  <button type="button" onClick={() => removeFile(file.id)} aria-label={`Remove ${file.file.name}`} className="min-h-11 text-foreground underline underline-offset-2">Remove</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {hasIncompleteFiles && <p className="mt-2 text-sm text-muted">Wait for uploads to finish. Retry or remove any failed files before sending.</p>}
      </div>

      {status === "error" && <p role="alert" className="text-sm text-red-400">{error}</p>}

      <button
        type="submit"
        disabled={status === "sending" || !name.trim() || !email.trim() || !message.trim() || hasIncompleteFiles || Boolean(selectionError)}
        className="w-full clip-slant bg-brand hover:bg-brand-dark text-on-brand display text-lg py-3.5 transition-colors disabled:opacity-60"
      >
        {status === "sending" ? "Sending…" : "Send Message"}
      </button>
      </fieldset>
    </form>
  );
}
