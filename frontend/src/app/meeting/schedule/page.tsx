"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronLeft, ExternalLink, Info } from "lucide-react";
import Link from "@/components/LocalLink";
import Navbar from "@/components/Navbar";
import Sidebar from "@/components/Sidebar";
import CopyInviteButton from "@/components/CopyInviteButton";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { Meeting } from "@/lib/types";

function pad(value: number) { return String(value).padStart(2, "0"); }
function initialDate() {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  return { date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`, hour: String(date.getHours() % 12 || 12), minute: pad(date.getMinutes()), period: date.getHours() >= 12 ? "PM" : "AM" };
}

/** Wall-clock parts of a UTC instant in a given IANA timezone. */
function zonedParts(iso: string, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const part = (type: string) => Number(parts.find(item => item.type === type)?.value ?? 0);
  const hour24 = part("hour") % 24;
  return {
    date: `${part("year")}-${pad(part("month"))}-${pad(part("day"))}`,
    hour: String(hour24 % 12 || 12),
    minute: pad(part("minute")),
    period: hour24 >= 12 ? "PM" : "AM",
  };
}

function toUtcIso(dateValue: string, hourValue: string, minuteValue: string, periodValue: string, timezone: string) {
  const [year, month, day] = dateValue.split("-").map(Number);
  const hour = Number(hourValue) % 12 + (periodValue === "PM" ? 12 : 0);
  const localTimestamp = Date.UTC(year, month - 1, day, hour, Number(minuteValue));
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(localTimestamp));
  const part = (type: string) => Number(parts.find(item => item.type === type)?.value ?? 0);
  const displayedTimestamp = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
  return new Date(localTimestamp - (displayedTimestamp - localTimestamp)).toISOString();
}

const TIMEZONE_OPTIONS: [string, string][] = [
  ["Asia/Kolkata", "(GMT+5:30) Mumbai, Kolkata, New Delhi"],
  ["America/Los_Angeles", "(GMT-8:00) Pacific Time (US and Canada)"],
  ["America/New_York", "(GMT-5:00) Eastern Time (US and Canada)"],
  ["Europe/London", "(GMT+0:00) London"],
  ["Europe/Paris", "(GMT+1:00) Amsterdam, Berlin, Rome"],
  ["Asia/Tokyo", "(GMT+9:00) Osaka, Sapporo, Tokyo"],
];

const field = "h-9 min-w-0 rounded-xl border border-zoom-schedule-field-border bg-white px-3 text-sm text-zoom-dark outline-none focus:border-zoom-schedule-action focus:ring-1 focus:ring-zoom-schedule-action";
const rowLabel = "pt-2 text-sm text-zoom-dark";

export default function ScheduleMeetingPage() {
  const { user } = useAuth();
  const router = useRouter();
  const initial = useMemo(initialDate, []);
  const [title, setTitle] = useState("My Meeting");
  const [description, setDescription] = useState("");
  const [showDescription, setShowDescription] = useState(false);
  const [date, setDate] = useState(initial.date);
  const [hour, setHour] = useState(initial.hour);
  const [minute, setMinute] = useState(initial.minute);
  const [period, setPeriod] = useState(initial.period);
  const [durationHours, setDurationHours] = useState(0);
  const [durationMinutes, setDurationMinutes] = useState(40);
  // Default to the browser's own zone: the initial date/time above is
  // browser-local wall time, so interpreting it in a fixed foreign
  // zone would silently move the meeting hours into the past.
  const browserTimezone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata",
    [],
  );
  const timezoneOptions = TIMEZONE_OPTIONS.some(([value]) => value === browserTimezone)
    ? TIMEZONE_OPTIONS
    : [[browserTimezone, browserTimezone] as [string, string], ...TIMEZONE_OPTIONS];
  const [timezone, setTimezone] = useState(browserTimezone);
  const [invitees, setInvitees] = useState("");
  const [recurring, setRecurring] = useState(false);
  const [recurrence, setRecurrence] = useState("weekly");
  const [recurrenceEvery, setRecurrenceEvery] = useState(1);
  const [usePersonalCode, setUsePersonalCode] = useState(false);
  const [passcodeEnabled, setPasscodeEnabled] = useState(true);
  // A fresh passcode per form, shown to the host and sent as-is: the
  // value on screen must be the value invitees are asked for.
  const [passcode, setPasscode] = useState(() => Math.random().toString(36).slice(2, 8));
  const [waitingRoom, setWaitingRoom] = useState(false);
  const [encryption, setEncryption] = useState("enhanced");
  const [autoAi, setAutoAi] = useState(false);
  const [autoQuestions, setAutoQuestions] = useState(false);
  const [autoSummary, setAutoSummary] = useState(false);
  const [allowNotes, setAllowNotes] = useState(true);
  const [allowChat, setAllowChat] = useState(true);
  const [hostVideo, setHostVideo] = useState("off");
  const [participantVideo, setParticipantVideo] = useState("off");
  const [advanced, setAdvanced] = useState(false);
  const [joinAnytime, setJoinAnytime] = useState(false);
  const [muteOnEntry, setMuteOnEntry] = useState(false);
  const [autoRecord, setAutoRecord] = useState(false);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Meeting | null>(null);
  const [showPromotion, setShowPromotion] = useState(true);
  const [editCode, setEditCode] = useState<string | null>(null);
  const [loadingEdit, setLoadingEdit] = useState(false);
  const duration = durationHours * 60 + durationMinutes;

  // Edit mode: ?edit=<code> loads the meeting and prefills every field
  // the update endpoint accepts, so saving changes the real meeting.
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("edit");
    if (!code) return;
    setEditCode(code);
    setLoadingEdit(true);
    let cancelled = false;
    api.getMeeting(code).then(meeting => {
      if (cancelled) return;
      if (!meeting.is_host) { setError("Only the host can edit this meeting."); return; }
      setTitle(meeting.title);
      setDescription(meeting.description ?? "");
      setShowDescription(Boolean(meeting.description));
      const parts = zonedParts(meeting.start_time, browserTimezone);
      setDate(parts.date); setHour(parts.hour); setMinute(parts.minute); setPeriod(parts.period);
      setDurationHours(Math.floor(meeting.duration_minutes / 60));
      setDurationMinutes(meeting.duration_minutes % 60);
      setPasscodeEnabled(meeting.has_passcode);
      setPasscode(meeting.passcode || Math.random().toString(36).slice(2, 8));
      setWaitingRoom(meeting.waiting_room);
      setHostVideo(meeting.host_video_on ? "on" : "off");
      setParticipantVideo(meeting.participant_video_on ? "on" : "off");
      setAllowChat(meeting.chat_enabled);
      setJoinAnytime(meeting.join_anytime);
      setMuteOnEntry(meeting.mute_on_entry);
      setAutoRecord(meeting.auto_record);
      setInvitees((meeting.invitees ?? []).join(", "));
    }).catch(err => { if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load the meeting to edit."); })
      .finally(() => { if (!cancelled) setLoadingEdit(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Prefill the form from the host's Settings defaults (create mode only;
  // in edit mode the meeting's own values above must win).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("edit")) return;
    let cancelled = false;
    api.getSettings().then(result => {
      if (cancelled) return;
      const settings = result.settings;
      setDurationHours(Math.floor(settings.scheduler_default_duration / 60));
      setDurationMinutes(settings.scheduler_default_duration % 60);
      setPasscodeEnabled(settings.passcode_default);
      setWaitingRoom(settings.waiting_room_default);
      setUsePersonalCode(settings.use_pmi_schedule);
      setAllowChat(settings.chat_default);
      setHostVideo(settings.host_video_default ? "on" : "off");
      setParticipantVideo(settings.participant_video_default ? "on" : "off");
      setJoinAnytime(settings.join_before_host_default);
      setMuteOnEntry(settings.mute_on_entry_default);
      setAllowNotes(settings.notes_transcribe);
      setAutoSummary(settings.ai_summary_default);
      setAutoQuestions(settings.ai_questions_default);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!user) { setError("Sign in to schedule a meeting."); return; }
    if (duration < 5) { setError("Choose a meeting duration of at least 5 minutes."); return; }
    setSubmitting(true);
    try {
      if (editCode) {
        const meeting = await api.updateMeeting(editCode, {
          title: title.trim(),
          description: description.trim(),
          start_time: toUtcIso(date, hour, minute, period, timezone),
          duration_minutes: duration,
          passcode_enabled: passcodeEnabled,
          passcode: passcodeEnabled ? passcode.trim() : "",
          waiting_room: waitingRoom,
          host_video_on: hostVideo === "on",
          participant_video_on: participantVideo === "on",
          chat_enabled: allowChat,
          join_anytime: joinAnytime,
          mute_on_entry: muteOnEntry,
          auto_record: autoRecord,
          invitees: invitees.trim(),
        });
        setCreated(meeting);
        return;
      }
      // Every control on this form maps to a field the backend stores;
      // nothing the host set here may be silently dropped.
      const meeting = await api.scheduleMeeting({
        title: title.trim(),
        description: description.trim(),
        start_time: toUtcIso(date, hour, minute, period, timezone),
        duration_minutes: duration,
        passcode_enabled: passcodeEnabled,
        passcode: passcodeEnabled ? passcode.trim() : "",
        waiting_room: waitingRoom,
        host_video_on: hostVideo === "on",
        participant_video_on: participantVideo === "on",
        chat_enabled: allowChat,
        join_anytime: joinAnytime,
        mute_on_entry: muteOnEntry,
        auto_record: autoRecord,
        notes_enabled: allowNotes,
        ai_summary_enabled: autoAi && autoSummary,
        ai_questions_enabled: autoAi && autoQuestions,
        use_personal_code: usePersonalCode,
        invitees: invitees.trim(),
        recurrence: recurring ? recurrence : "",
        recurrence_every: recurrenceEvery,
        recurrence_count: 4,
      });
      setCreated(meeting);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not schedule the meeting.");
    } finally {
      setSubmitting(false);
    }
  }

  const selectClass = `${field} pr-8`;
  const rowClass = "grid grid-cols-1 gap-3 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-5";

  return (
    <div className="min-h-screen bg-white text-zoom-dark">
      <Navbar />
      <div className="flex min-h-[calc(100vh-104px)] flex-col">
        {showPromotion && <div className="flex items-center gap-3 border-y border-zoom-schedule-banner-border bg-zoom-schedule-banner px-5 py-3 text-sm sm:px-8">
          <CheckCircle2 size={20} className="shrink-0 fill-green-600 text-white" aria-hidden />
          <p className="min-w-0 flex-1"><strong>Accomplish more on your to-do list with Zoom Workplace Pro!</strong> &nbsp;You’ll get longer meetings, unlimited AI note-taking with My Notes, 10GB Cloud Storage, and more! <Link href="/profile" className="text-zoom-blue">Upgrade today</Link></p>
          <button type="button" aria-label="Dismiss promotion" className="px-1 text-zoom-schedule-control-muted" onClick={() => setShowPromotion(false)}>×</button>
        </div>}
        <div className="lg:grid lg:grid-cols-[clamp(215px,22vw,300px)_minmax(0,1fr)]">
          <Sidebar activeItem="Meetings" />
          <main className="min-w-0 px-5 pb-10 pt-7 sm:px-8 lg:px-8">
            <Link href="/dashboard#upcoming" className="inline-flex items-center gap-1 text-sm text-zoom-blue hover:underline"><ChevronLeft size={16} aria-hidden />Back to Meetings</Link>
            {created ? (
              <section className="mx-auto mt-8 max-w-[760px] rounded-xl border border-zoom-schedule-card-border p-6 shadow-sm">
                <h1 className="text-2xl font-semibold">{editCode ? "Meeting updated" : "Meeting scheduled"}</h1>
                <p className="mt-4">{created.title} is in your Upcoming meetings{editCode ? " with the new details" : ""}.</p>
                <p className="mt-2 text-sm text-zoom-grey">Meeting ID: {created.formatted_code}</p>{created.passcode && <p className="mt-1 text-sm text-zoom-grey">Passcode: {created.passcode}</p>}
                <div className="mt-5 flex flex-wrap gap-3"><CopyInviteButton meetingCode={created.meeting_code} pwd={created.invite_pwd} /><button type="button" onClick={() => router.push("/dashboard#upcoming")} className="rounded-lg bg-zoom-schedule-action px-5 py-2 text-sm font-medium text-white">Done</button></div>
              </section>
            ) : (
              <form onSubmit={save} className="mx-auto max-w-[965px] pb-12">
                <h1 className="mb-7 mt-5 text-xl font-semibold">{editCode ? "Edit Meeting" : "Schedule Meeting"}</h1>
                {loadingEdit && <p role="status" className="mb-5 rounded-lg bg-blue-50 px-4 py-3 text-sm">Loading meeting details…</p>}
                <div className="space-y-5">
                  <div className={rowClass}><label className={rowLabel} htmlFor="schedule-title"><span className="mr-1 text-red-500">*</span>Topic</label><input id="schedule-title" className={field} value={title} onChange={event => setTitle(event.target.value)} required maxLength={200} /></div>
                  <div className={rowClass}><span /><div className="min-w-0">{showDescription ? <textarea value={description} onChange={event => setDescription(event.target.value)} maxLength={2000} rows={3} placeholder="Description" className="w-full rounded-xl border border-zoom-schedule-field-border p-3 text-sm outline-none focus:border-zoom-schedule-action" /> : <button type="button" onClick={() => setShowDescription(true)} className="text-sm text-zoom-blue">＋ Add Description</button>}</div></div>

                  <div className={rowClass}><span className={rowLabel}>When</span><div className="min-w-0">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_104px]">
                      <input aria-label="Meeting date" type="date" value={date} onChange={event => setDate(event.target.value)} required className={field} />
                      <div className="grid grid-cols-[1fr_1fr] gap-2"><select aria-label="Hour" value={hour} onChange={event => setHour(event.target.value)} className={selectClass}>{Array.from({ length: 12 }, (_, i) => String(i + 1)).map(value => <option key={value} value={value}>{value}</option>)}</select><input aria-label="Minute" type="number" min={0} max={59} step={1} inputMode="numeric" value={minute} onChange={event => setMinute(event.target.value)} onBlur={event => { const n = Math.min(59, Math.max(0, Number(event.target.value) || 0)); setMinute(pad(n)); }} className={field} /></div>
                      <select aria-label="AM or PM" value={period} onChange={event => setPeriod(event.target.value)} className={selectClass}><option>AM</option><option>PM</option></select>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-zoom-schedule-callout px-3 py-2 text-sm"><CalendarDays size={15} className="text-zoom-blue" aria-hidden /><span>Let your invitee pick a time instead.</span><button type="button" onClick={() => setError("Booking links are available from the MyHome dashboard.")} className="ml-auto rounded-full bg-zoom-schedule-quiet px-3 py-1 text-xs text-zoom-blue">Share booking link <ExternalLink size={12} className="inline" aria-hidden /></button></div>
                  </div></div>

                  <div className={rowClass}><span className={rowLabel}>Duration</span><div className="flex flex-wrap items-center gap-2"><select aria-label="Duration hours" className={`${selectClass} w-[150px]`} value={durationHours} onChange={event => setDurationHours(Number(event.target.value))}>{Array.from({ length: 13 }, (_, i) => <option key={i} value={i}>{i}</option>)}</select><span className="text-sm">hr</span><input aria-label="Duration minutes" type="number" min={0} max={59} step={1} inputMode="numeric" className={`${field} w-[150px]`} value={durationMinutes} onChange={event => setDurationMinutes(Math.min(59, Math.max(0, Number(event.target.value) || 0)))} /><span className="text-sm">min</span></div></div>

                  <div className="rounded-xl border border-zoom-schedule-warning-border bg-zoom-schedule-warning px-4 py-3 text-sm"><p className="flex gap-3"><AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" aria-hidden /><span>You can schedule meetings for up to 40 minutes each with your current Basic plan. Need more time? <Link href="/profile" className="text-zoom-blue">Upgrade to Zoom Workplace Pro</Link></span></p></div>

                  <div className={rowClass}><label className={rowLabel} htmlFor="timezone">Time Zone</label><select id="timezone" className={`${selectClass} w-full sm:max-w-[490px]`} value={timezone} onChange={event => setTimezone(event.target.value)}>{timezoneOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
                  {!editCode && <div className={rowClass}><span /><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={recurring} onChange={event => setRecurring(event.target.checked)} className="accent-zoom-schedule-action" />Recurring meeting</label></div>}
                  {!editCode && recurring && <div className={rowClass}><span /><div className="flex gap-3"><select aria-label="Recurrence" className={field} value={recurrence} onChange={event => setRecurrence(event.target.value)}><option value="weekly">Weekly</option><option value="daily">Daily</option><option value="monthly">Monthly</option></select><select aria-label="Recurrence interval" className={field} value={recurrenceEvery} onChange={event => setRecurrenceEvery(Number(event.target.value))}><option value={1}>Every 1</option><option value={2}>Every 2</option><option value={3}>Every 3</option></select></div></div>}
                  <div className={rowClass}><label className={rowLabel} htmlFor="invitees">Invitees</label><input id="invitees" className={`${field} w-full sm:max-w-[490px]`} value={invitees} onChange={event => setInvitees(event.target.value)} placeholder="Enter user names or email addresses" /></div>
                  <div className={rowClass}><span /><div className="rounded-xl border border-zoom-schedule-warning-border bg-zoom-schedule-warning px-4 py-3 text-sm"><p className="flex gap-3"><AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" aria-hidden /><span>Participants won’t receive this meeting invite until your calendar is connected.<br /><button type="button" onClick={() => router.push("/calendar")} className="text-zoom-blue">Connect calendar</button></span></p></div></div>

                  <div className="mt-8 border-t border-zoom-schedule-divider pt-6">
                    {editCode ? <div className={rowClass}><span className={rowLabel}>Meeting ID</span><span className="pt-2 text-sm">{editCode.replace(/(\d{3})(\d{4})(\d{4})/, "$1 $2 $3")} <span className="text-zoom-schedule-muted">(stays the same when you edit)</span></span></div> : <div className={rowClass}><span className={rowLabel}>Meeting ID</span><div className="flex flex-wrap gap-x-7 gap-y-2 text-sm"><label className="flex items-center gap-2"><input type="radio" name="meetingId" checked={!usePersonalCode} onChange={() => setUsePersonalCode(false)} className="accent-zoom-schedule-action" />Generate Automatically</label><label className="flex items-center gap-2 text-zoom-schedule-ink-soft"><input type="radio" name="meetingId" checked={usePersonalCode} onChange={() => setUsePersonalCode(true)} disabled={!user?.personal_meeting_code} className="accent-zoom-schedule-action" />Personal Meeting ID {user?.personal_meeting_formatted || "—"}</label></div></div>}
                    {!editCode && <div className={`${rowClass} mt-5`}><label className={rowLabel} htmlFor="template">Template</label><select id="template" className={`${selectClass} w-full sm:max-w-[490px]`} defaultValue="" onChange={event => { const templates: Record<string, { title: string; description: string }> = { sync: { title: "Weekly team sync", description: "Status updates, blockers and plans for the week." }, review: { title: "Project review", description: "Review progress, risks and next milestones." } }; const picked = templates[event.target.value]; if (picked) { setTitle(picked.title); setDescription(picked.description); setShowDescription(true); } }}><option value="">Select a template</option><option value="sync">Weekly team sync</option><option value="review">Project review</option></select></div>}
                    <div className={`${rowClass} mt-5`}><span className={rowLabel}>Whiteboard <Info size={13} className="ml-1 inline text-zoom-schedule-help" /></span><div><button type="button" onClick={() => setNotice("The shared whiteboard opens from inside the meeting room (Share → Whiteboard).")} className="rounded-xl bg-zoom-schedule-action-surface px-4 py-2 text-sm text-zoom-blue">▱ Add Whiteboard</button></div></div>
                    <div className={`${rowClass} mt-5`}><span className={rowLabel}>Docs</span><div><button type="button" onClick={() => setNotice("Meeting notes are built in: open My Notes in the meeting room to write and save notes for this meeting.")} className="rounded-xl bg-zoom-schedule-action-surface px-4 py-2 text-sm text-zoom-blue">▤ Add Docs</button></div></div>
                    <div className={`${rowClass} mt-5`}><span className={rowLabel}>Security</span><div className="space-y-3 text-sm">
                      <div className="flex flex-wrap items-center gap-3"><label className="flex items-center gap-2"><input type="checkbox" checked={passcodeEnabled} onChange={event => setPasscodeEnabled(event.target.checked)} className="accent-zoom-schedule-action" />Passcode</label><input aria-label="Passcode" value={passcode} onChange={event => setPasscode(event.target.value)} disabled={!passcodeEnabled} className={`${field} w-[200px] disabled:bg-zoom-schedule-disabled-surface disabled:text-zoom-schedule-disabled-ink`} /></div>
                      <p className="pl-6 text-sm text-zoom-schedule-muted">Only users who have the invite link or passcode can join the meeting</p>
                      <label className="block"><input type="checkbox" checked={waitingRoom} onChange={event => setWaitingRoom(event.target.checked)} className="mr-2 accent-zoom-schedule-action" />Waiting Room</label><p className="pl-6 text-sm text-zoom-schedule-muted">Only users admitted by the host can join the meeting</p>
                    </div></div>
                    <div className="my-7 border-t border-zoom-schedule-divider" />
                    <div className={rowClass}><span className={rowLabel}>Encryption</span><div className="flex flex-wrap gap-x-8 gap-y-3 text-sm"><label className="flex items-center gap-2"><input type="radio" name="encryption" checked={encryption === "enhanced"} onChange={() => setEncryption("enhanced")} className="accent-zoom-schedule-action" /><span className="text-green-600">⬟</span>Enhanced encryption</label><label className="flex items-center gap-2 text-zoom-schedule-muted"><input type="radio" name="encryption" disabled className="accent-zoom-schedule-action" /><span className="text-green-600">⬟</span>End-to-end encryption (not available in this clone)</label></div></div>
                    {!editCode && <div className={`${rowClass} mt-6`}><span className={rowLabel}>Zoom AI</span><div className="space-y-3 text-sm"><strong className="block">Zoom AI</strong><label className="flex items-center gap-2"><input type="checkbox" checked={autoAi} onChange={event => { setAutoAi(event.target.checked); if (!event.target.checked) { setAutoQuestions(false); setAutoSummary(false); } }} className="accent-zoom-schedule-action" />Automatically start Zoom AI</label><label className="ml-6 flex items-center gap-2"><input type="checkbox" checked={autoQuestions} onChange={event => setAutoQuestions(event.target.checked)} disabled={!autoAi} className="accent-zoom-schedule-action" />Automatically start meeting questions</label><label className="ml-6 flex items-center gap-2"><input type="checkbox" checked={autoSummary} onChange={event => setAutoSummary(event.target.checked)} disabled={!autoAi} className="accent-zoom-schedule-action" />Automatically start meeting summary</label><p className="ml-6 text-zoom-blue">Enable and auto-start summaries and questions for this and all future meetings.</p></div></div>}
                    <div className={`${rowClass} mt-6`}><span className={rowLabel}>Workflow</span><button type="button" onClick={() => setNotice("Workflows are not part of this clone; meeting notes, chat and the AI summary cover the in-meeting follow-up tools.")} className="text-left text-sm text-zoom-blue">Attach workflow to this meeting</button></div>
                    {!editCode && <div className={`${rowClass} mt-6`}><span className={rowLabel}>My Notes</span><div className="space-y-3 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={allowNotes} onChange={event => setAllowNotes(event.target.checked)} className="accent-zoom-schedule-action" />Allow participants to transcribe meeting with My Notes</label><label className="ml-6 flex items-center gap-2"><input type="radio" name="notesAudience" className="accent-zoom-schedule-action" />Only participants in your organization</label><label className="ml-6 flex items-center gap-2"><input type="radio" name="notesAudience" defaultChecked className="accent-zoom-schedule-action" />All participants</label></div></div>}
                    <div className={`${rowClass} mt-6`}><span className={rowLabel}>Meeting chat</span><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allowChat} onChange={event => setAllowChat(event.target.checked)} className="accent-zoom-schedule-action" />Allow users to access meeting chats before and after the meeting</label></div>
                    <div className={`${rowClass} mt-6`}><span className={rowLabel}>Video</span><div className="space-y-3 text-sm"><div className="grid grid-cols-[110px_auto_auto] items-center gap-4"><span>Host</span><label><input type="radio" name="hostVideo" checked={hostVideo === "on"} onChange={() => setHostVideo("on")} className="mr-2 accent-zoom-schedule-action" />on</label><label><input type="radio" name="hostVideo" checked={hostVideo === "off"} onChange={() => setHostVideo("off")} className="mr-2 accent-zoom-schedule-action" />off</label></div><div className="grid grid-cols-[110px_auto_auto] items-center gap-4"><span>Participant</span><label><input type="radio" name="participantVideo" checked={participantVideo === "on"} onChange={() => setParticipantVideo("on")} className="mr-2 accent-zoom-schedule-action" />on</label><label><input type="radio" name="participantVideo" checked={participantVideo === "off"} onChange={() => setParticipantVideo("off")} className="mr-2 accent-zoom-schedule-action" />off</label></div></div></div>
                    <div className={`${rowClass} mt-6`}><span className={rowLabel}>Options</span><button type="button" onClick={() => setAdvanced(!advanced)} className="justify-self-start text-sm text-zoom-blue">{advanced ? "Hide" : "Show"}</button></div>
                    {advanced && <div className="ml-0 mt-4 space-y-3 text-sm sm:ml-[170px]"><label className="flex items-center gap-2"><input type="checkbox" checked={joinAnytime} onChange={event => setJoinAnytime(event.target.checked)} className="accent-zoom-schedule-action" />Allow participants to join anytime</label><label className="flex items-center gap-2"><input type="checkbox" checked={muteOnEntry} onChange={event => setMuteOnEntry(event.target.checked)} className="accent-zoom-schedule-action" />Mute participants upon entry</label><label className="flex items-center gap-2"><input type="checkbox" checked={autoRecord} onChange={event => setAutoRecord(event.target.checked)} className="accent-zoom-schedule-action" />Automatically record meeting</label></div>}
                  </div>
                </div>
                {notice && <p role="status" className="mt-5 rounded-lg bg-blue-50 px-4 py-3 text-sm text-zoom-dark">{notice}</p>}
                {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
                <div className="mt-8 flex gap-2 sm:ml-[170px]"><button type="submit" disabled={submitting || !user} className="rounded-xl bg-zoom-schedule-action px-5 py-2 text-sm font-semibold text-white hover:bg-zoom-schedule-action-hover disabled:opacity-60">{submitting ? "Saving…" : editCode ? "Save changes" : "Save"}</button><button type="button" onClick={() => router.push("/dashboard")} className="rounded-xl bg-zoom-work-field px-5 py-2 text-sm text-zoom-blue">Cancel</button></div>
              </form>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
