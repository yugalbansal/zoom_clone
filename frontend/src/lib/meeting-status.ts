import type { Meeting } from "./types";
import { parseMeetingTime } from "./format";

/**
 * Display lifecycle for a meeting card, mirroring Zoom's Upcoming /
 * Previous split. The server is the source of truth for expiry and
 * deletion; "Not started" is a scheduled meeting whose time passed
 * without the host starting it.
 */
export type MeetingDisplayStatus =
  | "live"
  | "scheduled"
  | "not-started"
  | "ended"
  | "expired"
  | "deleted";

export function meetingDisplayStatus(meeting: Meeting): MeetingDisplayStatus {
  if (meeting.deleted) return "deleted";
  if (meeting.expired) return "expired";
  if (meeting.status === "live") return "live";
  if (meeting.status === "ended") return "ended";
  return parseMeetingTime(meeting.start_time).getTime() > Date.now()
    ? "scheduled"
    : "not-started";
}

export const STATUS_LABELS: Record<MeetingDisplayStatus, string> = {
  live: "Live now",
  scheduled: "Scheduled",
  "not-started": "Not started",
  ended: "Ended",
  expired: "Expired",
  deleted: "Deleted",
};

/** An ended scheduled meeting the host can start again (30-day window). */
export function isRestartable(meeting: Meeting): boolean {
  return (
    meeting.type === "scheduled" &&
    meeting.status === "ended" &&
    !meeting.expired &&
    !meeting.deleted
  );
}

/** The invite link can still get someone into the meeting. */
export function inviteLinkWorks(meeting: Meeting): boolean {
  if (meeting.deleted || meeting.expired) return false;
  if (meeting.status === "live" || meeting.status === "scheduled") return true;
  return isRestartable(meeting);
}

/**
 * Primary Start/Join action for a card, or null when there is none.
 * Expired meetings render a disabled Start so the state is visible.
 */
export function primaryAction(
  meeting: Meeting,
): { label: string; disabled?: boolean } | null {
  const status = meetingDisplayStatus(meeting);
  switch (status) {
    case "live":
      return { label: "Join" };
    case "scheduled":
    case "not-started":
      return { label: meeting.is_host ? "Start" : "Join" };
    case "ended":
      return meeting.is_host && isRestartable(meeting) ? { label: "Start" } : null;
    case "expired":
      return { label: "Start", disabled: true };
    case "deleted":
      return null;
  }
}
