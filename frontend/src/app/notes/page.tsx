"use client";

import { useEffect, useState } from "react";
import Link from "@/components/LocalLink";
import Navbar from "@/components/Navbar";
import RequireAuth from "@/components/RequireAuth";
import Sidebar from "@/components/Sidebar";
import { api, ApiError } from "@/lib/api";
import { downloadText } from "@/lib/calendar";
import { formatDateTime } from "@/lib/format";
import type { MeetingNote } from "@/lib/types";

/** Every My Notes entry the signed-in user saved, newest first. */
export default function NotesPage() {
  const [notes, setNotes] = useState<MeetingNote[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [openCode, setOpenCode] = useState<string | null>(null);

  useEffect(() => {
    api.listNotes()
      .then(setNotes)
      .catch(err => setError(err instanceof ApiError ? err.message : "Notes could not be loaded."))
      .finally(() => setLoading(false));
  }, []);

  function exportNote(note: MeetingNote) {
    const body = `${note.title}\n\nNotes\n${note.content || "(none)"}${note.transcript ? `\n\nTranscript\n${note.transcript}` : ""}\n`;
    downloadText(`${note.title.replace(/[^\w\- ]+/g, "").trim() || "meeting"}-notes.txt`, body);
  }

  return (
    <RequireAuth>
      <div className="min-h-screen bg-white text-zoom-dark">
        <Navbar />
        <div className="lg:grid lg:grid-cols-[clamp(215px,22vw,300px)_minmax(0,1fr)]">
          <Sidebar activeItem="Home" />
          <main className="min-w-0 px-5 pb-10 pt-7 sm:px-8">
            <h1 className="text-xl font-semibold">My Notes</h1>
            <p className="mt-1 text-sm text-zoom-grey">Notes you saved from your meetings.</p>
            {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
            {loading ? (
              <p className="mt-6 text-sm text-zoom-grey">Loading notes…</p>
            ) : notes.length === 0 ? (
              <p className="mt-6 rounded-xl border border-zoom-border px-4 py-6 text-sm text-zoom-grey">
                No notes yet. Open <strong>My Notes</strong> inside a meeting to write your first note.
              </p>
            ) : (
              <ul className="mt-6 space-y-3">
                {notes.map(note => (
                  <li key={note.meeting_code} className="rounded-xl border border-zoom-border p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <button type="button" onClick={() => setOpenCode(openCode === note.meeting_code ? null : note.meeting_code)} className="min-w-0 flex-1 text-left">
                        <span className="block truncate font-medium">{note.title}</span>
                        <span className="block text-xs text-zoom-grey">
                          {note.updated_at ? `Updated ${formatDateTime(note.updated_at)}` : "Not saved yet"}
                        </span>
                      </button>
                      <Link href={`/meetings/${note.meeting_code}`} className="text-sm text-zoom-blue hover:underline">Meeting</Link>
                      <button type="button" onClick={() => exportNote(note)} className="rounded-lg border border-zoom-border px-3 py-1.5 text-sm text-zoom-blue hover:bg-blue-50">Download</button>
                    </div>
                    {openCode === note.meeting_code && (
                      <div className="mt-3 space-y-3 text-sm">
                        <p className="whitespace-pre-wrap leading-6">{note.content || "(No notes written.)"}</p>
                        {note.transcript && (
                          <div>
                            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zoom-grey">Transcript</h2>
                            <p className="whitespace-pre-wrap leading-6 text-zoom-grey">{note.transcript}</p>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </main>
        </div>
      </div>
    </RequireAuth>
  );
}
