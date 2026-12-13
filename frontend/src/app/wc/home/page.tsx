"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "@/components/LocalLink";
import { useRouter } from "next/navigation";
import { Bell, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CirclePlus, Clock3, Contact, Ellipsis, Home, MessageSquare, Search, Settings, VideoOff } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import MeetingFeedback from "@/components/MeetingFeedback";

type ModalKind = "settings" | null;
const rail = [
  { label: "Home", href: "/wc/home", Icon: Home },
  { label: "Chat", href: "/chat", Icon: MessageSquare },
  { label: "Calendar", href: "/calendar", Icon: CalendarDays },
  { label: "Contacts", href: "/contacts", Icon: Contact },
];

export default function DashboardPage() {
  const { user, loading, sessionError, refreshSession, logout } = useAuth();
  const router = useRouter();
  const [modal, setModal] = useState<ModalKind>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [newMeetingMenu, setNewMeetingMenu] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [showCalendarNotice, setShowCalendarNotice] = useState(true);
  // Start null so server and first client render match; the clock
  // fills in after mount. The selected calendar day is separate
  // state so the 30-second tick never undoes prev/next navigation.
  const [clock, setClock] = useState<Date | null>(null);
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);

  useEffect(() => {
    setClock(new Date());
    setSelectedDay(new Date());
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.has("schedule")) {
      router.replace("/meeting/schedule");
    } else if (query.has("settings")) {
      setModal("settings");
      window.history.replaceState(window.history.state, "", "/wc/home");
    }
  }, [router]);

  const startMeeting = useCallback(async (mode: "video-off" | "video-on" | "screen-share" = "video-on") => {
    if (!user || starting) return;
    setStarting(true);
    setError("");
    try {
      const meeting = await api.createInstantMeeting();
      sessionStorage.setItem(`meeting-entry:${meeting.meeting_code}`, JSON.stringify({ name: user.name, videoOff: mode !== "video-on", shareOnly: mode === "screen-share" }));
      router.push(`/s/${meeting.meeting_code}#success`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the meeting.");
      setStarting(false);
    }
  }, [router, starting, user]);

  const initials = user?.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() ?? "DU";
  const formattedTime = clock ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(clock) : "--:--";
  const formattedDate = clock ? new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(clock) : "";

  return (
    <div className="flex h-dvh min-h-[620px] flex-col overflow-hidden bg-zoom-work-bg text-zoom-work-ink">
      <MeetingFeedback />
      <header className="z-20 flex h-[64px] shrink-0 items-center gap-4 border-b border-zoom-work-line bg-white px-4 lg:px-5">
        <Link href="/" aria-label="Zoom home" className="flex shrink-0 items-center gap-3 border-r border-zoom-work-line pr-3">
          <Image src="/zoom-reference/logo-zoom@2x.png" alt="Zoom" width={88} height={27} className="h-auto w-[86px]" />
          <span className="hidden text-[23px] font-semibold tracking-tight sm:block">Workplace</span>
        </Link>
        <button type="button" className="hidden items-center gap-1 whitespace-nowrap px-2 text-sm text-zoom-work-muted hover:text-zoom-link-blue md:flex">Discover products<ChevronDown size={15}/></button>
        <Link href="/support" className="hidden px-2 text-sm text-zoom-work-muted hover:text-zoom-link-blue xl:block">Pricing</Link>
        <div className="hidden items-center gap-1 text-zoom-work-muted lg:flex"><button aria-label="Back" onClick={() => router.back()} className="rounded p-1 hover:bg-slate-100"><ChevronLeft size={18}/></button><button aria-label="Forward" onClick={() => router.forward()} className="rounded p-1 hover:bg-slate-100"><ChevronRight size={18}/></button><button aria-label="Recent" className="rounded p-1 hover:bg-slate-100"><Clock3 size={16}/></button></div>
        <label className="ml-auto flex h-9 w-full max-w-[290px] items-center gap-2 rounded-lg bg-zoom-work-field px-3 text-sm text-zoom-work-muted"><Search size={17}/><input aria-label="Search" placeholder="Search (Ctrl+K)" className="w-full bg-transparent outline-none placeholder:text-zoom-work-muted" /></label>
        <div className="hidden items-center gap-2 md:flex"><Link href="/profile" className="whitespace-nowrap px-2 text-sm text-zoom-work-muted">Admin Center</Link><Link href="/test" className="rounded-xl bg-zoom-work-field px-4 py-2 text-sm text-zoom-link-blue">Download</Link><Link href="/profile" className="rounded-xl bg-zoom-link-blue px-4 py-2 text-sm font-medium text-white">Upgrade</Link></div>
        <button type="button" aria-label="Notifications" className="hidden rounded-full p-2 text-zoom-work-muted hover:bg-slate-100 sm:block"><Bell size={18}/></button>
        <div className="relative">
          <button type="button" aria-label="Profile" aria-expanded={profileOpen} onClick={() => setProfileOpen(v => !v)} className="relative grid size-9 place-items-center rounded-full bg-blue-100 text-xs font-semibold text-blue-800">{initials}<span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-white bg-green-500"/></button>
          {profileOpen && <div className="absolute right-0 top-11 z-30 w-56 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-xl"><p className="truncate font-medium">{user?.name ?? "Demo User"}</p><p className="mb-2 truncate text-xs text-slate-500">{user?.email ?? "Local workspace"}</p><button onClick={() => { setProfileOpen(false); setModal("settings"); }} className="w-full rounded-lg px-2 py-2 text-left hover:bg-slate-50">Settings</button><button onClick={async () => { try { await logout(); } catch { /* session already gone */ } router.push("/"); }} className="w-full rounded-lg px-2 py-2 text-left hover:bg-slate-50">Sign out</button></div>}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-1.5 p-1.5">
        <aside className="flex w-[74px] shrink-0 flex-col items-center gap-1 rounded-l-xl bg-zoom-work-rail py-2">
          {rail.map(({ label, href, Icon }, index) => <Link key={label} href={href} aria-current={index === 0 ? "page" : undefined} className={`flex h-[58px] w-[64px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] ${index === 0 ? "bg-white text-slate-800" : "text-zoom-work-muted hover:bg-white/70"}`}><Icon size={19} strokeWidth={1.8}/>{label}</Link>)}
          <div className="relative mt-0.5 w-full">
            <button type="button" onClick={() => setShowMore(v => !v)} aria-expanded={showMore} className={`mx-auto flex h-[58px] w-[64px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] ${showMore ? "bg-white" : "text-zoom-work-muted hover:bg-white/70"}`}><Ellipsis size={20}/>More</button>
            {showMore && <div className="absolute left-[68px] top-0 z-20 grid w-[220px] grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-3 shadow-xl">{([["Scheduler", null], ["Notes", "/notes"], ["Meetings", "/meetings"], ["Test", "/test"], ["Profile", "/profile"], ["Support", "/support"]] as const).map(([item, href]) => href ? <Link key={item} href={href} onClick={() => setShowMore(false)} className="rounded-lg px-1 py-3 text-center text-[11px] hover:bg-blue-50">{item}</Link> : <span key={item} aria-disabled="true" title="Not included in this assessment clone" className="cursor-not-allowed rounded-lg px-1 py-3 text-center text-[11px] opacity-50">{item}</span>)}</div>}
          </div>
          <button type="button" onClick={() => setModal("settings")} className="mt-auto flex h-[58px] w-[64px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] text-zoom-work-muted hover:bg-white/70"><Settings size={19}/>Settings</button>
        </aside>

        <main className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-white">
          <div className="mx-auto min-h-full w-full max-w-[1480px] px-4 pb-12 pt-10 sm:px-8 lg:pt-14">
            {loading && <p role="status" className="mx-auto max-w-[600px] text-sm text-slate-500">Loading your workspace…</p>}
            {!loading && !user && <div role="alert" className="mx-auto mb-5 flex max-w-[600px] items-center justify-between gap-3 rounded-lg bg-red-50 p-3 text-sm text-red-800"><span>{sessionError || "The meeting server is unavailable."}</span><button onClick={() => void refreshSession()} className="shrink-0 rounded-lg border border-red-300 px-3 py-1.5">Retry</button></div>}
            {error && <p role="alert" className="mx-auto mb-4 max-w-[600px] rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
            {notice && <p role="status" className="mx-auto mb-4 max-w-[600px] rounded-lg bg-blue-50 p-3 text-sm text-blue-800">{notice}</p>}
            <section className="mx-auto flex max-w-[600px] flex-col items-center">
              <p className="mt-1 text-[38px] font-semibold leading-tight tabular-nums tracking-tight sm:text-[40px]">{formattedTime}</p>
              <p className="mt-1 text-base text-zoom-work-muted">{formattedDate}</p>
              <div className="mt-7 flex items-start justify-center gap-10 sm:gap-14">
                <div className="relative flex min-w-[90px] flex-col items-center gap-2 text-sm text-zoom-work-muted"><button type="button" onClick={() => void startMeeting()} disabled={!user || starting} aria-label="Start new meeting" className="group grid size-14 place-items-center rounded-[20px] bg-zoom-work-orange text-white hover:brightness-95 disabled:opacity-60"><VideoOff size={25}/></button><div className="flex items-center"><button type="button" onClick={() => void startMeeting()} disabled={!user || starting}>{starting ? "Starting…" : "New meeting"}</button><button type="button" aria-label="New meeting options" aria-expanded={newMeetingMenu} onClick={() => setNewMeetingMenu(value => !value)} className="ml-1 rounded hover:text-zoom-link-blue"><ChevronDown size={12}/></button></div>{newMeetingMenu && <div className="absolute left-1/2 top-[88px] z-30 w-[190px] -translate-x-1/2 rounded-lg border border-slate-200 bg-white p-1 text-sm text-slate-800 shadow-xl">{[["With Video Off","video-off"],["With Video On","video-on"],["Screen Share Only","screen-share"]].map(([label, mode])=><button key={mode} onClick={()=>{setNewMeetingMenu(false);void startMeeting(mode as "video-off"|"video-on"|"screen-share");}} className="w-full rounded-md px-3 py-2 text-left hover:bg-slate-50">{label}</button>)}</div>}</div>
                <button type="button" onClick={() => router.push("/join")} className="group flex min-w-[74px] flex-col items-center gap-2 text-sm text-zoom-work-muted"><span className="grid size-14 place-items-center rounded-[20px] bg-zoom-link-blue text-white group-hover:brightness-95"><CirclePlus size={26}/></span><span>Join</span></button>
                <button type="button" onClick={() => router.push("/meeting/schedule")} disabled={!user} className="group flex min-w-[74px] flex-col items-center gap-2 text-sm text-zoom-work-muted disabled:opacity-60"><span className="grid size-14 place-items-center rounded-[20px] bg-zoom-link-blue text-white group-hover:brightness-95"><CalendarDays size={25}/></span><span>Schedule</span></button>
              </div>

              <div className="mt-6 grid w-full grid-cols-1 gap-3 sm:grid-cols-3">
                {[{ label: "Recordings", icon: "◉" }, { label: "Summaries", icon: "▧" }, { label: "My Notes", icon: "♢" }].map(({ label, icon }) => <button key={label} onClick={() => setNotice(`${label} will appear here when available.`)} className="flex h-[56px] items-center gap-3 rounded-2xl border border-zoom-work-line px-4 text-sm font-medium hover:bg-slate-50"><span className="grid size-9 place-items-center rounded-xl bg-blue-50 text-base text-blue-500">{icon}</span>{label}</button>)}
              </div>

              <section aria-label="Calendar overview" className="mt-4 w-full overflow-hidden rounded-xl border border-zoom-work-line">
                {showCalendarNotice && <div className="flex min-h-[70px] items-center gap-3 border-b border-blue-200 bg-blue-50/40 px-4 py-3 text-sm"><span className="grid size-5 shrink-0 place-items-center rounded-full border border-zoom-link-blue text-zoom-link-blue">i</span><p className="flex-1 text-left">You haven’t connected your calendar yet. <button type="button" onClick={() => router.push("/calendar")} className="text-zoom-link-blue">Connect now</button> to manage all your meetings and events in one place.</p><button type="button" aria-label="Dismiss calendar message" onClick={() => setShowCalendarNotice(false)} className="px-1 text-slate-500">×</button></div>}
                <div className="flex items-center justify-center gap-1 border-b border-zoom-work-line py-4 text-sm font-medium"><span>{selectedDay ? new Intl.DateTimeFormat(undefined,{weekday:"short",month:"short",day:"numeric"}).format(selectedDay) : "Today"}</span><ChevronDown size={14}/></div>
                <div className="flex items-center gap-4 px-4 py-3 text-sm text-zoom-work-muted"><button type="button" onClick={() => setSelectedDay(new Date())} className="rounded-full border border-slate-300 px-3 py-1">Today</button><button type="button" aria-label="Previous day" onClick={() => setSelectedDay(value => new Date((value ?? new Date()).getTime()-86400000))}><ChevronLeft size={17}/></button><button type="button" aria-label="Next day" onClick={() => setSelectedDay(value => new Date((value ?? new Date()).getTime()+86400000))}><ChevronRight size={17}/></button><button type="button" onClick={() => router.push("/calendar")} className="ml-auto rounded px-2 py-1 hover:bg-slate-100"><Ellipsis size={18}/></button></div>
              </section>
            </section>
          </div>
        </main>
      </div>
      {modal === "settings" && <SettingsModal onClose={() => setModal(null)} />}
    </div>
  );
}

function SettingsModal({ onClose }: { onClose: () => void }) {
  const [section, setSection] = useState("General");
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try { setPrefs(JSON.parse(localStorage.getItem("zc:settings") ?? "{}") as Record<string, boolean>); } catch { setPrefs({}); }
  }, []);
  function setPref(key: string, value: boolean) {
    setPrefs(current => {
      const next = { ...current, [key]: value };
      try { localStorage.setItem("zc:settings", JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-3" onClick={onClose}><section role="dialog" aria-modal="true" aria-label="Settings" onClick={e => e.stopPropagation()} className="flex h-[min(620px,90vh)] w-full max-w-[820px] flex-col overflow-hidden rounded-lg bg-white shadow-2xl"><header className="flex h-14 items-center justify-between border-b px-5"><h2 className="text-xl">Settings</h2><button onClick={onClose} aria-label="Close settings" className="text-2xl leading-none">×</button></header><div className="flex min-h-0 flex-1"><nav className="w-[150px] shrink-0 border-r p-3">{["General", "Audio", "Video", "Chat", "My account"].map(name => <button key={name} onClick={() => setSection(name)} className={`mb-1 w-full rounded-lg px-3 py-2 text-left text-sm ${section === name ? "bg-blue-600 text-white" : "hover:bg-slate-100"}`}>{name}</button>)}</nav><div className="flex-1 p-6"><h3 className="mb-4 font-semibold">{section}</h3>{section === "General" ? <><h4 className="mb-2 font-medium">Navigation</h4><p className="mb-6 text-sm text-slate-500">Drag items to reorder the toolbar.</p><label className="flex items-center justify-between border-t py-4 text-sm">Always join from browser<input type="checkbox" checked={prefs.joinFromBrowser ?? true} onChange={event => setPref("joinFromBrowser", event.target.checked)} className="accent-blue-600" /></label><p className="text-xs text-slate-500">Skip the desktop app prompt and join meetings directly in this browser.</p><label className="mt-5 flex items-center gap-2 text-sm"><input type="checkbox" checked={prefs.autoCall ?? false} onChange={event => setPref("autoCall", event.target.checked)} />Automatically receive a call when a scheduled meeting starts</label><p className="mt-3 text-xs text-slate-500">Preferences are saved in this browser.</p></> : <p className="text-sm text-slate-600">{section} preferences for this browser are ready to configure.</p>}</div></div></section></div>;
}
