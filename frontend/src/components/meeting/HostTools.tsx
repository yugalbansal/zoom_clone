"use client";

import { useState } from "react";
import { Captions, ChevronLeft, ChevronRight, Globe, Grid2X2, MessageSquare, Mic, MonitorUp, NotebookPen, Sparkles, UserPen, Video, X } from "lucide-react";
import type { MeetingPermissions } from "@/lib/types";

type PermissionKey = keyof MeetingPermissions;

const participantPermissions: [string, typeof Mic, PermissionKey | "chat"][] = [
  ["Unmute self", Mic, "unmute_self"],
  ["Start video", Video, "start_video"],
  ["Chat", MessageSquare, "chat"],
  ["Rename self", UserPen, "rename_self"],
];
const sections = [["Zoom AI", Sparkles], ["Share", MonitorUp], ["My Notes", NotebookPen], ["Captions", Captions]] as const;

interface HostToolsProps {
  open: boolean;
  onClose: () => void;
  onMuteAll: () => void;
  waitingRoom: boolean;
  locked: boolean;
  chatEnabled: boolean;
  permissions: MeetingPermissions;
  onToggleWaitingRoom: (enabled: boolean) => void;
  onToggleLocked: (enabled: boolean) => void;
  onToggleChat: (enabled: boolean) => void;
  onPermissions: (next: Partial<MeetingPermissions>) => void;
  onBreakoutRooms: () => void;
}

/**
 * Host tools. Every switch here is a real, server-enforced meeting setting
 * broadcast to all participants over the meeting socket.
 */
export default function HostTools({ open, onClose, onMuteAll, waitingRoom, locked, chatEnabled, permissions, onToggleWaitingRoom, onToggleLocked, onToggleChat, onPermissions, onBreakoutRooms }: HostToolsProps) {
  const [page, setPage] = useState("Host tools");
  const [values, setValues] = useState<Record<string, boolean>>({});
  const [selections, setSelections] = useState<Record<string, string>>({});
  if (!open) return null;

  function local(label: string, initial = true) {
    const checked = values[label] ?? initial;
    return toggle(label, checked, enabled => setValues(current => ({ ...current, [label]: enabled })));
  }
  function choose(label: string, options: string[], group = "") {
    const key = group + label;
    return <label className="my-3 block">{label}<select aria-label={label || group} value={selections[key] ?? options[0]} onChange={event => setSelections(current => ({ ...current, [key]: event.target.value }))} className="mt-2 block h-8 w-full rounded-lg border border-gray-600 bg-zoom-room-panel px-2">{options.map(option => <option key={option}>{option}</option>)}</select></label>;
  }

  function toggle(label: string, checked: boolean, onChange: (enabled: boolean) => void, icon?: React.ReactNode, hint?: string) {
    return <button key={label} type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex min-h-[37px] w-full items-center gap-2 py-2 text-left">
      {icon}<span className="flex-1">{label}{hint && <span className="block text-xs text-zoom-room-copy-muted">{hint}</span>}</span><span className={`flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 ${checked ? "justify-end bg-zoom-room-blue" : "bg-gray-600"}`}><span className="size-4 rounded-full bg-white" /></span>
    </button>;
  }
  function permission(label: string, key: PermissionKey, icon?: React.ReactNode, hint?: string) {
    return toggle(label, permissions[key], enabled => onPermissions({ [key]: enabled }), icon, hint);
  }
  function navigation(label: string, icon?: React.ReactNode) {
    return <button key={label} type="button" onClick={() => setPage(label)} className="flex min-h-10 w-full items-center gap-2 text-left">{icon}{label}<ChevronRight size={16} className="ml-auto text-zoom-room-copy-muted"/></button>;
  }
  function turnAllOff() {
    onPermissions({ unmute_self: false, start_video: false, rename_self: false });
    if (chatEnabled) onToggleChat(false);
  }

  return <aside aria-label={page} className="absolute inset-y-1 right-0 z-30 w-full max-w-[398px] shrink-0 overflow-y-auto rounded-2xl border border-zoom-room-divider bg-zoom-room-panel px-4 text-sm md:static md:my-1 md:w-[398px]">
    <header className="relative flex h-14 items-center justify-center font-semibold">
      {page !== "Host tools" && <button type="button" aria-label="Back to Host tools" className="absolute left-1" onClick={() => setPage("Host tools")}><ChevronLeft size={16}/></button>}
      {page}<button type="button" aria-label="Close host tools" className="absolute right-0" onClick={() => { setPage("Host tools"); onClose(); }}><X size={18}/></button>
    </header>
    {page === "Host tools" && <>
      <p className="py-2 text-zoom-room-copy-muted">Meeting controls</p>
      {toggle("Waiting room", waitingRoom, onToggleWaitingRoom)}
      {toggle("Lock meeting", locked, onToggleLocked)}
      {navigation("Advanced")}
      <div className="flex items-center justify-between border-t border-zoom-room-divider py-2 text-zoom-room-copy-muted">Participant permissions<button type="button" className="rounded-md border border-gray-500 px-2 text-xs leading-5 text-white" onClick={turnAllOff}>Turn all off</button></div>
      {participantPermissions.map(([label, Icon, key]) => key === "chat"
        ? toggle(label, chatEnabled, onToggleChat, <Icon size={14}/>)
        : permission(label, key, <Icon size={14}/>))}
      <button type="button" disabled title="This permission is not available in the browser meeting" className="flex min-h-[37px] w-full cursor-not-allowed items-center gap-2 py-2 text-left opacity-50"><Globe size={14}/><span className="flex-1">Update meeting language</span><span className="h-5 w-9 rounded-full bg-zoom-room-blue"/></button>
      {sections.map(([label, Icon]) => navigation(label, <Icon size={14}/>))}
    </>}
    {page === "Share" && <>
      <p className="py-2 text-zoom-room-copy-muted">Screen</p>
      {permission("Share screen", "share_screen")}
      <label className="my-3 block">How many participants can share at a time
        <select aria-label="How many participants can share at a time" value={permissions.share_multiple ? "multiple" : "one"} onChange={event => onPermissions({ share_multiple: event.target.value === "multiple" })} className="mt-2 block h-8 w-full rounded-lg border border-gray-600 bg-zoom-room-panel px-2">
          <option value="one">One participant can share at a time</option>
          <option value="multiple">Multiple participants can share simultaneously</option>
        </select>
      </label>
      {choose("Who can override sharing", ["Host Only", "All Participants"], "screen")}
      <p className="mt-3 border-t border-zoom-room-divider py-3 text-zoom-room-copy-muted">Whiteboards</p>
      {permission("Draw on shared whiteboards", "whiteboard")}
      {choose("Who can override sharing", ["Host Only", "All Participants"], "whiteboard")}
      {choose("Who can initiate new whiteboard", ["All Participants", "Host Only"])}
    </>}
    {page === "My Notes" && <><p className="py-2 text-zoom-room-copy-muted">Participant permissions</p>{permission("Transcribe meetings with My Notes", "notes")}{choose("", ["All participants", "Only participants in your organization"], "Transcription audience")}{local("Allow participants to request transcribing the meeting with My Notes")}</>}
    {page === "Captions" && <><p className="py-2 text-zoom-room-copy-muted">Participant permissions</p>{permission("Closed captions", "captions")}{local("Manual captions", false)}</>}
    {page === "Zoom AI" && <>{permission("Meeting questions", "ai_questions")}{permission("Meeting summary", "ai_summary")}</>}
    {page === "Advanced" && <div className="space-y-1">
      <button type="button" className="block w-full py-3 text-left" onClick={onMuteAll}>Mute all participants</button>
      <button type="button" className="flex w-full items-center gap-2 py-3 text-left" onClick={() => { setPage("Host tools"); onBreakoutRooms(); }}><Grid2X2 size={14}/>Breakout rooms</button>
    </div>}
  </aside>;
}
