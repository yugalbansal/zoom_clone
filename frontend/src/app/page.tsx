"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, MonitorUp, Plus, Video } from "lucide-react";
import Navbar from "@/components/Navbar";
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

  return (
    <div className="min-h-screen bg-zoom-light">
      <Navbar />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {loading ? (
          <p className="py-16 text-center text-zoom-grey">Loading…</p>
        ) : !user ? (
          <p className="py-16 text-center text-zoom-grey">
            Could not connect to the server. Check that the backend is running, then refresh.
          </p>
        ) : (
          <>
            <section className="rounded-2xl bg-white px-6 py-8 shadow-sm">
              <p className="text-sm text-zoom-grey">
                {new Date().toLocaleDateString(undefined, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })}
              </p>
              <h1 className="mt-1 text-2xl font-semibold">Hello, {user.name}</h1>
              <div className="mt-8 grid grid-cols-2 gap-6 sm:grid-cols-4">
                {actions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={action.onClick}
                    className="group flex flex-col items-center gap-2.5"
                  >
                    <span
                      className={`flex h-16 w-16 items-center justify-center rounded-2xl text-white transition group-hover:opacity-90 ${action.colour}`}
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

            <section className="mt-8">
              <h2 className="mb-3 text-lg font-semibold">Upcoming meetings</h2>
              {upcoming.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zoom-border bg-white px-6 py-10 text-center text-sm text-zoom-grey">
                  No upcoming meetings. Schedule one to see it here.
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {upcoming.map((meeting) => (
                    <MeetingCard key={meeting.id} meeting={meeting} showStart />
                  ))}
                </div>
              )}
            </section>

            <section className="mt-8 pb-8">
              <h2 className="mb-3 text-lg font-semibold">Recent meetings</h2>
              {recent.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zoom-border bg-white px-6 py-10 text-center text-sm text-zoom-grey">
                  Meetings you host or join will appear here.
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {recent.map((meeting) => (
                    <MeetingCard key={meeting.id} meeting={meeting} showStart={false} />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {modal === "join" && <JoinMeetingModal onClose={() => setModal(null)} />}
      {modal === "schedule" && (
        <ScheduleMeetingModal onClose={() => setModal(null)} onScheduled={loadMeetings} />
      )}
    </div>
  );
}
