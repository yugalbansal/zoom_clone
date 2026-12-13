"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronRight, Copy } from "lucide-react";
import Link from "@/components/LocalLink";
import Navbar from "@/components/Navbar";
import Sidebar from "@/components/Sidebar";
import CopyInviteButton from "@/components/CopyInviteButton";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { downloadIcs, googleCalendarUrl } from "@/lib/calendar";
import { inviteLink, parseMeetingTime } from "@/lib/format";
import type { Meeting, MeetingNote } from "@/lib/types";

export default function MeetingDetails({ params }: { params: { code: string } }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"details" | "attachments">("details");
  const [banner, setBanner] = useState(true);
  const [note, setNote] = useState<MeetingNote | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (loading || !user) return;
    api.getMeeting(params.code).then(setMeeting).catch(err => setError(err instanceof ApiError ? err.message : "Could not load meeting."));
    // Notes exist only for meetings this user hosted or joined.
    api.getNotes(params.code).then(setNote).catch(() => setNote(null));
  }, [loading, user, params.code]);
  const date = meeting ? parseMeetingTime(meeting.start_time) : null;
  const invite = typeof window === "undefined" || !meeting ? "" : inviteLink(meeting.meeting_code, meeting.invite_pwd);
  const row = "grid gap-2 py-4 text-sm sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-5";
  return <div className="min-h-screen bg-white text-zoom-dark"><Navbar />
    {banner && <div className="flex items-center gap-3 border-y border-zoom-schedule-banner-border bg-zoom-schedule-banner px-5 py-3 text-sm"><CheckCircle2 size={20} className="shrink-0 text-green-600" /><p className="flex-1"><strong>Make the most out of your meetings with My Notes!</strong> Automate note-taking, summarize action items, and more with My Notes, included with Workplace Pro!</p><button aria-label="Dismiss" onClick={() => setBanner(false)}>×</button></div>}
    <div className="lg:grid lg:grid-cols-[clamp(215px,22vw,300px)_minmax(0,1fr)]"><Sidebar activeItem="Meetings" /><main className="min-w-0 px-5 py-8 sm:px-8">
      <div className="flex flex-wrap items-center gap-1 text-sm"><Link href="/dashboard#upcoming" className="text-zoom-blue">My Meetings</Link><ChevronRight size={14} /><span>Manage &quot;{meeting?.title ?? "Meeting"}&quot;</span></div>
      {error && <p role="alert" className="mt-6 text-red-700">{error}</p>}
      {!user && !loading && <p className="mt-6">Sign in to view meeting details.</p>}
      {meeting && <><div className="mt-6 flex gap-4 text-sm"><button onClick={() => setTab("details")} className={`rounded-full px-5 py-2 ${tab === "details" ? "bg-blue-50 text-zoom-blue" : "bg-zoom-work-field"}`}>Details</button><button onClick={() => setTab("attachments")} className={`rounded-full px-5 py-2 ${tab === "attachments" ? "bg-blue-50 text-zoom-blue" : "bg-zoom-work-field"}`}>My Notes</button></div>
        {tab === "details" ? <div className="mt-2 max-w-5xl"><div className={row}><span>Topic</span><strong className="font-normal break-words">{meeting.title}</strong></div>{meeting.description && <div className={row}><span>Description</span><span className="whitespace-pre-wrap">{meeting.description}</span></div>}<div className={row}><span>Time</span><span>{date?.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · {meeting.duration_minutes} min</span></div><div className={row}><span>Meeting ID</span><span>{meeting.formatted_code}</span></div>{meeting.passcode && <div className={row}><span>Passcode</span><span>{meeting.passcode}</span></div>}<div className={row}><span>Invite Link</span><div className="flex min-w-0 items-center gap-2"><span className="break-all text-zoom-blue">{invite}</span><button aria-label="Copy invite link" onClick={() => void navigator.clipboard.writeText(invite).then(() => setCopied(true)).catch(() => setError("Copy blocked by the browser. Select the link and copy it manually."))}><Copy size={15}/></button>{copied && <span role="status" className="text-xs text-green-700">Copied</span>}</div></div><div className="mt-4 border-t border-zoom-border pt-4"><div className={row}><span>Host</span><span>{meeting.host_name}</span></div><div className={row}><span>Status</span><span>{meeting.deleted ? "Deleted" : meeting.expired ? "Expired" : meeting.status === "live" ? "Live now" : meeting.status === "ended" ? "Ended" : "Scheduled"}</span></div></div></div> : note && (note.content || note.transcript) ? <div className="mt-4 max-w-5xl space-y-6 text-sm">{note.content && <section><h2 className="mb-2 font-semibold">Notes</h2><p className="whitespace-pre-wrap rounded-xl border border-zoom-border p-4">{note.content}</p></section>}{note.transcript && <section><h2 className="mb-2 font-semibold">Transcript</h2><p className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl border border-zoom-border p-4 text-zoom-grey">{note.transcript}</p></section>}</div> : <p className="py-10 text-sm text-zoom-grey">No notes for this meeting yet. Open My Notes during the meeting to take notes.</p>}
        {meeting.expired && <p role="status" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">This meeting ID expired 30 days after its scheduled time or last start. Schedule a new meeting to meet again.</p>}
        {meeting.deleted && <p role="status" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">The host deleted this meeting. Its invite link no longer works.</p>}
        <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-zoom-border pt-6">{!meeting.deleted && !meeting.expired && (meeting.status !== "ended" || (meeting.is_host && meeting.type === "scheduled")) && <button onClick={() => { if (meeting.is_host && user) { sessionStorage.setItem(`meeting-entry:${meeting.meeting_code}`, JSON.stringify({ name: user.name })); router.push(`/s/${meeting.meeting_code}#success`); } else router.push(`/join?code=${meeting.meeting_code}`); }} className="rounded-xl bg-zoom-schedule-action px-5 py-2 text-sm text-white">{meeting.is_host ? "Start" : "Join"}</button>}{meeting.expired && <button type="button" disabled title="This meeting has expired" className="cursor-not-allowed rounded-xl bg-zoom-work-bg px-5 py-2 text-sm text-zoom-grey">Start</button>}{!meeting.deleted && !meeting.expired && (meeting.status !== "ended" || meeting.type === "scheduled") && <CopyInviteButton meetingCode={meeting.meeting_code} pwd={meeting.invite_pwd} />}{meeting.is_host && meeting.status === "scheduled" && !meeting.expired && !meeting.deleted && <Link href={`/meeting/schedule?edit=${meeting.meeting_code}`} className="rounded-xl border border-zoom-border px-4 py-2 text-sm text-zoom-blue hover:bg-blue-50">Edit</Link>}{meeting.status === "scheduled" && !meeting.expired && !meeting.deleted && <><a href={googleCalendarUrl(meeting)} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-zoom-border px-4 py-2 text-sm text-zoom-blue hover:bg-blue-50">Add to Google Calendar</a><button type="button" onClick={() => downloadIcs(meeting)} className="rounded-xl border border-zoom-border px-4 py-2 text-sm text-zoom-blue hover:bg-blue-50">Outlook / Apple (.ics)</button></>}</div>
      </>}
    </main></div></div>;
}
