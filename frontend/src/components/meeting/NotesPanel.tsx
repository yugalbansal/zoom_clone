"use client";

import { useEffect, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import { api } from "@/lib/api";
import { downloadText } from "@/lib/calendar";

interface NotesPanelProps {
  code: string;
  title: string;
  /** Final caption lines ("Speaker: text") collected during the meeting. */
  transcript: string[];
  useTranscript: boolean;
  onClose: () => void;
}

/**
 * My Notes: personal notes for this meeting, saved to the account
 * automatically (debounced) and shown later on the meeting's page.
 */
export default function NotesPanel({ code, title, transcript, useTranscript, onClose }: NotesPanelProps) {
  const [content, setContent] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const transcriptText = useTranscript ? transcript.join("\n") : "";

  useEffect(() => {
    api.getNotes(code)
      .then(note => setContent(note.content))
      .catch(() => setStatus("Notes could not be loaded."))
      .finally(() => setLoaded(true));
  }, [code]);

  useEffect(() => {
    if (!loaded) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setStatus("Saving…");
      api.saveNotes(code, content, transcriptText)
        .then(() => setStatus(`Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`))
        .catch(() => setStatus("Could not save. Your notes are kept here; edit to retry."));
    }, 800);
    return () => clearTimeout(timer.current);
  }, [code, content, transcriptText, loaded]);

  function exportNotes() {
    const body = `${title}\n\nNotes\n${content || "(none)"}${transcriptText ? `\n\nTranscript\n${transcriptText}` : ""}\n`;
    downloadText(`${title.replace(/[^\w\- ]+/g, "").trim() || "meeting"}-notes.txt`, body);
  }

  return (
    <aside aria-label="My Notes" className="absolute inset-y-1 right-0 z-30 flex w-full max-w-[398px] shrink-0 flex-col overflow-hidden rounded-2xl border border-zoom-room-divider bg-zoom-room-panel text-sm text-white md:static md:my-1 md:w-[398px]">
      <header className="relative flex h-12 shrink-0 items-center justify-center border-b border-zoom-room-divider font-semibold">
        My Notes
        <button type="button" aria-label="Download notes" onClick={exportNotes} className="absolute left-3 rounded p-1 text-white/75 hover:bg-white/10"><Download size={16} /></button>
        <button type="button" aria-label="Close notes" onClick={onClose} className="absolute right-3 rounded p-1 text-white/75 hover:bg-white/10"><X size={18} /></button>
      </header>
      <textarea
        aria-label="Meeting notes"
        value={content}
        disabled={!loaded}
        maxLength={50000}
        onChange={event => setContent(event.target.value)}
        placeholder="Type your notes for this meeting…"
        className="min-h-[160px] flex-1 resize-none bg-transparent px-4 py-3 leading-6 outline-none placeholder:text-white/50"
      />
      {useTranscript && (
        <section className="max-h-[40%] shrink-0 overflow-y-auto border-t border-zoom-room-divider px-4 py-3">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-white/55">Transcript</h3>
          {transcript.length
            ? transcript.map((line, index) => <p key={index} className="py-0.5 text-white/80">{line}</p>)
            : <p className="text-white/55">Turn on captions to add the meeting transcript to your notes.</p>}
        </section>
      )}
      <p className="shrink-0 border-t border-zoom-room-divider px-4 py-2 text-xs text-white/55">{status || "Notes save to your account automatically."}</p>
    </aside>
  );
}
