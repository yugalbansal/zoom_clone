"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import Sidebar from "@/components/Sidebar";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { summarise } from "@/lib/summary";
import type { MeetingNote } from "@/lib/types";

/** Meetings with a transcript or notes, each opening its AI summary. */
export default function SummariesPage() {
  const [notes, setNotes] = useState<MeetingNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openCode, setOpenCode] = useState<string | null>(null);

  useEffect(() => {
    api
      .listNotes()
      .then(rows => setNotes(rows.filter(row => row.transcript.trim() || row.content.trim())))
      .catch(err => setError(err instanceof ApiError ? err.message : "Could not load summaries."))
      .finally(() => setLoading(false));
  }, []);

  const open = useMemo(() => notes.find(note => note.meeting_code === openCode) ?? null, [notes, openCode]);
  const summary = useMemo(() => {
    if (!open) return null;
    const lines = open.transcript.split("\n").map(line => line.trim()).filter(Boolean);
    return lines.length ? summarise(lines) : null;
  }, [open]);

  return (
    <div className="min-h-screen bg-white text-zoom-dark">
      <Navbar />
      <div className="lg:grid lg:grid-cols-[clamp(215px,22vw,300px)_minmax(0,1fr)]">
        <Sidebar activeItem="Summaries" />
        <main className="min-w-0 px-5 py-8 sm:px-8">
          <h1 className="text-2xl font-semibold">Summaries</h1>
          <p className="mt-1 text-sm text-zoom-grey">AI summaries built from your meeting transcripts and notes.</p>
          {loading && <p role="status" className="mt-6 text-sm text-zoom-grey">Loading summaries…</p>}
          {error && <p role="alert" className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {!loading && !error && notes.length === 0 && (
            <p className="mt-6 text-sm text-zoom-grey">
              No summaries yet. Turn on captions in a meeting and take notes — the transcript becomes a summary here.{" "}
              <Link href="/notes" className="font-semibold text-zoom-blue hover:underline">Open My Notes</Link>
            </p>
          )}
          <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
            <ul className="divide-y divide-zoom-border rounded-2xl border border-zoom-border">
              {notes.map(note => (
                <li key={note.meeting_code}>
                  <button
                    type="button"
                    onClick={() => setOpenCode(note.meeting_code)}
                    className={`block w-full px-4 py-3 text-left hover:bg-blue-50 ${openCode === note.meeting_code ? "bg-blue-50" : ""}`}
                  >
                    <span className="block break-words font-semibold">{note.title}</span>
                    <span className="mt-0.5 block text-sm text-zoom-grey">{note.updated_at ? formatDateTime(note.updated_at) : ""}</span>
                    <span className="mt-0.5 block text-xs text-zoom-grey">
                      {note.transcript.trim() ? "Transcript summary" : "Notes"} · Meeting ID {note.meeting_code}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="min-w-0">
              {open ? (
                <article className="rounded-2xl border border-zoom-border p-5">
                  <h2 className="break-words text-lg font-semibold">{open.title}</h2>
                  <p className="mt-1 text-sm text-zoom-grey">{open.updated_at ? formatDateTime(open.updated_at) : ""}</p>
                  {summary ? (
                    <>
                      <h3 className="mt-5 font-semibold">Summary</h3>
                      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
                        {summary.keyPoints.map((point, index) => <li key={index}>{point}</li>)}
                      </ul>
                      {summary.actionItems.length > 0 && (
                        <>
                          <h3 className="mt-5 font-semibold">Action items</h3>
                          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
                            {summary.actionItems.map((item, index) => <li key={index}>{item}</li>)}
                          </ul>
                        </>
                      )}
                      <h3 className="mt-5 font-semibold">Transcript</h3>
                      <p className="mt-2 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl bg-zoom-work-bg p-4 text-sm text-zoom-grey">{open.transcript}</p>
                    </>
                  ) : (
                    <>
                      <h3 className="mt-5 font-semibold">Notes</h3>
                      <p className="mt-2 whitespace-pre-wrap text-sm">{open.content}</p>
                      <p className="mt-3 text-sm text-zoom-grey">No transcript was captured for this meeting, so there is no AI summary. Captions build the transcript during the meeting.</p>
                    </>
                  )}
                  <div className="mt-5 flex flex-wrap gap-2">
                    <Link href={`/meetings/${open.meeting_code}`} className="rounded-full border border-zoom-border px-4 py-1.5 text-sm font-medium hover:bg-zoom-light">Meeting details</Link>
                    <Link href="/notes" className="rounded-full border border-zoom-border px-4 py-1.5 text-sm font-medium hover:bg-zoom-light">Open in My Notes</Link>
                  </div>
                </article>
              ) : (
                notes.length > 0 && <p className="text-sm text-zoom-grey">Select a meeting to see its summary.</p>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
