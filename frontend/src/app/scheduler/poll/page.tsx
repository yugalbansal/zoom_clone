"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { api } from "@/lib/api";

export default function AvailabilityPoll() {
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [duration, setDuration] = useState("30");
  const [week, setWeek] = useState(() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - d.getDay()); return d; });
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pollUrl, setPollUrl] = useState("");
  const days = Array.from({ length: 7 }, (_, i) => { const date = new Date(week); date.setDate(date.getDate() + i); return date; });
  function move(amount: number) { setWeek(value => { const date = new Date(value); date.setDate(date.getDate() + amount); return date; }); }
  async function publish() {
    if (!name.trim() || !selected.length || busy) return;
    setBusy(true); setError("");
    try {
      const poll = await api.createPoll({ name: name.trim(), duration_minutes: Number(duration), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, slots: selected });
      setPollUrl(`${window.location.origin}/poll/${poll.slug}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not publish poll."); }
    finally { setBusy(false); }
  }
  async function copy() { try { await navigator.clipboard.writeText(pollUrl); setError("Poll link copied."); } catch { setError("Clipboard access is unavailable in this browser."); } }
  return <div className="flex min-h-screen flex-col bg-white text-zoom-dark"><header className="flex h-20 items-center justify-between border-b border-zoom-work-line px-6"><h1 className="text-xl font-semibold">Availability poll</h1><Link href="/scheduler" className="rounded-lg border border-zoom-border px-4 py-2 text-sm">Close</Link></header><div className="flex min-h-0 flex-1 flex-col md:flex-row"><aside className="w-full shrink-0 space-y-5 border-r border-zoom-work-line p-4 md:w-[355px]"><label className="block text-sm">Poll Name<input value={name} onChange={e => setName(e.target.value)} placeholder="Add a poll name" className="mt-2 w-full rounded-lg border border-zoom-schedule-field-border px-3 py-2" /></label><div className="text-sm">Time Zone<p className="mt-3 text-zoom-grey">◎ {Intl.DateTimeFormat().resolvedOptions().timeZone}</p></div><label className="block text-sm">Duration<select value={duration} onChange={e => setDuration(e.target.value)} className="mt-2 w-full rounded-lg border border-zoom-schedule-field-border bg-white px-3 py-2">{[15,30,45,60].map(n => <option key={n} value={n}>{n} minutes</option>)}</select></label><label className="block text-sm">Host<input disabled value={user?.name ?? "Account"} className="mt-2 w-full rounded-lg border border-zoom-border px-3 py-2" /></label><p className="border-t border-zoom-work-line pt-4 text-sm">Select every time you can meet. Invitees will choose one of these times.</p></aside><main className="min-w-0 flex-1 overflow-auto p-6"><div className="flex flex-wrap items-center gap-2"><button onClick={() => move(-7)} aria-label="Previous week" className="rounded-lg border border-zoom-border p-2"><ChevronLeft size={16}/></button><button onClick={() => move(7)} aria-label="Next week" className="rounded-lg border border-zoom-border p-2"><ChevronRight size={16}/></button><h2 className="text-2xl font-semibold">{days[0].toLocaleDateString([], { month: "short", day: "numeric" })} – {days[6].toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}</h2></div><div className="mt-6 grid min-w-[600px] grid-cols-7 border-l border-t border-zoom-work-line">{days.map(day => <div key={day.toISOString()} className="border-r border-zoom-work-line text-center text-xs"><div className="h-16 border-b border-zoom-work-line pt-2">{day.toLocaleDateString([], { weekday: "short" })}<br/>{day.getDate()}</div>{Array.from({ length: 9 }, (_, i) => { const slot = new Date(day); slot.setHours(i + 9, 0, 0, 0); const id = slot.toISOString(); const disabled = slot.getTime() <= Date.now(); return <button key={id} type="button" aria-label={`${day.toDateString()} ${i + 9}:00`} aria-pressed={selected.includes(id)} disabled={disabled || Boolean(pollUrl)} onClick={() => setSelected(value => value.includes(id) ? value.filter(v => v !== id) : [...value, id])} className={`block h-16 w-full border-b border-zoom-work-line text-left ${selected.includes(id) ? "bg-blue-100" : "hover:bg-blue-50"} disabled:cursor-not-allowed disabled:bg-gray-50`}><span className="text-xs text-zoom-grey">{i + 9}:00</span></button>; })}</div>)}</div><div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm"><span>{selected.length} times selected</span>{pollUrl ? <button onClick={() => void copy()} className="rounded-lg bg-zoom-schedule-action px-5 py-2 text-white">Copy poll link</button> : <button disabled={!name.trim() || !selected.length || busy} onClick={() => void publish()} className="rounded-lg bg-zoom-schedule-action px-5 py-2 text-white disabled:opacity-50">{busy ? "Publishing…" : "Publish poll"}</button>}</div>{pollUrl && <div className="mt-4 rounded-lg border border-green-200 bg-green-50 p-4 text-sm"><p className="font-semibold">Poll published</p><Link className="mt-1 block break-all text-zoom-blue" href={pollUrl.replace(window.location.origin, "")}>{pollUrl}</Link></div>}{error && <p role="status" className="mt-4 text-sm text-zoom-blue">{error}</p>}</main></div></div>;
}
