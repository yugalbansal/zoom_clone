"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { inviteLink } from "@/lib/format";
import type { Meeting } from "@/lib/types";

interface MeetingInfoProps {
  meeting: Meeting;
  title: string;
  participantId: string | null;
  isHost: boolean;
}

/** Six digits derived from this session's peer id, like Zoom's Participant ID. */
export function participantNumber(peerId: string | null): string {
  if (!peerId) return "";
  let hash = 0;
  for (const char of peerId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return String(hash % 1_000_000).padStart(6, "0");
}

/**
 * The "i" popover at the top left of the meeting: invite link, meeting ID,
 * host, passcode, numeric passcode and participant ID.
 */
export default function MeetingInfo({ meeting, title, participantId, isHost }: MeetingInfoProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  // Only the host receives the invite token from the server; other
  // participants copy a plain link and the host shares the passcode.
  const link = inviteLink(meeting.meeting_code, isHost ? meeting.invite_pwd : "");

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const rows: [string, React.ReactNode][] = [
    ["Invite Link", (
      <span key="link" className="flex min-w-0 items-center gap-2">
        <a href={link} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate text-[#5ca4ff] hover:underline">{link}</a>
        <button type="button" aria-label="Copy invite link" title={copied ? "Copied" : "Copy invite link"} onClick={() => void navigator.clipboard.writeText(link).then(() => { setCopied(true); setCopyError(""); }).catch(() => setCopyError("Copy blocked by the browser."))} className="grid size-7 shrink-0 place-items-center rounded-md border border-white/25 hover:bg-white/10">
          {copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
        </button>
      </span>
    )],
    ["Meeting ID", meeting.formatted_code],
    ["Host", `${meeting.host_name}${isHost ? " (You)" : ""}`],
  ];
  if (isHost && meeting.passcode) {
    rows.push(["Passcode", meeting.passcode]);
    if (meeting.numeric_passcode) rows.push(["Numeric Password Telephone/Room Systems", meeting.numeric_passcode]);
  } else if (meeting.has_passcode) {
    rows.push(["Passcode", "Only the host can see it"]);
  }
  const pid = participantNumber(participantId);
  if (pid) rows.push(["Participant ID", pid]);

  return (
    <div className="px-4 pb-3 pt-1 text-[13px]">
      <h2 className="mb-4 text-base font-semibold">{title}</h2>
      <dl className="grid grid-cols-[112px_minmax(0,1fr)] gap-x-4 gap-y-2.5">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-white/70">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {copyError && <p role="alert" className="mt-2 text-xs text-amber-200">{copyError}</p>}
    </div>
  );
}
