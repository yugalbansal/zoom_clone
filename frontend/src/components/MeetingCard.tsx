"use client";

import { useState } from "react";
import Link from "next/link";
import { Clock, Video } from "lucide-react";
import CopyInviteButton from "./CopyInviteButton";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, parseMeetingTime } from "@/lib/format";
import {
  inviteLinkWorks,
  meetingDisplayStatus,
  primaryAction,
  STATUS_LABELS,
  type MeetingDisplayStatus,
} from "@/lib/meeting-status";
import type { Meeting } from "@/lib/types";

interface MeetingCardProps {
  meeting: Meeting;
  /** Kept for call-site compatibility; actions derive from status. */
  showStart?: boolean;
  compact?: boolean;
  /** Called after the host deletes this meeting so lists refresh. */
  onDeleted?: (meeting: Meeting) => void;
}

const CHIP_STYLES: Record<MeetingDisplayStatus, string> = {
  live: "bg-green-100 text-green-800",
  scheduled: "bg-blue-50 text-zoom-blue",
  "not-started": "bg-amber-100 text-amber-800",
  ended: "bg-zoom-work-bg text-zoom-grey",
  expired: "bg-red-50 text-red-700",
  deleted: "bg-red-50 text-red-700",
};

function StatusChips({ meeting }: { meeting: Meeting }) {
  const status = meetingDisplayStatus(meeting);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${CHIP_STYLES[status]}`}>
        {STATUS_LABELS[status]}
      </span>
      <span className="rounded-full border border-zoom-border px-2 py-0.5 text-xs text-zoom-grey">
        {meeting.type === "scheduled" ? "Scheduled" : "Instant"}
      </span>
    </span>
  );
}

export default function MeetingCard({ meeting, compact = false, onDeleted }: MeetingCardProps) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const status = meetingDisplayStatus(meeting);
  const action = primaryAction(meeting);
  const canEdit = meeting.is_host && meeting.status === "scheduled" && !meeting.expired && !meeting.deleted;
  const canDelete = meeting.is_host && !meeting.deleted && meeting.status !== "live";

  const enterMeeting = () => {
    if (meeting.is_host) {
      sessionStorage.setItem(`meeting-entry:${meeting.meeting_code}`, JSON.stringify({ name: meeting.host_name }));
    }
  };
  const enterHref = meeting.is_host
    ? `/meeting/${meeting.meeting_code}`
    : `/join?code=${meeting.meeting_code}${meeting.invite_pwd ? `&pwd=${encodeURIComponent(meeting.invite_pwd)}` : ""}`;

  const deleteMeeting = async () => {
    if (!window.confirm(`Delete "${meeting.title}"? Its invite link will stop working.`)) return;
    setDeleting(true);
    setError("");
    try {
      await api.deleteMeeting(meeting.meeting_code);
      onDeleted?.(meeting);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the meeting.");
      setDeleting(false);
    }
  };

  const actions = (
    <>
      {inviteLinkWorks(meeting) && (
        <CopyInviteButton meetingCode={meeting.meeting_code} pwd={meeting.invite_pwd} />
      )}
      {action &&
        (action.disabled ? (
          <button
            type="button"
            disabled
            title="This meeting has expired"
            className="cursor-not-allowed rounded-full bg-zoom-work-bg px-5 py-1.5 text-sm font-semibold text-zoom-grey"
          >
            {action.label}
          </button>
        ) : (
          <Link
            href={enterHref}
            onClick={enterMeeting}
            className="rounded-full bg-zoom-blue px-5 py-1.5 text-sm font-semibold text-white hover:bg-[#0a4fe0]"
          >
            {action.label}
          </Link>
        ))}
      {canEdit && (
        <Link
          href={`/meeting/schedule?edit=${meeting.meeting_code}`}
          className="rounded-full border border-zoom-border px-4 py-1.5 text-sm font-medium hover:bg-zoom-light"
        >
          Edit
        </Link>
      )}
      {canDelete && (
        <button
          type="button"
          onClick={() => void deleteMeeting()}
          disabled={deleting}
          className="rounded-full border border-red-200 px-4 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
        >
          {deleting ? "Deleting…" : "Delete"}
        </button>
      )}
    </>
  );

  if (compact) {
    const start = parseMeetingTime(meeting.start_time);
    const end = new Date(start.getTime() + meeting.duration_minutes * 60000);
    const time = (date: Date) => date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const today = new Date();
    const day = start.toDateString() === today.toDateString() ? "Today" : start.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
    return (
      <div className="pt-2">
        <p className="mb-4 rounded-lg bg-zoom-work-bg px-2 py-2 text-lg font-medium">{day}</p>
        <article className="rounded-2xl border border-zoom-border p-4">
          <Link href={`/meetings/${meeting.meeting_code}`} className="break-words font-semibold text-zoom-blue hover:underline">{meeting.title}</Link>
          <p className="mt-1 font-semibold">{time(start)} - {time(end)}</p>
          <p className="mt-1 text-sm text-zoom-grey">Meeting ID: {meeting.formatted_code}</p>
          <p className="mt-2"><StatusChips meeting={meeting} /></p>
          {status === "not-started" && <p className="mt-1 text-sm text-zoom-grey">The scheduled time passed. Start it whenever you are ready.</p>}
          <div className="mt-4 flex flex-wrap items-center gap-2">{actions}</div>
          {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
        </article>
      </div>
    );
  }
  return (
    <article className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-4 py-4 transition hover:bg-zoom-light sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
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
        <p className="mt-1.5"><StatusChips meeting={meeting} /></p>
        {status === "not-started" && <p className="mt-1 text-sm text-zoom-grey">The scheduled time passed. Start it whenever you are ready.</p>}
        {status === "expired" && <p className="mt-1 text-sm text-zoom-grey">This meeting ID expired 30 days after its scheduled time or last start.</p>}
        {status === "deleted" && <p className="mt-1 text-sm text-zoom-grey">The host deleted this meeting.</p>}
        {meeting.description && (
          <p className="mt-1 line-clamp-2 text-sm text-zoom-grey">{meeting.description}</p>
        )}
      </div>
      <div className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-3">
        {actions}
        {error && <p role="alert" className="w-full text-sm text-red-700">{error}</p>}
      </div>
    </article>
  );
}
