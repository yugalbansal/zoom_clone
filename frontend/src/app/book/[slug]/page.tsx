"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import type { BookingPageItem } from "@/lib/types";

export default function PublicBookingPage() {
  const params = useParams<{ slug: string }>();
  const [page, setPage] = useState<BookingPageItem | null>(null);
  const [name, setName] = useState("");
  const [slot, setSlot] = useState("");
  const [result, setResult] = useState<{ meeting_code: string; formatted_code: string; title: string; start_time: string } | null>(null);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);
  const visitorZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const slots = useMemo(() => Array.from({ length: 7 * 8 }, (_, index) => {
    const date = new Date(); date.setDate(date.getDate() + Math.floor(index / 8)); date.setHours(9 + index % 8, 0, 0, 0); return date;
  }).filter(date => date.getTime() > Date.now()), []);
  useEffect(() => { api.getBookingPage(params.slug).then(setPage).catch(cause => { if (cause && typeof cause === "object" && "status" in cause && cause.status === 404) setNotFound(true); else setError(cause instanceof Error ? cause.message : "Booking page unavailable."); }); }, [params.slug]);
  async function book(event: React.FormEvent) {
    event.preventDefault(); if (!name.trim() || !slot || busy) return;
    setBusy(true); setError("");
    try { setResult(await api.bookSlot(params.slug, name.trim(), slot)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not book this time."); }
    finally { setBusy(false); }
  }
  if (notFound) return <main className="grid min-h-screen place-items-center bg-zoom-work-bg p-5 text-zoom-dark"><section className="w-full max-w-xl rounded-2xl border border-zoom-border bg-white p-7 shadow-sm"><Link href="/" className="text-sm font-semibold text-zoom-blue">Zoom Workplace</Link><h1 className="mt-6 text-2xl font-semibold">Booking page not found</h1><p className="mt-3 text-sm text-zoom-grey">This booking link is invalid or has been removed. Ask the host for a new link.</p></section></main>;
  return <main className="grid min-h-screen place-items-center bg-zoom-work-bg p-5 text-zoom-dark"><section className="w-full max-w-xl rounded-2xl border border-zoom-border bg-white p-7 shadow-sm"><Link href="/" className="text-sm font-semibold text-zoom-blue">Zoom Workplace</Link>{result ? <><h1 className="mt-6 text-2xl font-semibold">Meeting booked</h1><p className="mt-3">{result.title}</p><p className="mt-1 text-sm text-zoom-grey">{new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(result.start_time) ? result.start_time : `${result.start_time}Z`).toLocaleString([], { dateStyle: "medium", timeStyle: "short", timeZoneName: "short" })}</p><p className="mt-4 rounded-lg bg-zoom-work-bg p-3 text-sm">Meeting ID: {result.formatted_code}</p><Link href={`/join?code=${result.meeting_code}`} className="mt-5 inline-block rounded-lg bg-zoom-blue px-5 py-3 text-white">Open meeting details</Link></> : <><h1 className="mt-6 text-2xl font-semibold">{page?.name ?? "Book a meeting"}</h1><p className="mt-2 text-sm text-zoom-grey">{page ? `${page.duration_minutes} minutes · Hosted by ${page.host_name} · Times shown in your time zone (${visitorZone})` : "Choose a time for your meeting."}</p><form onSubmit={book} className="mt-6 space-y-4"><label className="block text-sm">Your name<input required maxLength={120} value={name} onChange={event => setName(event.target.value)} className="mt-2 w-full rounded-lg border border-zoom-border px-3 py-2" /></label><label className="block text-sm">Available time<select required value={slot} onChange={event => setSlot(event.target.value)} className="mt-2 w-full rounded-lg border border-zoom-border bg-white px-3 py-2"><option value="">Select a time</option>{slots.map(date => <option value={date.toISOString()} key={date.toISOString()}>{date.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}</option>)}</select></label>{error && <p role="alert" className="text-sm text-red-600">{error}</p>}<button disabled={!page || busy} className="w-full rounded-lg bg-zoom-blue px-4 py-3 font-medium text-white disabled:opacity-50">{busy ? "Booking…" : "Confirm booking"}</button></form></>}</section></main>;
}
