// OwnAi.tsx: run a reading on the AI app the reader already has.
// The prompt goes out by the share sheet or the clipboard, and the reply comes
// back by paste. No login, key or token for that app ever reaches Astra.
import React, { useState } from "react";
import { AI_APPS, canShare, copyText, readClipboard, sharePrompt } from "../lib/ownAi";
import { trackEvent } from "../api/client";

const APP_KEY = "aae.own_ai_app";

export const OwnAi: React.FC<{
  label: string;
  prompt: () => string;
  onReply: (text: string, app: string) => void;
}> = ({ label, prompt, onReply }) => {
  const [open, setOpen] = useState(false);
  const [app, setApp] = useState(() => {
    try { return localStorage.getItem(APP_KEY) ?? AI_APPS[0].name; } catch { return AI_APPS[0].name; }
  });
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  const chosen = AI_APPS.find((a) => a.name === app) ?? AI_APPS[0];

  const pick = (name: string) => {
    setApp(name);
    try { localStorage.setItem(APP_KEY, name); } catch { /* preference only */ }
  };
  const copyAndOpen = async () => {
    // Open first: a popup is only allowed while the tap is still being handled.
    const text = prompt();
    const copied = copyText(text);
    window.open(chosen.url, "_blank", "noopener");
    setNote(await copied
      ? `Copied. Paste it into ${chosen.name}, then copy the answer and come back.`
      : "Your browser blocked copying. Use Share instead.");
    trackEvent("own_ai_sent", { app: chosen.name, via: "copy" });
  };
  const share = async () => {
    if (await sharePrompt(prompt())) {
      setNote("Sent. Copy the answer when it is ready, then come back.");
      trackEvent("own_ai_sent", { app: chosen.name, via: "share" });
    }
  };
  const paste = async () => {
    const t = await readClipboard();
    if (t) setReply(t); else setNote("Press and hold in the box below to paste.");
  };
  const save = () => {
    onReply(reply.trim(), chosen.name);
    trackEvent("own_ai_reply", { app: chosen.name });
    setReply(""); setNote(""); setOpen(false);
  };

  if (!open) {
    return <button type="button" className="ghost own-ai-open" onClick={() => setOpen(true)}>✦ {label}</button>;
  }
  return (
    <section className="own-ai" aria-label={label}>
      <div className="own-ai-head">
        <b>{label}</b>
        <button type="button" className="ghost own-ai-close" aria-label="Close" onClick={() => setOpen(false)}>✕</button>
      </div>
      <p className="muted">
        Uses your own account with that app. Your placements and question are
        included; your birth date, time and place are not.
      </p>
      <label className="field">
        <span>1. Send it to</span>
        <select value={chosen.name} onChange={(e) => pick(e.target.value)}>
          {AI_APPS.map((a) => <option key={a.name}>{a.name}</option>)}
        </select>
      </label>
      <div className="own-ai-row">
        <button type="button" className="primary" onClick={() => void copyAndOpen()}>Copy and open {chosen.name}</button>
        {canShare() && <button type="button" className="ghost" onClick={() => void share()}>Share…</button>}
      </div>
      {note && <p className="own-ai-note" role="status">{note}</p>}
      <label className="field">
        <span>2. Paste its answer</span>
        <textarea rows={4} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Paste the answer here" />
      </label>
      <div className="own-ai-row">
        <button type="button" className="ghost" onClick={() => void paste()}>Paste</button>
        <button type="button" className="primary" disabled={!reply.trim()} onClick={save}>Save reading</button>
      </div>
    </section>
  );
};
