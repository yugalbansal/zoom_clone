"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import type { AvailabilityPollItem } from "@/lib/types";

export default function PublicAvailabilityPoll() {
  const params = useParams<{ slug: string }>();
  const [poll, setPoll] = useState<AvailabilityPollItem | null>(null);
  const [name, setName] = useState("");
  const [slot, setSlot] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.getPoll(params.slug).then(setPoll).catch(cause => setError(cause instanceof Error ? cause.message : "Poll unavailable.")); }, [params.slug]);
  async function answer(event: React.FormEvent) {
    event.preventDefault(); if (!poll || !name.trim() || !slot || busy) return;
    setBusy(true); setError("");
    try { await api.answerPoll(poll.slug, name.trim(), slot); setSubmitted(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not record your response."); }
    finally { setBusy(false); }
  }
  return <main className="grid min-h-screen place-items-center bg-zoom-work-bg p-5 text-zoom-dark"><section className="w-full max-w-xl rounded-2xl border border-zoom-border bg-white p-7 shadow-sm"><Link href="/" className="text-sm font-semibold text-zoom-blue">Zoom Workplace</Link><h1 className="mt-6 text-2xl font-semibold">{poll?.name ?? "Availability poll"}</h1>{submitted ? <p role="status" className="mt-5 rounded-lg bg-green-50 p-4">Your availability was recorded. You can close this page.</p> : <form onSubmit={answer} className="mt-5 space-y-4"><label className="block text-sm">Your name<input required maxLength={120} value={name} onChange={event => setName(event.target.value)} className="mt-2 w-full rounded-lg border border-zoom-border px-3 py-2" /></label><fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Choose one time ({poll?.duration_minutes ?? 30} minutes){poll ? ` · times in ${poll.timezone}` : ""}</legend>{poll?.slots.map(value => <label key={value} className="flex cursor-pointer items-center gap-3 rounded-lg border border-zoom-border p-3 text-sm"><input type="radio" name="slot" value={value} checked={slot === value} onChange={() => setSlot(value)} />{new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`).toLocaleString([], { dateStyle: "medium", timeStyle: "short", timeZone: poll.timezone, timeZoneName: "short" })}</label>)}</fieldset>{error && <p role="alert" className="text-sm text-red-600">{error}</p>}<button disabled={!poll || !slot || busy} className="w-full rounded-lg bg-zoom-blue px-4 py-3 font-medium text-white disabled:opacity-50">{busy ? "Sending…" : "Submit availability"}</button></form>}</section></main>;
}
