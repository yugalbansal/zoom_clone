"use client";

import { useEffect, useRef, useState } from "react";
import { ThumbsDown, ThumbsUp, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";

/**
 * "How was the audio and video?" shown after a meeting when the user ticked
 * "Give feedback" on leave. Reads ?feedback=<code> and stores the rating.
 */
export default function MeetingFeedback() {
  const [code, setCode] = useState<string | null>(null);
  const [rating, setRating] = useState<"good" | "bad" | null>(null);
  const [comment, setComment] = useState("");
  const [status, setStatus] = useState("");
  const [sending, setSending] = useState(false);
  const timerRef = useRef<number | null>(null);
  useEffect(() => () => { if (timerRef.current) window.clearTimeout(timerRef.current); }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const value = params.get("feedback");
    if (value && /^\d{11}$/.test(value)) setCode(value);
    if (value) {
      params.delete("feedback");
      const query = params.toString();
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    }
  }, []);

  if (!code) return null;

  async function submit(choice: "good" | "bad") {
    if (!code || sending) return;
    setRating(choice);
    if (choice === "bad" && !comment.trim()) return;
    setSending(true);
    try {
      await api.sendFeedback(code, choice, comment);
      setStatus("Thanks for your feedback!");
      timerRef.current = window.setTimeout(() => setCode(null), 1500);
    } catch (err) {
      setStatus(err instanceof ApiError && err.status === 409 ? "Feedback already recorded. Thanks!" : err instanceof ApiError ? err.message : "Could not send feedback.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/35 p-4" onClick={() => setCode(null)}>
      <section role="dialog" aria-modal="true" aria-labelledby="feedback-title" onClick={event => event.stopPropagation()} className="relative w-full max-w-sm rounded-2xl bg-white p-6 text-center text-zoom-dark shadow-xl">
        <button type="button" aria-label="Close" onClick={() => setCode(null)} className="absolute right-3 top-3 rounded p-1 text-zoom-grey hover:bg-black/5"><X size={18} /></button>
        <h2 id="feedback-title" className="text-lg font-semibold">How was the audio and video?</h2>
        {status ? <p className="mt-5 text-sm text-zoom-grey">{status}</p> : <>
          <div className="mt-5 flex justify-center gap-6">
            <button type="button" aria-label="Good" aria-pressed={rating === "good"} onClick={() => void submit("good")} className={`grid size-14 place-items-center rounded-full border ${rating === "good" ? "border-zoom-blue bg-blue-50 text-zoom-blue" : "border-zoom-border"}`}><ThumbsUp size={22} /></button>
            <button type="button" aria-label="Bad" aria-pressed={rating === "bad"} onClick={() => setRating("bad")} className={`grid size-14 place-items-center rounded-full border ${rating === "bad" ? "border-red-500 bg-red-50 text-red-600" : "border-zoom-border"}`}><ThumbsDown size={22} /></button>
          </div>
          {rating === "bad" && <form onSubmit={event => { event.preventDefault(); void submit("bad"); }} className="mt-5 space-y-3 text-left">
            <label className="block text-sm">What went wrong?
              <textarea required autoFocus value={comment} maxLength={1000} onChange={event => setComment(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-zoom-border p-2 text-sm outline-none focus:border-zoom-blue" />
            </label>
            <button type="submit" disabled={!comment.trim() || sending} className="w-full rounded-lg bg-zoom-blue py-2 text-sm font-semibold text-white disabled:opacity-50">{sending ? "Sending…" : "Submit"}</button>
          </form>}
        </>}
      </section>
    </div>
  );
}
