"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import WorkplaceShell from "@/components/WorkplaceShell";
import ScheduleMeetingModal from "@/components/ScheduleMeetingModal";
import { useAuth } from "@/lib/auth-context";
import { api } from "@/lib/api";
import { parseMeetingTime } from "@/lib/format";
import type { Meeting } from "@/lib/types";

function mondayOf(date: Date) {
  const monday = new Date(date);
  monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);
  return monday;
}

export default function CalendarPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [current, setCurrent] = useState(() => new Date());
  const [showConnect, setShowConnect] = useState(true);
  const [calendarNotice, setCalendarNotice] = useState(false);
  const [schedule, setSchedule] = useState(false);
  const [scheduleStart, setScheduleStart] = useState<Date | undefined>(undefined);
  const [loadError, setLoadError] = useState("");
  const [todayOnly, setTodayOnly] = useState(false);
  const [view, setView] = useState("Work week");
  const monthStart = new Date(current.getFullYear(), current.getMonth(), 1);
  const gridStart = mondayOf(monthStart);
  const miniDays = Array.from({ length: 42 }, (_, i) => { const day = new Date(gridStart); day.setDate(gridStart.getDate() + i); return day; });
  const weekStart = mondayOf(current);
  const weekDays = Array.from({ length: view === "Work week" ? 5 : 7 }, (_, i) => { const day = new Date(weekStart); day.setDate(weekStart.getDate() + i); return day; });
  const monthLabel = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(current);
  function moveMonth(step: number) { setCurrent(d => new Date(d.getFullYear(), d.getMonth() + step, 1)); }
  function moveWeek(step: number) { setCurrent(d => { const next = new Date(d); next.setDate(next.getDate() + step * 7); return next; }); }
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const loadMeetings = useCallback(async () => {
    try {
      setMeetings(await api.upcomingMeetings());
      setLoadError("");
    } catch {
      setLoadError("Meetings could not be loaded. Check your connection and refresh.");
    }
  }, []);
  const visibleMeetings = todayOnly ? meetings.filter(item => sameDay(parseMeetingTime(item.start_time), new Date())) : meetings;
  useEffect(() => { if (user) void loadMeetings(); }, [user, loadMeetings]);
  return <WorkplaceShell active="Calendar"><div className="flex h-full min-h-0 flex-col">
    {showConnect && <div className="mx-2 mt-2 flex min-h-[54px] items-center gap-3 rounded-xl border border-blue-300 bg-blue-50 px-4 text-sm"><span className="grid size-5 shrink-0 place-items-center rounded-full border border-blue-500 text-blue-600">i</span><p className="flex-1">Meetings you schedule appear here automatically. To add one to Google Calendar or Outlook, open it and choose Add to calendar.</p><button aria-label="Dismiss" onClick={() => setShowConnect(false)}><X size={16}/></button></div>}
    {calendarNotice && <div role="status" className="mx-2 mt-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-slate-700">External calendar sync needs a calendar provider connection. Local meeting scheduling and calendar events are available now.</div>}
    {loadError && <div role="alert" className="mx-2 mt-2 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">{loadError}</div>}
    <div className="flex min-h-0 flex-1">
      <aside className="hidden w-[280px] shrink-0 border-r border-zoom-work-line p-4 md:block"><div className="flex items-center justify-between"><button onClick={() => setCalendarNotice(v => !v)} className="flex items-center gap-2 text-sm text-blue-600"><CalendarDays size={17}/>Calendar sync</button><button aria-label="Create event" onClick={() => setSchedule(true)} className="grid size-9 place-items-center rounded-full bg-blue-600 text-white"><Plus size={19}/></button></div><div className="mt-7 flex items-center justify-between text-sm"><button onClick={() => moveMonth(-1)} aria-label="Previous month"><ChevronLeft size={16}/></button><strong>{monthLabel}</strong><button onClick={() => moveMonth(1)} aria-label="Next month"><ChevronRight size={16}/></button></div><div className="mt-4 grid grid-cols-7 text-center text-xs text-slate-500">{["M","T","W","T","F","S","S"].map((x,i)=><span key={`${x}${i}`} className="py-2">{x}</span>)}{miniDays.map((day,i)=><button key={i} onClick={() => setCurrent(day)} className={`mx-auto grid size-8 place-items-center rounded-full text-xs ${day.getMonth() !== current.getMonth() ? "text-slate-300" : "text-slate-700"} ${sameDay(day,current) ? "border border-blue-500 bg-blue-50 text-blue-700" : "hover:bg-slate-100"}`}>{day.getDate()}</button>)}</div><div className="mt-8 flex items-center gap-2 text-sm"><span className="grid size-6 place-items-center rounded-full bg-blue-600 text-[10px] text-white">{user?.name.slice(0,1).toUpperCase() ?? "D"}</span>{user?.name ?? "Demo User"}</div></aside>
      <section className="flex min-w-0 flex-1 flex-col"><header className="flex min-h-[64px] flex-wrap items-center gap-3 border-b px-4 py-2"><button onClick={() => setCurrent(new Date())} className="rounded-lg border px-3 py-2 text-sm">Today</button><button aria-label="Previous week" onClick={() => moveWeek(-1)}><ChevronLeft size={20}/></button><button aria-label="Next week" onClick={() => moveWeek(1)}><ChevronRight size={20}/></button><h1 className="min-w-[170px] text-lg font-semibold text-zoom-work-muted">{monthLabel}</h1><div className="ml-auto flex items-center gap-3"><button aria-label="Refresh" onClick={() => void loadMeetings()} className="text-slate-500 hover:text-slate-700"><RefreshCw size={17}/></button><button aria-label="Filter: show today only" aria-pressed={todayOnly} onClick={() => setTodayOnly(v => !v)} className={todayOnly ? "text-blue-600" : "text-slate-500 hover:text-slate-700"}><SlidersHorizontal size={17}/></button><select value={view} onChange={e => setView(e.target.value)} className="rounded-md bg-white px-2 py-1.5 text-sm outline-none"><option>Work week</option><option>Week</option></select></div></header>
        <div className="grid min-h-0 flex-1 overflow-auto" style={{gridTemplateColumns:`56px repeat(${weekDays.length},minmax(90px,1fr))`}}><div className="sticky top-0 z-[1] border-b bg-white"/><div className="sticky top-0 z-[1] grid border-b bg-white" style={{gridColumn:"2 / -1",gridTemplateColumns:`repeat(${weekDays.length},minmax(90px,1fr))`}}>{weekDays.map(day=><button key={day.toISOString()} onClick={() => setCurrent(day)} className="border-l px-1 py-3 text-center text-xs"><span className="block">{new Intl.DateTimeFormat(undefined,{weekday:"short"}).format(day)}</span><span className="mt-1 inline-grid size-7 place-items-center rounded-full">{day.getDate()}</span></button>)}</div>
          {Array.from({length:24},(_,i)=>i).map(hour=><div key={hour} className="contents"><div className="h-16 border-b pr-2 pt-1 text-right text-[10px] text-slate-400">{hour === 0 ? "12 AM" : hour < 12 ? `${hour} AM` : hour === 12 ? "12 PM" : `${hour - 12} PM`}</div>{weekDays.map(day=>{const events=visibleMeetings.filter(item=>{const start=parseMeetingTime(item.start_time);return sameDay(start,day)&&start.getHours()===hour;});return <div key={`${day.toDateString()}-${hour}`} className="relative h-16 border-b border-l border-zoom-work-line"><button onClick={() => { const start = new Date(day); start.setHours(hour, 0, 0, 0); setScheduleStart(start); setSchedule(true); }} aria-label={`Create meeting at ${hour} on ${day.toDateString()}`} className="absolute inset-0 w-full hover:bg-blue-50/50" />{events.map((event,index)=><button key={event.meeting_code} type="button" onClick={()=>router.push(`/meetings/${event.meeting_code}`)} className="absolute inset-x-1 z-[1] truncate rounded bg-blue-100 px-2 py-1 text-left text-[11px] font-medium text-blue-900 hover:bg-blue-200" style={{ top: `${4 + index * 22}px` }} title={event.title}>{parseMeetingTime(event.start_time).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})} · {event.title}</button>)}</div>})}</div>)}
        </div>
      </section>
    </div>
  </div>{schedule && user && <ScheduleMeetingModal initialStart={scheduleStart} onClose={() => setSchedule(false)} onScheduled={() => { void loadMeetings(); }}/>}</WorkplaceShell>;
}
