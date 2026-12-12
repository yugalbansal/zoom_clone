"use client";

import Link from "next/link";
import { Clock, Video } from "lucide-react";
import CopyInviteButton from "./CopyInviteButton";
import { formatDateTime } from "@/lib/format";
import type { Meeting } from "@/lib/types";

interface MeetingCardProps {
  meeting: Meeting;
  showStart: boolean;
}

export default function MeetingCard({ meeting, showStart }: MeetingCardProps) {
  return (
    <article className="flex flex-col gap-3 rounded-xl border border-zoom-border bg-white p-4 sm:flex-row sm:items-center">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-zoom-blue">
        <Video className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="truncate font-semibold">{meeting.title}</h3>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-zoom-grey">
          <span>{formatDateTime(meeting.start_time)}</span>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            {meeting.duration_minutes} min
          </span>
          <span>Meeting ID: {meeting.formatted_code}</span>
          {!meeting.is_host && <span>Host: {meeting.host_name}</span>}
        </p>
        {meeting.description && (
          <p className="mt-1 line-clamp-2 text-sm text-zoom-grey">{meeting.description}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <CopyInviteButton meetingCode={meeting.meeting_code} />
        {showStart && (
          <Link
            href={`/meeting/${meeting.meeting_code}`}
            className="rounded-lg bg-zoom-blue px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            {meeting.is_host ? "Start" : "Join"}
          </Link>
        )}
      </div>
    </article>
  );
}
