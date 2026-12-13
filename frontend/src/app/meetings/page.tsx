"use client";

import { useEffect, useState } from "react";
import Navbar from "@/components/Navbar";
import Sidebar from "@/components/Sidebar";
import MeetingCard from "@/components/MeetingCard";
import { api, ApiError } from "@/lib/api";
import type { Meeting } from "@/lib/types";

/** All of the signed-in user's meetings: upcoming first, then recent. */
export default function MeetingsPage() {
  const [upcoming, setUpcoming] = useState<Meeting[]>([]);
  const [recent, setRecent] = useState<Meeting[]>([]);
  const [tab, setTab] = useState<"upcoming" | "previous">("upcoming");

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "previous") setTab("previous");
  }, []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.upcomingMeetings(), api.recentMeetings()])
      .then(([upcomingRows, recentRows]) => {
        setUpcoming(upcomingRows);
        setRecent(recentRows);
      })
      .catch(err => setError(err instanceof ApiError ? err.message : "Could not load your meetings."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen bg-white text-zoom-dark">
      <Navbar />
      <div className="lg:grid lg:grid-cols-[clamp(215px,22vw,300px)_minmax(0,1fr)]">
        <Sidebar activeItem="Meetings" />
        <main className="min-w-0 px-5 py-8 sm:px-8">
          <h1 className="text-2xl font-semibold">Meetings</h1>
          {loading && <p role="status" className="mt-6 text-sm text-zoom-grey">Loading meetings…</p>}
          {error && <p role="alert" className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {!loading && !error && (
            <>
              <div role="tablist" aria-label="Meeting lists" className="mt-6 flex gap-6 border-b border-zoom-border">
                {(["upcoming", "previous"] as const).map(value => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={tab === value}
                    onClick={() => setTab(value)}
                    className={`-mb-px border-b-2 pb-2 text-sm font-semibold capitalize ${tab === value ? "border-zoom-blue text-zoom-blue" : "border-transparent text-zoom-grey hover:text-zoom-dark"}`}
                  >
                    {value === "upcoming" ? `Upcoming (${upcoming.length})` : `Previous (${recent.length})`}
                  </button>
                ))}
              </div>
              {tab === "upcoming" ? (
                <section aria-label="Upcoming meetings" className="mt-4">
                  {upcoming.length === 0 ? (
                    <p className="mt-3 text-sm text-zoom-grey">No upcoming meetings. Schedule one from the dashboard.</p>
                  ) : (
                    <div className="mt-2 divide-y divide-zoom-border">
                      {upcoming.map(meeting => (
                        <MeetingCard
                          key={meeting.meeting_code}
                          meeting={meeting}
                          onDeleted={deleted => setUpcoming(rows => rows.filter(row => row.id !== deleted.id))}
                        />
                      ))}
                    </div>
                  )}
                </section>
              ) : (
                <section aria-label="Previous meetings" className="mt-4">
                  {recent.length === 0 ? (
                    <p className="mt-3 text-sm text-zoom-grey">Meetings you host or join will appear here.</p>
                  ) : (
                    <div className="mt-2 divide-y divide-zoom-border">
                      {recent.map(meeting => (
                        <MeetingCard
                          key={meeting.meeting_code}
                          meeting={meeting}
                          onDeleted={deleted => setRecent(rows => rows.filter(row => row.id !== deleted.id))}
                        />
                      ))}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
