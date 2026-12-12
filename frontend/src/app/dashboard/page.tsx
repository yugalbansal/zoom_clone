"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, MonitorUp, Plus, Video } from "lucide-react";
import Navbar from "@/components/Navbar";
import Sidebar from "@/components/Sidebar";
import MeetingCard from "@/components/MeetingCard";
import JoinMeetingModal from "@/components/JoinMeetingModal";
import ScheduleMeetingModal from "@/components/ScheduleMeetingModal";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { Meeting } from "@/lib/types";

type ModalKind = "join" | "schedule" | null;

export default function DashboardPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [upcoming, setUpcoming] = useState<Meeting[]>([]);
  const [recent, setRecent] = useState<Meeting[]>([]);
  const [modal, setModal] = useState<ModalKind>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);

  const loadMeetings = useCallback(async () => {
    try {
      const [upcomingData, recentData] = await Promise.all([
        api.upcomingMeetings(),
        api.recentMeetings(),
      ]);
      setUpcoming(upcomingData);
      setRecent(recentData);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load meetings.");
    }
  }, []);

  useEffect(() => {
    if (!loading && user) loadMeetings();
  }, [loading, user, loadMeetings]);

  async function startInstantMeeting() {
    setError("");
    setStarting(true);
    try {
      const meeting = await api.createInstantMeeting();
      if (user) sessionStorage.setItem("displayName", user.name);
      router.push(`/meeting/${meeting.meeting_code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the meeting.");
      setStarting(false);
    }
  }

  const actions = [
    {
      label: starting ? "Starting…" : "New Meeting",
      icon: Video,
      colour: "bg-[#F26D21]",
      onClick: startInstantMeeting,
    },
    { label: "Join", icon: Plus, colour: "bg-zoom-blue", onClick: () => setModal("join") },
    {
      label: "Schedule",
      icon: CalendarPlus,
      colour: "bg-zoom-blue",
      onClick: () => setModal("schedule"),
    },
    {
      label: "Share Screen",
      icon: MonitorUp,
      colour: "bg-zoom-blue",
      onClick: () => setError("Share Screen is available inside a meeting."),
    },
  ];

  function placeholder(label: string) {
    setError(`${label} is a placeholder in this clone — meetings are fully working.`);
  }

  return (
    <div className="min-h-screen bg-[#f7f7fa]">
      <Navbar
        onSchedule={() => setModal("schedule")}
        onJoin={() => setModal("join")}
        onHost={startInstantMeeting}
      />
      <div className="flex items-start">
        <Sidebar
          onPlaceholder={placeholder}
          onMeetings={() =>
            document.getElementById("upcoming")?.scrollIntoView({ behavior: "smooth" })
          }
        />
        <main className="mx-auto w-full max-w-5xl px-4 py-7 sm:px-8">
        {loading ? (
          <p className="py-16 text-center text-zoom-grey">Loading…</p>
        ) : !user ? (
          <p className="py-16 text-center text-zoom-grey">
            Could not connect to the server. Check that the backend is running, then refresh.
          </p>
        ) : (
          <>
            <section className="rounded-[20px] bg-white px-6 py-8 shadow-sm ring-1 ring-[#e6e6eb] sm:px-10">
              <p className="text-sm text-zoom-grey">
                {new Date().toLocaleDateString(undefined, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })}
              </p>
              <h1 className="mt-1 text-[28px] font-semibold tracking-tight">Hello, {user.name}</h1>
              <div className="mx-auto mt-9 grid max-w-2xl grid-cols-2 gap-6 sm:grid-cols-4">
                {actions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={action.onClick}
                    className="group flex flex-col items-center gap-2.5"
                  >
                    <span
                      className={`flex h-[72px] w-[72px] items-center justify-center rounded-[18px] text-white shadow-sm transition group-hover:opacity-90 ${action.colour}`}
                    >
                      <action.icon className="h-8 w-8" />
                    </span>
                    <span className="text-sm font-medium">{action.label}</span>
                  </button>
                ))}
              </div>
              {error && (
                <p className="mt-6 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
              )}
            </section>

            <section id="upcoming" className="mt-8">
              <h2 className="mb-3 text-lg font-semibold">Upcoming</h2>
              {upcoming.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zoom-border bg-white px-6 py-10 text-center text-sm text-zoom-grey">
                  No upcoming meetings. Schedule one to see it here.
                </div>
              ) : (
                <div className="divide-y divide-[#e6e6eb] overflow-hidden rounded-[16px] bg-white shadow-sm ring-1 ring-[#e6e6eb]">
                  {upcoming.map((meeting) => (
                    <MeetingCard key={meeting.id} meeting={meeting} showStart />
                  ))}
                </div>
              )}
            </section>

            <section className="mt-8 pb-8">
              <h2 className="mb-3 text-lg font-semibold">Recent</h2>
              {recent.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zoom-border bg-white px-6 py-10 text-center text-sm text-zoom-grey">
                  Meetings you host or join will appear here.
                </div>
              ) : (
                <div className="divide-y divide-[#e6e6eb] overflow-hidden rounded-[16px] bg-white shadow-sm ring-1 ring-[#e6e6eb]">
                  {recent.map((meeting) => (
                    <MeetingCard key={meeting.id} meeting={meeting} showStart={false} />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
        </main>
      </div>

      {modal === "join" && <JoinMeetingModal onClose={() => setModal(null)} />}
      {modal === "schedule" && (
        <ScheduleMeetingModal onClose={() => setModal(null)} onScheduled={loadMeetings} />
      )}
    </div>
  );
}
