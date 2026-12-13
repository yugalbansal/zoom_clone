"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { CalendarDays, CheckCircle2, Clock, FileText, Link2, BarChart2, Bell, Users, Settings, Plus, Search, MoreHorizontal, Info, Copy } from "lucide-react";
import Modal from "@/components/Modal";
import { useAuth } from "@/lib/auth-context";
import { api } from "@/lib/api";
import type { AvailabilityPollItem, BookingPageItem, Meeting } from "@/lib/types";

const nav = [["Booking pages", CalendarDays], ["Scheduled events", CheckCircle2], ["Availability", Clock], ["Routing forms", FileText], ["Generated links", Link2], ["Notification settings", Bell], ["Analytics", BarChart2], ["Integrations", Settings], ["Client Management", Users]] as const;

export default function SchedulerPage() {
  const { user } = useAuth();
  const [section, setSection] = useState("Booking pages");
  const [step, setStep] = useState<"type" | "host" | "form" | null>(null);
  const [banner, setBanner] = useState(true);
  const [help, setHelp] = useState(true);
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState("30");
  const [pages, setPages] = useState<BookingPageItem[]>([]);
  const [polls, setPolls] = useState<AvailabilityPollItem[]>([]);
  const [events, setEvents] = useState<Meeting[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [bookingPages, availabilityPolls, upcoming] = await Promise.all([api.listBookingPages(), api.listPolls(), api.upcomingMeetings()]);
      setPages(bookingPages);
      setEvents(upcoming);
      setPolls(availabilityPolls);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load scheduler data.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (new URLSearchParams(window.location.search).has("create")) setStep("type"); }, []);

  async function createPage(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.createBookingPage({ name: title.trim(), kind: "one-on-one", duration_minutes: Number(duration) });
      setTitle(""); setStep(null); await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create booking page.");
    } finally { setBusy(false); }
  }

  async function copyLink(slug: string) {
    try { await navigator.clipboard.writeText(`${window.location.origin}/book/${slug}`); setNotice("Booking link copied."); }
    catch { setError("Clipboard access is unavailable in this browser."); }
  }

  return <div className="min-h-screen bg-white text-zoom-dark"><header className="flex h-16 items-center gap-3 border-b border-zoom-work-line px-4"><Link href="/dashboard"><Image src="/zoom-reference/logo-zoom@2x.png" width={88} height={28} alt="Zoom" /></Link><span className="border-l border-zoom-work-line pl-3 text-xl font-semibold">Scheduler</span><span className="ml-auto grid size-8 place-items-center rounded-full bg-blue-100 text-xs text-zoom-blue">{user?.name.slice(0, 1) || "U"}</span></header>
    <div className="flex min-h-[calc(100vh-64px)]"><aside className="w-[280px] shrink-0 border-r border-zoom-work-line p-3 max-md:hidden"><div className="mb-4 flex items-center justify-between px-2"><strong>Scheduler</strong><button aria-label="Create booking page" onClick={() => setStep("type")} className="grid size-8 place-items-center rounded-full bg-zoom-schedule-action text-white shadow"><Plus size={18}/></button></div><nav className="space-y-1">{nav.map(([label, Icon]) => <button key={label} onClick={() => setSection(label)} className={`flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm ${section === label ? "bg-blue-50 text-zoom-blue" : "hover:bg-zoom-work-field"}`}><Icon size={16}/>{label}</button>)}</nav><div className="mt-4 border-t border-zoom-work-line pt-4 text-sm">♧ &nbsp; Team scheduling</div><div className="mt-4 rounded-lg border border-zoom-border p-4 text-sm">Team booking requires additional hosts and is not enabled on this account.</div></aside>
      <main className="min-w-0 flex-1">{banner && <div className="flex items-center gap-3 border-b border-blue-200 bg-blue-50/30 px-5 py-4 text-sm"><Info size={18} className="text-zoom-blue"/><span className="flex-1">Your booking links are ready to share. Bookings create scheduled meetings in this workspace.</span><button onClick={() => setBanner(false)} aria-label="Dismiss">×</button></div>}<div className="p-6">{notice && <p role="status" className="mb-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}{error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}<div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-semibold">{section}</h1><div className="flex min-w-0 items-center gap-3 text-sm sm:gap-4"><span className="hidden sm:inline">{user?.name}</span><label className="flex min-w-0 items-center gap-1 rounded-lg border px-2 py-1"><Search size={15}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" aria-label="Search scheduler" className="w-20 min-w-0 text-sm outline-none sm:w-24"/></label><button className="shrink-0 rounded-full bg-zoom-blue p-2 text-white md:hidden" onClick={() => setStep("type")}><Plus size={16}/></button></div></div>
      {error && <p role="status" className="mt-4 rounded-lg bg-blue-50 p-3 text-sm text-zoom-dark">{error}</p>}
      {section === "Booking pages" ? <><p className="mt-6 text-sm"><strong>{user?.name ?? "Account"}</strong> <span className="text-zoom-grey">(You)</span></p><div className="mt-3 grid gap-4 sm:max-w-[493px]">{pages.filter(page => page.name.toLowerCase().includes(query.toLowerCase())).map(page => <article key={page.id} className="rounded-3xl border border-zoom-border bg-white p-6"><p className="font-semibold">{page.duration_minutes} mins with {page.name}</p><p className="mt-2 text-xs text-zoom-grey">◷ {page.duration_minutes} mins · One on one</p><div className="mt-6 flex items-center justify-between gap-2"><Link href={`/book/${page.slug}`} className="text-sm text-zoom-blue hover:underline">Open booking page</Link><button onClick={() => void copyLink(page.slug)} className="inline-flex items-center gap-2 rounded-lg border border-zoom-border px-3 py-2 text-sm text-zoom-blue"><Copy size={14}/>Copy link</button></div></article>)}{pages.length === 0 && <div className="rounded-3xl border border-zoom-border bg-zoom-light p-6 text-zoom-grey"><p className="font-semibold">No booking pages yet</p><button onClick={() => setStep("type")} className="mt-4 rounded-lg bg-zoom-schedule-action px-4 py-2 text-sm text-white">Create booking page</button></div>}</div></> : section === "Availability" ? <><div className="mt-6 flex items-center justify-between"><p className="text-sm text-zoom-grey">Availability polls you created</p><Link href="/scheduler/poll" className="rounded-lg bg-zoom-schedule-action px-4 py-2 text-sm text-white">Create poll</Link></div><div className="mt-4 grid max-w-[600px] gap-3">{polls.map(poll => <article key={poll.id} className="rounded-xl border border-zoom-border p-4"><h2 className="font-semibold">{poll.name}</h2><p className="mt-1 text-sm text-zoom-grey">{poll.slots.length} options · {poll.responses.length} responses</p><div className="mt-3 flex gap-4 text-sm"><Link className="text-zoom-blue" href={`/poll/${poll.slug}`}>Open poll</Link><button className="text-zoom-blue" onClick={() => void navigator.clipboard.writeText(`${window.location.origin}/poll/${poll.slug}`).then(() => setNotice("Poll link copied.")).catch(() => setError("Clipboard access is unavailable in this browser."))}>Copy poll link</button></div></article>)}{polls.length === 0 && <p className="rounded-xl border border-zoom-border p-5 text-sm text-zoom-grey">No availability polls yet.</p>}</div></> : section !== "Scheduled events" ? <p className="mt-8 text-sm text-zoom-grey">This Scheduler section is not available for this account.</p> : <><p className="mt-6 text-sm text-zoom-grey">Upcoming meetings, including bookings made on your booking pages</p><div className="mt-4 grid max-w-[600px] gap-3">{events.map(event => <article key={event.meeting_code} className="rounded-xl border border-zoom-border p-4"><h2 className="font-semibold">{event.title}</h2><p className="mt-1 text-sm text-zoom-grey">{new Date(/[zZ]|[+-]\d\d:\d\d$/.test(event.start_time) ? event.start_time : `${event.start_time}Z`).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · {event.duration_minutes} min · ID {event.formatted_code}</p><Link href={`/meetings/${event.meeting_code}`} className="mt-3 inline-block text-sm text-zoom-blue">View details</Link></article>)}{events.length === 0 && <p className="rounded-xl border border-zoom-border p-5 text-sm text-zoom-grey">No scheduled events yet.</p>}</div></>}
      {help && <aside className="mt-6 rounded-3xl border border-zoom-border p-6 shadow-lg lg:fixed lg:bottom-8 lg:right-6 lg:w-[268px]"><div className="flex justify-between"><h2 className="font-semibold">Get booked faster</h2><button onClick={() => setHelp(false)} aria-label="Close">×</button></div><p className="mt-3 text-xs text-zoom-grey">Share your local booking page to let guests choose a time.</p><ul className="mt-4 space-y-4 border-t border-zoom-border pt-4 text-sm"><li>✓ &nbsp; Create a booking page</li><li>✓ &nbsp; Share the booking link</li><li>✓ &nbsp; Guest creates a scheduled meeting</li></ul></aside>}</div></main></div>
    {step && <Modal title={step === "type" ? "Create booking pages" : step === "host" ? "Select host" : "Create booking page"} onClose={() => setStep(null)}>{step === "type" ? <><p className="mb-2 text-sm">Your booking pages</p><button onClick={() => setStep("host")} className="w-full rounded-xl border-2 border-zoom-blue p-4 text-left"><strong>One on one</strong><p className="mt-2 text-xs">You as the host. Attendees can add other guests.</p><p className="mt-1 text-xs text-zoom-grey">Ex: office hours, coffee chats, 1:1 interviews</p></button><p className="mb-2 mt-6 text-sm">Team booking pages</p>{["Round robin", "Collective"].map(name => <div key={name} className="mb-3 rounded-xl border border-zoom-border p-4 opacity-60"><strong>{name}</strong><span className="float-right text-xs text-orange-600">Requires team hosts</span></div>)}<div className="mt-5 flex justify-end gap-2"><button onClick={() => setStep(null)} className="rounded-lg bg-zoom-work-field px-4 py-2 text-sm">Cancel</button><button onClick={() => setStep("host")} className="rounded-lg bg-zoom-schedule-action px-4 py-2 text-sm text-white">Next</button></div></> : step === "host" ? <><p className="mb-4 text-sm">Select the host of this booking page</p><div className="rounded-lg border border-zoom-border p-4 text-sm">{user?.name ?? "Account"}<p className="text-xs text-zoom-grey">{user?.email}</p></div><div className="mt-6 flex justify-end gap-2"><button onClick={() => setStep(null)} className="rounded-lg bg-zoom-work-field px-4 py-2 text-sm">Cancel</button><button onClick={() => setStep("form")} className="rounded-lg bg-zoom-schedule-action px-4 py-2 text-sm text-white">Next</button></div></> : <form onSubmit={createPage}><label className="block text-sm">Booking page name<input required maxLength={120} value={title} onChange={e => setTitle(e.target.value)} className="mt-2 w-full rounded-lg border border-zoom-border px-3 py-2" /></label><label className="mt-4 block text-sm">Meeting duration<select value={duration} onChange={e => setDuration(e.target.value)} className="mt-2 w-full rounded-lg border border-zoom-border bg-white px-3 py-2">{[15,30,45,60].map(value => <option key={value} value={value}>{value} minutes</option>)}</select></label>{error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}<p className="mt-3 text-xs text-zoom-grey">Guests can book an available future time and receive a meeting link.</p><div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setStep(null)} className="rounded-lg bg-zoom-work-field px-4 py-2 text-sm">Cancel</button><button disabled={busy} className="rounded-lg bg-zoom-schedule-action px-4 py-2 text-sm text-white disabled:opacity-50">{busy ? "Saving…" : "Save"}</button></div></form>}</Modal>}
  </div>;
}
