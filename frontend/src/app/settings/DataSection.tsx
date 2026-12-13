"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";

/** Stored-data summary, export, and deletion. */
export default function DataSection() {
  const [summary, setSummary] = useState<{ notes: number; feedback: number; meetings_hosted: number } | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api.dataSummary().then(setSummary).catch(() => undefined);
  }, []);

  const exportData = async () => {
    try {
      const data = await api.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "my-zoom-clone-data.json";
      anchor.click();
      URL.revokeObjectURL(url);
      setMessage("Your data export downloaded.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not export your data.");
    }
  };

  const deleteNotes = async () => {
    if (!window.confirm("Delete all your notes and transcripts? This cannot be undone.")) return;
    try {
      const result = await api.deleteMyNotes();
      setMessage(`Deleted ${result.deleted} note${result.deleted === 1 ? "" : "s"}.`);
      setSummary(previous => (previous ? { ...previous, notes: 0 } : previous));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete your notes.");
    }
  };

  return (
    <div className="space-y-5 py-4 text-sm">
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
      {message && <p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">{message}</p>}
      <div>
        <p className="font-semibold">What is stored for your account</p>
        {summary ? (
          <ul className="mt-2 space-y-1 text-zoom-grey">
            <li>{summary.meetings_hosted} meetings hosted</li>
            <li>{summary.notes} notes &amp; transcripts</li>
            <li>{summary.feedback} feedback responses</li>
            <li>Chat is stored only for meetings whose host enabled auto-saving chats.</li>
          </ul>
        ) : (
          <p className="mt-2 text-zoom-grey">Loading…</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => void exportData()} className="rounded-full bg-zoom-blue px-5 py-2 font-semibold text-white hover:bg-[#0a4fe0]">Export my data</button>
          <button type="button" onClick={() => void deleteNotes()} className="rounded-full border border-red-200 px-5 py-2 font-semibold text-red-700 hover:bg-red-50">Delete my notes &amp; transcripts</button>
        </div>
      </div>
    </div>
  );
}
