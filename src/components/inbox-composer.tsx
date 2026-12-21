"use client";

import { useRef } from "react";
import Image from "next/image";
import { upload } from "@vercel/blob/client";
import { DropZone } from "./drop-zone";
import { SmsSchedule, useSmsSchedule } from "./sms-schedule";
import { useThreadState } from "./use-thread-state";
import "./inbox-composer.css";

type Delivery = "sms" | "whatsapp";
type Action = "send" | "draft" | "upload";
type Props = {
  channel: "sms" | "email";
  id: string;
  contact: string;
  manageToken: string | null;
  sender: string;
  preferred: Delivery;
  onSent: () => void;
};

const imageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];

async function post(path: string, payload: unknown) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result?.error || "Request failed.");
  return result;
}

export function InboxComposer({ channel, id, contact, manageToken, sender, preferred, onSent }: Props) {
  const thread = channel + ":" + id;
  const [note, setNote] = useThreadState(thread, false);
  const [delivery, setDelivery] = useThreadState<Delivery | null>(thread, null);
  const via = delivery ?? preferred;
  const key = thread + ":" + (note ? "note" : channel === "email" ? "email" : via);
  const schedule = useSmsSchedule(key);
  const [draft, setDraft] = useThreadState(key, "");
  const [images, setImages] = useThreadState<string[]>(key, []);
  const [pending, setPending] = useThreadState<Action | null>(key, null);
  const [error, setError] = useThreadState(key, "");
  const locks = useRef(new Set<string>());
  const picker = useRef<HTMLInputElement>(null);
  const email = channel === "email";
  const design = "/api/design-request/" + encodeURIComponent(manageToken ?? "");
  const unavailable = !id || (email && !note && !manageToken);
  const limit = email ? 2000 : 1500;
  const body = draft.trim();
  const canSend = schedule.valid && !unavailable && !pending && draft.length <= limit && (body || images.length);
  const destination = email ? "email" : via === "whatsapp" ? "WhatsApp" : "SMS";

  // Capture all destinations and setters from the initiating render. Keep other
  // threads usable while blocking overlapping operations on this draft.
  async function run(action: Action, task: () => Promise<void>) {
    if (unavailable || pending || locks.current.has(key)) return;
    locks.current.add(key);
    setPending(action);
    setError("");
    if (!email && !note) setDelivery(via);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Check the conversation before retrying.");
    } finally {
      locks.current.delete(key);
      setPending(null);
    }
  }

  function send() {
    if (!canSend) return;
    void run("send", async () => {
      if (schedule.slot) {
        await schedule.enqueue({ phone: id, body, mediaUrls: images });
      } else if (email && note) {
        await post("/api/admin/inbox-state", { channel, id, body });
      } else if (email) {
        await post(design + "/message", { text: body, name: sender, attachments: images });
      } else {
        await post("/api/admin/sms", { phone: id, body, channel: via, note, mediaUrls: note ? [] : images });
      }
      setDraft("");
      setImages([]);
      onSent();
    });
  }

  function suggest() {
    if (note) return;
    void run("draft", async () => {
      const direction = body || undefined;
      const result = email
        ? await post(design + "/suggest-reply", { name: sender, direction })
        : await post("/api/admin/sms/draft", { phone: id, direction });
      const suggestion = result?.draft;
      if (typeof suggestion !== "string" || !suggestion.trim()) throw new Error("No draft returned. Try again.");
      setDraft(current => current === draft ? suggestion : current);
    });
  }

  function attach(files: FileList) {
    if (note || !files.length) return;
    const batch = Array.from(files);
    void run("upload", async () => {
      if (batch.length + images.length > 10) throw new Error("Attach up to 10 images per reply.");
      const mb = email ? 8 : 5;
      for (const file of batch) {
        if (!imageTypes.includes(file.type)) throw new Error("Choose a JPEG, PNG, WebP or GIF image.");
        if (file.size > mb * 1024 * 1024) throw new Error(file.name + " exceeds " + mb + " MB.");
      }
      for (const file of batch) {
        const path = (email ? "design-media/" : "sms-media/") + Date.now() + "-" + (file.name || "image.jpg");
        const { url } = await upload(path, file, { access: "public", handleUploadUrl: "/api/design-request/upload" });
        setImages(current => [...current, url]);
      }
    });
  }

  return (
    <section className="v2-compose" data-private={note} aria-label={"Compose for " + contact}>
      <div className="v2-compose-row">
        <button type="button" aria-pressed={!note} onClick={() => setNote(false)}>Reply</button>
        <button type="button" aria-pressed={note} onClick={() => setNote(true)}>Private note</button>
        {!note && (email ? <small className="v2-compose-via">Email</small> : (
          <select className="v2-compose-via" aria-label="Reply channel" value={via} disabled={!!pending}
            onChange={event => setDelivery(event.target.value === "whatsapp" ? "whatsapp" : "sms")}>
            <option value="sms">SMS</option>
            <option value="whatsapp">WhatsApp</option>
          </select>
        ))}
      </div>
      <DropZone key={key} onFiles={attach} disabled={note || unavailable || !!pending}>
        <textarea rows={3} value={draft}
          aria-label={note ? "Private staff note" : "Reply to " + contact}
          placeholder={note ? "Only visible to staff…" : "Reply to " + contact + "…"}
          readOnly={pending === "send"}
          onChange={event => {
            if (!email && !note) setDelivery(via);
            setDraft(event.target.value);
          }}
          onPaste={event => {
            if (!note && event.clipboardData.files.length) {
              event.preventDefault();
              attach(event.clipboardData.files);
            }
          }}
          onKeyDown={event => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (!event.repeat) send();
            }
          }}
        />
      </DropZone>
      {!note && images.length > 0 && (
        <div className="v2-compose-images">
          {images.map((src, index) => (
            <div key={src}>
              <a href={src} target="_blank" rel="noopener noreferrer">
                <Image unoptimized src={src} width={42} height={42} alt={"Preview attachment " + (index + 1)} />
              </a>
              <button type="button" aria-label={"Remove attachment " + (index + 1)} disabled={!!pending}
                onClick={() => setImages(current => current.filter(url => url !== src))}>×</button>
            </div>
          ))}
        </div>
      )}
      {!email && !note && via === "sms" && id && (
        <SmsSchedule schedule={schedule} phone={id} disabled={!!pending} onChoose={() => {
          setDelivery("sms");
          setError("");
        }} />
      )}
      {unavailable && <p role="status">Waiting for conversation details to enable replies…</p>}
      {error && <p role="alert">{error}</p>}
      {draft.length > limit && <p role="alert">Shorten this message by {draft.length - limit} characters.</p>}
      <div className="v2-compose-row">
        {note ? <small>Staff only</small> : (
          <>
            <input key={key} type="file" hidden multiple accept={imageTypes.join(",")} ref={picker}
              onChange={event => {
                if (event.target.files) attach(event.target.files);
                event.target.value = "";
              }} />
            <button type="button" disabled={!!pending || unavailable || images.length >= 10}
              title="Attach images" onClick={() => picker.current?.click()}>
              {pending === "upload" ? "Uploading…" : "Attach"}
            </button>
            <button type="button" disabled={!!pending || unavailable} onClick={suggest}
              title="Draft a reply using AI. Review and edit it before sending.">
              {pending === "draft" ? "Drafting…" : "✦ Draft reply"}
            </button>
          </>
        )}
        <button key={key} type="button" className="v2-compose-send" disabled={!canSend} onClick={send}>
          {schedule.slot ? pending === "send" ? "Scheduling…" : "Schedule SMS" :
            pending === "send" ? note ? "Saving…" : "Sending…" : note ? "Save note" : "Send " + destination}
        </button>
      </div>
    </section>
  );
}
