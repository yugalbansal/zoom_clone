/**
 * "Add to calendar" without any OAuth: a Google Calendar template URL and
 * a standard .ics file that Outlook, Apple Calendar and others import.
 */
import type { Meeting } from "./types";

function utcDate(value: string): Date {
  return new Date(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);
}

function icsStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function escapeIcs(text: string): string {
  // CR and other control characters must never reach the file: a raw
  // CR would start a forged calendar property (header injection).
  const clean = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ");
  return clean
    .replace(/\\/g, "\\\\")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n/g, "\\n")
    .replace(/([,;])/g, "\\$1");
}

/** Fold long content lines to 75 octets per RFC 5545. */
function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (currentBytes + size > limit && current) {
      parts.push(current);
      current = char;
      currentBytes = size;
    } else {
      current += char;
      currentBytes += size;
    }
  }
  if (current) parts.push(current);
  return parts.join("\r\n ");
}

export function inviteUrl(code: string, pwd = ""): string {
  return `${window.location.origin}/j/${code}${pwd ? `?pwd=${encodeURIComponent(pwd)}` : ""}`;
}

export function meetingWindow(meeting: Meeting): { start: Date; end: Date } {
  const start = utcDate(meeting.start_time);
  return { start, end: new Date(start.getTime() + meeting.duration_minutes * 60_000) };
}

export function googleCalendarUrl(meeting: Meeting): string {
  const { start, end } = meetingWindow(meeting);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: meeting.title,
    dates: `${icsStamp(start)}/${icsStamp(end)}`,
    details: `${meeting.description ? `${meeting.description}\n\n` : ""}Join meeting: ${inviteUrl(meeting.meeting_code, meeting.invite_pwd)}\nMeeting ID: ${meeting.formatted_code}${meeting.passcode ? `\nPasscode: ${meeting.passcode}` : ""}`,
    location: inviteUrl(meeting.meeting_code, meeting.invite_pwd),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function downloadIcs(meeting: Meeting): void {
  const { start, end } = meetingWindow(meeting);
  const link = inviteUrl(meeting.meeting_code, meeting.invite_pwd);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Zoom Clone//Meetings//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${meeting.meeting_code}@zoom-clone`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${escapeIcs(meeting.title)}`,
    `DESCRIPTION:${escapeIcs(`${meeting.description ? `${meeting.description}\n\n` : ""}Join meeting: ${link}\nMeeting ID: ${meeting.formatted_code}${meeting.passcode ? `\nPasscode: ${meeting.passcode}` : ""}`)}`,
    `LOCATION:${escapeIcs(link)}`,
    `URL:${link}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const blob = new Blob([lines.map(foldIcsLine).join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${meeting.title.replace(/[^\w\- ]+/g, "").trim() || "meeting"}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
