"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { invitationText, inviteLink } from "@/lib/format";
import type { Meeting } from "@/lib/types";

interface InviteDialogProps {
  meeting: Meeting;
  title: string;
  onClose: () => void;
  onCopied: (message: string) => void;
}

/** Zoom's in-meeting "Invite" dialog: copy the link or the full invitation. */
export default function InviteDialog({ meeting, title, onClose, onCopied }: InviteDialogProps) {
  const [error, setError] = useState("");
  const link = inviteLink(meeting.meeting_code, meeting.is_host ? meeting.invite_pwd : "");

  async function copy(text: string, message: string) {
    try {
      await navigator.clipboard.writeText(text);
      onCopied(message);
      onClose();
    } catch {
      setError("Your browser blocked the clipboard. Select the link below and copy it.");
    }
  }

  return (
    <div className="absolute inset-0 z-40 grid place-items-center bg-black/50 p-4" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-labelledby="invite-heading" onClick={event => event.stopPropagation()} className="w-full max-w-[520px] rounded-xl bg-zoom-room-panel p-5 text-white shadow-2xl">
        <header className="mb-4 flex items-start justify-between gap-4">
          <h2 id="invite-heading" className="text-base font-semibold">Invite people to join meeting {title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 text-white/70 hover:bg-white/10"><X size={18} /></button>
        </header>
        <dl className="mb-5 grid grid-cols-[110px_minmax(0,1fr)] gap-y-2 text-sm">
          <dt className="text-white/65">Meeting ID</dt><dd>{meeting.formatted_code}</dd>
          {meeting.is_host && meeting.passcode && <><dt className="text-white/65">Passcode</dt><dd>{meeting.passcode}</dd></>}
          {!meeting.is_host && meeting.has_passcode && <><dt className="text-white/65">Passcode</dt><dd>Ask the host for the passcode</dd></>}
          <dt className="text-white/65">Invite Link</dt>
          <dd><input readOnly value={link} onFocus={event => event.target.select()} aria-label="Invite link" className="w-full truncate rounded-md border border-white/20 bg-transparent px-2 py-1 text-[#5ca4ff]" /></dd>
        </dl>
        {error && <p role="alert" className="mb-3 text-sm text-amber-200">{error}</p>}
        <footer className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => void copy(link, "Invite link copied to clipboard.")} className="rounded-lg border border-white/25 px-4 py-2 text-sm hover:bg-white/10">Copy Invite Link</button>
          <button type="button" onClick={() => void copy(invitationText({ ...meeting, title }), "Invitation copied to clipboard.")} className="rounded-lg bg-zoom-room-blue px-4 py-2 text-sm font-medium hover:bg-blue-600">Copy Invitation</button>
        </footer>
      </section>
    </div>
  );
}
