"use client";

import { useState } from "react";
import { Captions, ChevronLeft, ChevronRight, Globe, MessageSquare, Mic, MonitorUp, NotebookPen, Sparkles, UserPen, Video, X } from "lucide-react";

const permissions = [
  ["Unmute self", Mic], ["Start video", Video], ["Chat", MessageSquare],
  ["Rename self", UserPen], ["Update meeting language", Globe],
] as const;
const sections = [["Zoom AI", Sparkles], ["Share", MonitorUp], ["My Notes", NotebookPen], ["Captions", Captions]] as const;

export default function HostTools({ open, onClose, onMuteAll, waitingRoom, locked, chatEnabled, onToggleWaitingRoom, onToggleLocked, onToggleChat }: { open: boolean; onClose: () => void; onMuteAll: () => void; waitingRoom: boolean; locked: boolean; chatEnabled: boolean; onToggleWaitingRoom: (enabled: boolean) => void; onToggleLocked: (enabled: boolean) => void; onToggleChat: (enabled: boolean) => void }) {
  const [page, setPage] = useState("Host tools");
  const [values, setValues] = useState<Record<string, boolean>>({});
  const [selections, setSelections] = useState<Record<string, string>>({});
  if (!open) return null;

  function toggle(label: string, initial = true, icon?: React.ReactNode, onChange?: (enabled: boolean) => void) {
    const checked = onChange ? initial : values[label] ?? initial;
    return <button key={label} role="switch" aria-checked={checked} onClick={() => { if (!onChange) setValues(v => ({ ...v, [label]: !checked })); onChange?.(!checked); }} className="flex min-h-[37px] w-full items-center gap-2 py-2 text-left">
      {icon}<span className="flex-1">{label}</span><span className={`flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 ${checked ? "justify-end bg-zoom-room-blue" : "bg-gray-600"}`}><span className="size-4 rounded-full bg-white" /></span>
    </button>;
  }
  function select(label: string, options: string[], group = "") {
    const key = group + label;
    return <label className="my-3 block">{label}<select aria-label={label || group} value={selections[key] ?? options[0]} onChange={e => setSelections(v => ({ ...v, [key]: e.target.value }))} className="mt-2 block h-8 w-full rounded-lg border border-gray-600 bg-zoom-room-panel px-2">{options.map(o => <option key={o}>{o}</option>)}</select></label>;
  }
  function navigation(label: string, icon?: React.ReactNode) {
    return <button key={label} onClick={() => setPage(label)} className="flex min-h-10 w-full items-center gap-2 text-left">{icon}{label}<ChevronRight size={16} className="ml-auto text-zoom-room-copy-muted"/></button>;
  }
  return <aside aria-label={page} className="absolute inset-y-1 right-0 z-30 w-full max-w-[398px] shrink-0 overflow-y-auto rounded-2xl border border-zoom-room-divider bg-zoom-room-panel px-4 text-sm md:static md:my-1 md:w-[398px]">
    <header className="relative flex h-14 items-center justify-center font-semibold">
      {page !== "Host tools" && <button aria-label="Back to Host tools" className="absolute left-1" onClick={() => setPage("Host tools")}><ChevronLeft size={16}/></button>}
      {page}<button aria-label="Close host tools" className="absolute right-0" onClick={() => { setPage("Host tools"); onClose(); }}><X size={18}/></button>
    </header>
    {page === "Host tools" && <>
      <p className="py-2 text-zoom-room-copy-muted">Meeting controls</p>{toggle("Waiting room", waitingRoom, undefined, onToggleWaitingRoom)}{toggle("Lock meeting", locked, undefined, onToggleLocked)}{navigation("Advanced")}
      <div className="flex items-center justify-between border-t border-zoom-room-divider py-2 text-zoom-room-copy-muted">Participant permissions<button className="rounded-md border border-gray-500 px-2 text-xs leading-5 text-white" onClick={() => setValues(v => ({ ...v, ...Object.fromEntries(permissions.map(([label]) => [label, false])) }))}>Turn all off</button></div>
      {permissions.map(([label, Icon]) => label === "Chat" ? toggle(label, chatEnabled, <Icon size={14}/>, onToggleChat) : <button key={label} disabled title="This permission is not available in the browser meeting" className="flex min-h-[37px] w-full cursor-not-allowed items-center gap-2 py-2 text-left opacity-50"><Icon size={14}/><span className="flex-1">{label}</span><span className="h-5 w-9 rounded-full bg-zoom-room-blue"/></button>)}
      {sections.map(([label, Icon]) => navigation(label, <Icon size={14}/>))}
    </>}
    {page === "Share" && <><p className="py-2 text-zoom-room-copy-muted">Screen</p>{toggle("Share screen")}{select("How many participants can share at a time", ["One participant can share at a time", "Multiple participants can share simultaneously"])}{select("Who can override sharing", ["Host Only", "All Participants"], "screen")}<p className="border-t border-zoom-room-divider py-3 text-zoom-room-copy-muted">Whiteboards</p>{toggle("Share whiteboard")}{select("Who can override sharing", ["Host Only", "All Participants"], "whiteboard")}{select("Who can initiate new whiteboard", ["All Participants", "Host Only"])}</>}
    {page === "My Notes" && <><p className="py-2 text-zoom-room-copy-muted">Participant permissions</p>{toggle("Transcribe meetings with My Notes")}{select("", ["All participants", "Only participants in your organization"], "Transcription audience")}{toggle("Allow participants to request transcribing the meeting with My Notes")}</>}
    {page === "Captions" && <><p className="py-2 text-zoom-room-copy-muted">Participant permissions</p>{toggle("Closed captions")}{toggle("Manual captions", false)}</>}
    {page === "Zoom AI" && <>{toggle("Meeting questions")}{toggle("Meeting summary")}</>}
    {page === "Advanced" && <button className="py-3" onClick={onMuteAll}>Mute all participants</button>}
  </aside>;
}
