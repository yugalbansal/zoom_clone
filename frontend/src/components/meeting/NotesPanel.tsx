"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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

/** Append session lines to the stored transcript without duplicating the
 *  overlap when the panel is reopened in the same meeting. */
function mergeTranscript(stored: string, sessionLines: string[]): string {
  if (!sessionLines.length) return stored;
  if (!stored) return sessionLines.join("\n");
  const storedLines = stored.split("\n");
  let overlap = 0;
  const maxOverlap = Math.min(storedLines.length, sessionLines.length);
  for (let k = maxOverlap; k > 0; k--) {
    if (storedLines.slice(-k).join("\n") === sessionLines.slice(0, k).join("\n")) {
      overlap = k;
      break;
    }
  }
  return [...storedLines, ...sessionLines.slice(overlap)].join("\n");
}

/**
 * My Notes: personal notes for this meeting, saved to the account
 * automatically (debounced) and shown later on the meeting's page.
 *
 * Autosave only writes after a real change (an edit, or new transcript
 * lines) and merges with the stored transcript instead of replacing it,
 * so merely opening the panel can never wipe earlier notes. A pending
 * save is flushed when the panel closes.
 */
export default function NotesPanel({ code, title, transcript, useTranscript, onClose }: NotesPanelProps) {
  const [content, setContent] = useState("");
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading");
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const [storedTranscript, setStoredTranscript] = useState("");
  const savedContentRef = useRef("");
  const savedTranscriptRef = useRef("");
  const saveSeqRef = useRef(0);
  const latestRef = useRef({ content: "", transcript: "" });

  const mergedTranscript = useMemo(
    () => (useTranscript ? mergeTranscript(storedTranscript, transcript) : storedTranscript),
    [transcript, useTranscript, storedTranscript],
  );
  latestRef.current = { content, transcript: mergedTranscript };

  function load() {
    setLoadState("loading");
    api.getNotes(code)
      .then(note => {
        setContent(note.content);
        savedContentRef.current = note.content;
        setStoredTranscript(note.transcript ?? "");
        savedTranscriptRef.current = note.transcript ?? "";
        setLoadState("ready");
        setStatus("");
      })
      .catch(() => {
        // Never autosave over notes we failed to read.
        setLoadState("failed");
        setStatus("Notes could not be loaded.");
      });
  }

  useEffect(load, [code]);

  useEffect(() => {
    if (loadState !== "ready") return;
    if (content === savedContentRef.current && mergedTranscript === savedTranscriptRef.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const seq = ++saveSeqRef.current;
      setStatus("Saving…");
      api.saveNotes(code, content, mergedTranscript)
        .then(() => {
          if (seq !== saveSeqRef.current) return;
          savedContentRef.current = content;
          savedTranscriptRef.current = mergedTranscript;
          setStoredTranscript(mergedTranscript);
          setStatus(`Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
        })
        .catch(() => {
          if (seq === saveSeqRef.current) setStatus("Could not save. Your notes are kept here; edit to retry.");
        });
    }, 800);
    return () => clearTimeout(timer.current);
  }, [code, content, mergedTranscript, loadState]);

  // Flush a pending edit when the panel closes instead of dropping it
  // with the debounce timer.
  useEffect(() => () => {
    const { content: pendingContent, transcript: pendingTranscript } = latestRef.current;
    if (
      pendingContent !== savedContentRef.current ||
      pendingTranscript !== savedTranscriptRef.current
    ) {
      void api.saveNotes(code, pendingContent, pendingTranscript).catch(() => undefined);
    }
  }, [code]);

  function exportNotes() {
    const body = `${title}\n\nNotes\n${content || "(none)"}${mergedTranscript ? `\n\nTranscript\n${mergedTranscript}` : ""}\n`;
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
        disabled={loadState !== "ready"}
        maxLength={50000}
        onChange={event => setContent(event.target.value)}
        placeholder="Type your notes for this meeting…"
        className="min-h-[160px] flex-1 resize-none bg-transparent px-4 py-3 leading-6 outline-none placeholder:text-white/50"
      />
      {useTranscript && (
        <section className="max-h-[40%] shrink-0 overflow-y-auto border-t border-zoom-room-divider px-4 py-3">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-white/55">Transcript</h3>
          {mergedTranscript
            ? mergedTranscript.split("\n").map((line, index) => <p key={index} className="py-0.5 text-white/80">{line}</p>)
            : <p className="text-white/55">Turn on captions to add the meeting transcript to your notes.</p>}
        </section>
      )}
      <p className="shrink-0 border-t border-zoom-room-divider px-4 py-2 text-xs text-white/55">
        {status || "Notes save to your account automatically."}
        {loadState === "failed" && (
          <button type="button" onClick={load} className="ml-2 text-zoom-blue underline">Retry</button>
        )}
      </p>
    </aside>
  );
}
