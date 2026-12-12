"use client";

import Link from "next/link";
import { Clock, Video } from "lucide-react";
import CopyInviteButton from "./CopyInviteButton";
import { formatDateTime, parseMeetingTime } from "@/lib/format";
import type { Meeting } from "@/lib/types";

interface MeetingCardProps {
  meeting: Meeting;
  showStart: boolean;
  compact?: boolean;
}

export default function MeetingCard({ meeting, showStart, compact = false }: MeetingCardProps) {
  if (compact) {
    const start = parseMeetingTime(meeting.start_time);
    const end = new Date(start.getTime() + meeting.duration_minutes * 60000);
    const time = (date: Date) => date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const today = new Date();
    const day = start.toDateString() === today.toDateString() ? "Today" : start.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
    return <div className="pt-2"><p className="mb-4 rounded-lg bg-zoom-work-bg px-2 py-2 text-lg font-medium">{day}</p><article className="rounded-2xl border border-zoom-border p-4"><Link href={`/meetings/${meeting.meeting_code}`} className="break-words font-semibold text-zoom-blue hover:underline">{meeting.title}</Link><p className="mt-1 font-semibold">{time(start)} - {time(end)}</p><p className="mt-1 text-sm text-zoom-grey">Meeting ID: {meeting.formatted_code}</p><div className="mt-4 flex flex-wrap items-center gap-2"><CopyInviteButton meetingCode={meeting.meeting_code} pwd={meeting.invite_pwd} />{showStart && <Link href={meeting.is_host ? `/meeting/${meeting.meeting_code}` : `/join?code=${meeting.meeting_code}${meeting.invite_pwd ? `&pwd=${encodeURIComponent(meeting.invite_pwd)}` : ""}`} onClick={() => { if (meeting.is_host) sessionStorage.setItem(`meeting-entry:${meeting.meeting_code}`, JSON.stringify({ name: meeting.host_name })); }} className="rounded-full bg-zoom-blue px-5 py-1.5 text-sm font-semibold text-white hover:bg-[#0a4fe0]">{meeting.is_host ? "Start" : "Join"}</Link>}</div></article></div>;
  }
  return (
    <article className={`grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 py-4 transition hover:bg-zoom-light ${compact ? "px-0" : "px-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center"}`}>
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-blue-50 text-zoom-blue">
        <Video className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="break-words font-semibold">{meeting.title}</h3>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-zoom-grey">
          <span>{formatDateTime(meeting.start_time)}</span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            {meeting.duration_minutes} min
          </span>
          <span className="whitespace-nowrap">Meeting ID: {meeting.formatted_code}</span>
          {!meeting.is_host && <span>Host: {meeting.host_name}</span>}
        </p>
        {meeting.description && (
          <p className="mt-1 line-clamp-2 text-sm text-zoom-grey">{meeting.description}</p>
        )}
      </div>
      <div className={`flex flex-wrap items-center gap-2 ${compact ? "col-start-2" : "col-start-2 sm:col-start-3"}`}>
        <CopyInviteButton meetingCode={meeting.meeting_code} pwd={meeting.invite_pwd} />
        {showStart && (
          <Link
            href={meeting.is_host ? `/meeting/${meeting.meeting_code}` : `/join?code=${meeting.meeting_code}${meeting.invite_pwd ? `&pwd=${encodeURIComponent(meeting.invite_pwd)}` : ""}`}
            onClick={() => {
              if (meeting.is_host) {
                sessionStorage.setItem(`meeting-entry:${meeting.meeting_code}`, JSON.stringify({ name: meeting.host_name }));
              }
            }}
            className="rounded-full bg-zoom-blue px-5 py-1.5 text-sm font-semibold text-white hover:bg-[#0a4fe0]"
          >
            {meeting.is_host ? "Start" : "Join"}
          </Link>
        )}
      </div>
    </article>
  );
}
