"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "@/components/LocalLink";
import { useRouter } from "next/navigation";
import { CalendarCheck, CalendarDays, CalendarPlus, CirclePlus, History, Video } from "lucide-react";
import Navbar, { type HostMode } from "@/components/Navbar";
import Sidebar from "@/components/Sidebar";
import MeetingCard from "@/components/MeetingCard";
import LandingFooter from "@/components/landing/LandingFooter";
import Modal from "@/components/Modal";
import ScheduleMeetingModal from "@/components/ScheduleMeetingModal";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { Meeting } from "@/lib/types";

type ModalKind = "schedule" | "settings" | null;

export default function DashboardPage() {
  const { user, loading, sessionError, refreshSession } = useAuth();
  const router = useRouter();
  const [upcoming, setUpcoming] = useState<Meeting[]>([]);
  const [recent, setRecent] = useState<Meeting[]>([]);
  const [modal, setModal] = useState<ModalKind>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [loadingMeetings, setLoadingMeetings] = useState(true);

  const loadMeetings = useCallback(async () => {
    setLoadingMeetings(true);
    setError("");
    try {
      const [upcomingData, recentData] = await Promise.all([api.upcomingMeetings(), api.recentMeetings()]);
      setUpcoming(upcomingData);
      setRecent(recentData);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load meetings.");
    } finally {
      setLoadingMeetings(false);
    }
  }, []);

  useEffect(() => {
    if (user) void loadMeetings();
  }, [user, loadMeetings]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.has("schedule") || query.has("settings")) {
      setModal(query.has("schedule") ? "schedule" : "settings");
      window.history.replaceState(window.history.state, "", "/dashboard");
    }
  }, []);

  const startInstantMeeting = useCallback(async (mode: HostMode = "video-on") => {
    if (!user || starting) return;
    setError("");
    setStarting(true);
    try {
      const meeting = await api.createInstantMeeting();
      sessionStorage.setItem(`meeting-entry:${meeting.meeting_code}`, JSON.stringify({ name: user.name, videoOff: mode !== "video-on", shareOnly: mode === "screen-share" }));
      router.push(`/meeting/${meeting.meeting_code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the meeting.");
      setStarting(false);
    }
  }, [router, starting, user]);

  useEffect(() => {
    const mode = new URLSearchParams(window.location.search).get("host");
    if (user && mode) {
      window.history.replaceState(window.history.state, "", "/dashboard");
      void startInstantMeeting(mode === "video-off" || mode === "screen-share" ? mode : "video-on");
    }
  }, [user, startInstantMeeting]);

  const actions = [
    { label: starting ? "Starting…" : "Host", icon: Video, action: () => startInstantMeeting() },
    { label: "Join", icon: CirclePlus, action: () => router.push("/join") },
    { label: "Schedule", icon: CalendarDays, action: () => setModal("schedule") },
  ];
  const initials = user?.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();

  return (
    <div className="min-h-screen bg-white text-zoom-dark">
      <Navbar onSettings={() => setModal("settings")} onSchedule={() => { if (user) setModal("schedule"); else void refreshSession(); }} onHost={startInstantMeeting} />
      <div className="lg:grid lg:grid-cols-[clamp(215px,22vw,300px)_minmax(0,1fr)]">
        <Sidebar />
        <main id="overview" className="mx-auto w-full max-w-[1440px] scroll-mt-28 px-4 pb-14 pt-7 sm:px-8 sm:pt-10">
          {loading && <p role="status" className="text-sm text-zoom-grey">Loading your workspace…</p>}
          {!loading && !user && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-red-50 p-4 text-sm text-red-800">
            <p>{sessionError || "The meeting server is unavailable."}</p>
            <button type="button" onClick={() => void refreshSession()} className="rounded-lg border border-red-300 px-3 py-1.5 font-semibold hover:bg-red-100">Retry connection</button>
          </div>}
          {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-4 text-sm text-red-800">{error}</p>}
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2.12fr)_minmax(0,1fr)]">
            <div className="order-2 grid min-w-0 gap-6 xl:order-none">
              <section id="profile" className="zoom-portal-card scroll-mt-28 p-6" aria-label="Profile">
                <div className="flex items-center gap-4">
                  <span className="grid size-20 shrink-0 place-items-center rounded-2xl bg-blue-100 text-2xl font-semibold text-blue-800" aria-hidden>{initials ?? "–"}</span>
                  <div className="min-w-0"><h1 className="break-words text-2xl font-bold">{user?.name ?? "Workspace"}</h1><p className="text-sm text-zoom-grey">{user ? <>Plan: <span className="font-medium text-zoom-dark">Workplace Basic</span></> : "Waiting for connection"}</p></div>
                </div>
                <Link href="" className="zoom-portal-soft mt-6 block rounded-xl px-3 py-1.5 text-center text-sm text-zoom-blue">Manage Plan</Link>
                <Link href="" className="mt-4 block text-center text-sm text-zoom-blue">View Plan Details</Link>
              </section>
              <section className="zoom-portal-card px-4 pb-16 pt-12 sm:pt-[72px]">
                <p className="font-semibold text-zoom-blue">Workplace Pro</p>
                <h2 className="mb-4 mt-2 text-2xl font-bold">Upgrade and save!</h2>
                <Image src="/zoom-reference/meetings.jpg" width={214} height={214} alt="Zoom video meeting gallery" className="mx-auto size-[214px] rounded-[20px] object-cover object-center" />
                <p className="my-4 text-sm text-zoom-grey">Explore annual plans for Zoom Workplace Pro.</p>
                <Link href="" className="zoom-portal-blue block rounded-xl px-3 py-2 text-center text-sm text-white">Upgrade today</Link>
              </section>
              <section id="recent" className="zoom-portal-card scroll-mt-28 p-6">
                <h2 className="border-b border-zoom-border pb-4 text-2xl font-bold">Recent activity</h2>
                <div className="my-4 grid gap-3 sm:grid-cols-3">
                  {[["Recordings", ""], ["Summaries", ""], ["My Notes", ""]].map(([label, href]) => <Link key={label} href={href} className="flex items-center gap-2 rounded-2xl border border-zoom-border px-3 py-4 text-sm font-semibold hover:bg-blue-50"><History size={17} className="text-zoom-blue" aria-hidden />{label}</Link>)}
                </div>
                {recent.length > 0 ? <div className="divide-y divide-zoom-border">{recent.map(meeting => <MeetingCard key={meeting.id} meeting={meeting} showStart={meeting.status !== "ended"} />)}</div> : <p className="text-sm text-zoom-grey">No recent meetings</p>}
              </section>
            </div>
            <div className="order-1 grid min-w-0 gap-6 xl:order-none">
              <section className="zoom-portal-card p-5 sm:p-6" aria-label="Meeting shortcuts">
                <div className="grid grid-cols-3 items-start gap-1.5">
                  {actions.map(({ label, icon: Icon, action }, index) => <button key={index} type="button" aria-label={["New Meeting", "Join Meeting", "Schedule Meeting"][index]} onClick={action} disabled={!user || (index === 0 && starting)} className="group grid justify-items-center gap-2 text-sm text-zoom-grey disabled:opacity-60">
                    <span className={`grid size-[50px] place-items-center rounded-[14px] text-white group-hover:brightness-95 ${index === 0 ? "zoom-portal-host" : "zoom-portal-blue"}`}><Icon size={23} aria-hidden /></span>{label}
                  </button>)}
                </div>
                <div className="border-b border-zoom-border py-4 text-center text-sm"><h2 className="font-semibold">Personal Meeting ID</h2><p className="mt-0.5 text-zoom-grey">Not assigned</p></div>
                <h2 className="my-4 text-sm font-semibold">Booking links</h2>
                <div className="grid grid-cols-3 gap-2">
                  {[{ icon: CalendarCheck, label: "View links" }, { icon: CalendarPlus, label: "Create page" }, { icon: CalendarDays, label: "Meeting poll" }].map(({ icon: BookingIcon, label }) => (
                    <Link key={label} href="" className="grid min-h-[60px] justify-items-center gap-1 rounded-xl border border-zoom-border px-1 py-3 text-center text-xs text-zoom-grey hover:bg-blue-50"><BookingIcon size={16} className="text-zoom-blue" aria-hidden />{label}</Link>
                  ))}
                </div>
              </section>
              <section id="upcoming" className="zoom-portal-card scroll-mt-28 p-5 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="text-2xl font-bold">Meetings</h2><Link href="#recent" className="text-sm text-zoom-blue">Visit Meetings</Link></div>
                {!user ? <p className="text-sm text-zoom-grey">Connect to view your meetings.</p> : loadingMeetings ? <p role="status" className="text-sm text-zoom-grey">Loading meetings…</p> : upcoming.length ? <div className="divide-y divide-zoom-border">{upcoming.map(meeting => <MeetingCard key={meeting.id} meeting={meeting} compact showStart />)}</div> : <p className="zoom-portal-soft rounded-lg p-2 font-semibold">No Upcoming Meetings</p>}
                <div className="mt-4 text-center"><Link href="" className="zoom-portal-soft inline-block rounded-xl px-3 py-1.5 text-sm text-zoom-blue">Test Audio and Video</Link></div>
              </section>
            </div>
          </div>
        </main>
      </div>
      <LandingFooter portal />
      {modal === "schedule" && user && <ScheduleMeetingModal onClose={() => setModal(null)} onScheduled={loadMeetings} />}
      {modal === "settings" && <Modal title="Settings" onClose={() => setModal(null)}><p className="text-sm text-slate-600">Microphone and camera controls are available in the meeting room.</p></Modal>}
    </div>
  );
}
