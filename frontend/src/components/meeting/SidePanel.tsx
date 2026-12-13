"use client";

import { useEffect, useRef, useState } from "react";
import { MessagesSquare, Smile, Ellipsis, MicOff, Send, Hand, UserX, VideoOff, X, Check, Coffee, Rabbit, Turtle } from "lucide-react";

const FEEDBACK_ICONS: Record<string, { label: string; Icon: typeof Check }> = {
  yes: { label: "Yes", Icon: Check },
  no: { label: "No", Icon: X },
  slow: { label: "Slow down", Icon: Turtle },
  speed: { label: "Speed up", Icon: Rabbit },
  away: { label: "I'm away", Icon: Coffee },
};
import type { ChatMessage, RoomParticipant } from "@/lib/types";

interface SidePanelProps {
  kind: "participants" | "chat";
  participants: RoomParticipant[];
  waitingParticipants: RoomParticipant[];
  messages: ChatMessage[];
  onSendMessage: (text: string) => boolean;
  isHost: boolean;
  chatEnabled: boolean;
  /** Settings: Enter sends (true) or Ctrl+Enter sends (false). */
  enterToSend?: boolean;
  /** Host policy: participant chat goes to the host only. */
  chatWithHostOnly?: boolean;
  onMuteAll: () => void;
  onRemoveParticipant: (peerId: string) => void;
  onAdmitParticipant: (peerId: string) => void;
  onClose: () => void;
  onInvite: () => void;
  onMore: () => void;
  meetingTitle: string;
  onMuteParticipant: (peerId: string) => void;
  /** Current emoji reaction per peer, for the panel display and counts. */
  reactions: Record<string, string>;
  onLowerHand: (peerId: string) => void;
  onAskUnmute: (peerId: string) => void;
  onClearFeedback: () => void;
  onToggleSelfHand: () => void;
  onAskStartVideo: (peerId: string) => void;
  onMakeHost: (peerId: string) => void;
  onRevokeHost: (peerId: string) => void;
  /** The meeting's own host; only they manage co-hosts. */
  isOwner: boolean;
  /** Rename yourself (no peerId) or, as host, someone else. */
  onRename: (name: string, peerId?: string) => void;
  canRenameSelf: boolean;
  breakoutRooms: string[];
}

const EMOJIS = ["😀", "😂", "👍", "👏", "🎉", "❤️", "🙏", "🔥", "😮", "😢", "✅", "👋"];

export default function SidePanel({ kind, participants, waitingParticipants, messages, onSendMessage, isHost, chatEnabled, enterToSend = true, chatWithHostOnly = false, onMuteAll, onRemoveParticipant, onAdmitParticipant, onClose, onInvite, onMore, meetingTitle, onMuteParticipant, reactions, onLowerHand, onAskUnmute, onClearFeedback, onToggleSelfHand, onAskStartVideo, onMakeHost, onRevokeHost, isOwner, onRename, canRenameSelf, breakoutRooms }: SidePanelProps) {
  // Raised hands form a speaking queue: they sort to the top in the
  // order they were raised, ahead of everyone else.
  const sortedParticipants = participants
    .map((participant, index) => ({ participant, index }))
    .sort((a, b) => {
      const aHand = a.participant.handRaised ? a.participant.handOrder ?? Number.MAX_SAFE_INTEGER : null;
      const bHand = b.participant.handRaised ? b.participant.handOrder ?? Number.MAX_SAFE_INTEGER : null;
      if (aHand !== null && bHand !== null) return aHand - bHand;
      if (aHand !== null) return -1;
      if (bHand !== null) return 1;
      return a.index - b.index;
    })
    .map(entry => entry.participant);
  const handCount = participants.filter(participant => participant.handRaised).length;
  const feedbackCounts = new Map<string, number>();
  const reactionCounts = new Map<string, number>();
  for (const participant of participants) {
    if (participant.feedback) feedbackCounts.set(participant.feedback, (feedbackCounts.get(participant.feedback) ?? 0) + 1);
    const reaction = reactions[participant.peerId];
    if (reaction) reactionCounts.set(reaction, (reactionCounts.get(reaction) ?? 0) + 1);
  }
  const hasFeedback = handCount > 0 || feedbackCounts.size > 0 || reactionCounts.size > 0;
  const [draft, setDraft] = useState(() => {
    try { return sessionStorage.getItem("meeting-chat-draft") ?? ""; } catch { return ""; }
  });
  const [sendError, setSendError] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const messagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try { sessionStorage.setItem("meeting-chat-draft", draft); } catch { /* storage unavailable */ }
  }, [draft]);

  // Keep the newest message in view when the reader is already near
  // the bottom (or just sent one); never yank them from history.
  useEffect(() => {
    const el = messagesRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function rename(participant: RoomParticipant) {
    setMenuFor(null);
    const next = window.prompt("Enter a new name", participant.displayName)?.trim();
    if (next && next !== participant.displayName) onRename(next.slice(0, 120), participant.isSelf ? undefined : participant.peerId);
  }

  function roleLabel(participant: RoomParticipant) {
    const role = participant.role === "host" ? (participant.owner ? "Host" : "Co-host") : "";
    if (participant.isSelf) return role ? ` (${role}, me)` : " (me)";
    return role ? ` (${role})` : "";
  }

  const [tip, setTip] = useState(false);
  useEffect(() => {
    if (kind === "chat") setTip(!sessionStorage.getItem("meeting-chat-intro-seen"));
  }, [kind]);

  function trySend() {
    if (!draft.trim()) return;
    if (onSendMessage(draft.trim())) {
      setDraft("");
      setSendError("");
    } else {
      setSendError("Not connected. Your message was not sent.");
    }
  }

  function send(event: React.FormEvent) {
    event.preventDefault();
    trySend();
  }

  return (
    <aside className="absolute inset-y-1 right-0 z-30 flex min-h-0 w-full shrink-0 flex-col overflow-hidden rounded-2xl border md:static md:my-1 border-zoom-room-divider bg-zoom-room-panel text-white max-w-[398px] md:w-[398px]">
      <header className="flex h-[48px] shrink-0 items-center justify-center border-b border-zoom-room-divider px-3">
        {kind === "chat" && <button aria-label="About meeting group chat" onClick={() => setTip(value => !value)}><MessagesSquare size={15}/></button>}
        <h2 className="min-w-0 flex-1 truncate text-center text-sm font-semibold">{kind === "participants" ? `Participants (${participants.length})` : meetingTitle}</h2>
        <button type="button" onClick={onClose} aria-label="Close panel" className="ml-2 rounded p-1 text-white/75 hover:bg-white/10"><X size={18} aria-hidden /></button>
      </header>

      {kind === "participants" ? <>
        {hasFeedback && <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-5 py-2 text-xs text-white/75" aria-label="Feedback summary">
          {handCount > 0 && <span className="flex items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 text-amber-200"><Hand size={12} aria-hidden />{handCount}</span>}
          {Array.from(feedbackCounts.entries()).map(([kindKey, count]) => { const info = FEEDBACK_ICONS[kindKey]; return info ? <span key={kindKey} className="flex items-center gap-1 rounded-full bg-white/[0.07] px-2 py-0.5"><info.Icon size={12} aria-hidden />{info.label} ×{count}</span> : null; })}
          {Array.from(reactionCounts.entries()).map(([emoji, count]) => <span key={emoji} className="flex items-center gap-1 rounded-full bg-white/[0.07] px-2 py-0.5">{emoji} ×{count}</span>)}
        </div>}
        <ul className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {isHost && waitingParticipants.length > 0 && <li className="flex items-center justify-between pb-1 pt-1 text-xs font-semibold uppercase tracking-wide text-white/60"><span>Waiting Room ({waitingParticipants.length})</span>{waitingParticipants.length > 1 && <button type="button" onClick={() => waitingParticipants.forEach(participant => onAdmitParticipant(participant.peerId))} className="rounded-full bg-zoom-room-blue px-3 py-1 text-xs normal-case tracking-normal text-white">Admit all</button>}</li>}
          {isHost && waitingParticipants.map(participant => <li key={participant.peerId} className="flex min-h-10 items-center gap-3 border-b border-white/[0.04] py-2"><span className="min-w-0 flex-1 truncate text-sm">{participant.displayName} <span className="text-xs text-white/50">(Waiting)</span></span><button type="button" onClick={() => onAdmitParticipant(participant.peerId)} className="rounded-full bg-zoom-room-blue px-3 py-1 text-xs">Admit</button><button type="button" onClick={() => onRemoveParticipant(participant.peerId)} className="rounded px-2 py-1 text-xs text-white/70">Remove</button></li>)}
          {sortedParticipants.map(participant => <li key={participant.peerId} className="group flex min-h-10 items-center gap-3 border-b border-white/[0.04] py-2">
            <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-zoom-room-avatar-muted text-sm font-semibold text-white">{participant.displayName.slice(0, 1).toUpperCase()}</span>
            <span className="min-w-0 flex-1 truncate text-sm">{participant.displayName}{roleLabel(participant)}{breakoutRooms.length > 0 && participant.group > 0 && <span className="block text-xs text-white/50">{breakoutRooms[participant.group - 1] ?? `Room ${participant.group}`}</span>}</span>
            {reactions[participant.peerId] && <span aria-label={`Reacted ${reactions[participant.peerId]}`}>{reactions[participant.peerId]}</span>}
            {participant.feedback && FEEDBACK_ICONS[participant.feedback] && <span className="flex items-center gap-1 text-xs text-white/70"><span aria-hidden>{(() => { const Icon = FEEDBACK_ICONS[participant.feedback].Icon; return <Icon size={14} />; })()}</span>{FEEDBACK_ICONS[participant.feedback].label}</span>}
            {participant.handRaised && <Hand size={15} className="text-amber-300" aria-label="Hand raised" />}
            {participant.muted && <MicOff size={16} className="text-zoom-room-red" aria-label="Muted" />}
            {participant.videoOff && <VideoOff size={16} className="text-zoom-room-red" aria-label="Video off" />}
            {isHost && !participant.isSelf && (isOwner || !participant.owner) && <button type="button" onClick={() => onRemoveParticipant(participant.peerId)} aria-label={`Remove ${participant.displayName}`} title="Remove" className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"><UserX size={17} aria-hidden /></button>}
            {<span className="relative">
              <button type="button" onClick={() => setMenuFor(current => current === participant.peerId ? null : participant.peerId)} aria-label={`More options for ${participant.displayName}`} aria-expanded={menuFor === participant.peerId} className="rounded p-1 text-white/70 hover:bg-white/10"><Ellipsis size={18} aria-hidden /></button>
              {menuFor === participant.peerId && <span role="menu" className="absolute right-0 top-8 z-20 flex w-48 flex-col rounded-lg border border-white/10 bg-zoom-room-avatar py-1 text-sm shadow-xl [&>button]:px-3 [&>button]:py-2 [&>button]:text-left [&>button:hover]:bg-white/10">
                {isHost && !participant.isSelf && !participant.muted && (isOwner || !participant.owner) && <button type="button" role="menuitem" onClick={() => { setMenuFor(null); onMuteParticipant(participant.peerId); }}>Mute</button>}
                {isHost && !participant.isSelf && participant.muted && (isOwner || !participant.owner) && <button type="button" role="menuitem" onClick={() => { setMenuFor(null); onAskUnmute(participant.peerId); }}>Ask to Unmute</button>}
                {participant.handRaised && (participant.isSelf
                  ? <button type="button" role="menuitem" onClick={() => { setMenuFor(null); onToggleSelfHand(); }}>Lower Hand</button>
                  : isHost && (isOwner || !participant.owner) && <button type="button" role="menuitem" onClick={() => { setMenuFor(null); onLowerHand(participant.peerId); }}>Lower Hand</button>)}
                {isHost && !participant.isSelf && participant.videoOff && <button type="button" role="menuitem" onClick={() => { setMenuFor(null); onAskStartVideo(participant.peerId); }}>Ask to Start Video</button>}
                {(participant.isSelf ? canRenameSelf || isHost : isHost) && <button type="button" role="menuitem" onClick={() => rename(participant)}>Rename</button>}
                {isOwner && !participant.isSelf && participant.role !== "host" && <button type="button" role="menuitem" onClick={() => { setMenuFor(null); onMakeHost(participant.peerId); }}>Make Co-Host</button>}
                {isOwner && !participant.isSelf && participant.role === "host" && !participant.owner && <button type="button" role="menuitem" onClick={() => { setMenuFor(null); onRevokeHost(participant.peerId); }}>Withdraw Co-Host Permission</button>}
                {isHost && !participant.isSelf && (isOwner || !participant.owner) && <button type="button" role="menuitem" onClick={() => { setMenuFor(null); onRemoveParticipant(participant.peerId); }} className="text-red-300">Remove</button>}
                <button type="button" role="menuitem" onClick={() => { setMenuFor(null); void navigator.clipboard?.writeText(participant.displayName).catch(() => undefined); }}>Copy name</button>
              </span>}
            </span>}
          </li>)}
          {participants.length === 0 && <li className="py-8 text-center text-sm text-white/55">No one has joined yet.</li>}
        </ul>
        <footer className={`flex shrink-0 px-6 pb-4 ${isHost ? "justify-between" : "justify-center"}`}>
          <button type="button" onClick={onInvite} className="flex h-[30px] px-6 items-center justify-center gap-1.5 rounded-full bg-zoom-room-panel-button text-sm hover:bg-zoom-room-panel-hover">Invite</button>
          {isHost && <button type="button" onClick={onMuteAll} className="h-[30px] rounded-full px-6 bg-zoom-room-panel-button text-sm hover:bg-zoom-room-panel-hover">Mute All</button>}
          {isHost && <button type="button" onClick={onMore} className="h-[30px] rounded-full px-6 bg-zoom-room-panel-button text-sm hover:bg-zoom-room-panel-hover">More</button>}
        </footer>
        {isHost && hasFeedback && <div className="shrink-0 px-6 pb-4"><button type="button" onClick={onClearFeedback} className="h-[30px] w-full rounded-full bg-zoom-room-panel-button text-sm hover:bg-zoom-room-panel-hover">Clear all feedback</button></div>}
      </> : <>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {tip && <aside className="absolute -top-3 left-0 z-10 w-[min(324px,100%)] rounded-lg border border-white/15 bg-zoom-room-avatar p-3 text-[13px] leading-5 shadow-xl"><strong>Continue the Conversation</strong><p className="my-2">Use this meeting group chat to share a message with everyone in the meeting.</p><button className="ml-auto block rounded-md bg-zoom-room-blue px-2" onClick={() => { sessionStorage.setItem("meeting-chat-intro-seen", "1"); setTip(false); }}>Got it</button></aside>}
          <p className="shrink-0 px-5 py-4 text-center text-xs leading-4 text-zoom-room-copy-muted">Messages addressed to “Meeting Group Chat” will also appear in the meeting group chat in Team Chat</p>
          <div ref={messagesRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {messages.map(message => <div key={message.id} className="py-1.5 text-sm"><span className="font-semibold">{message.sender} </span><span className="text-xs text-white/50">{new Date(message.sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>{message.audience === "host" && <span className="ml-2 rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/70">to host</span>}<span className="block break-words">{message.text}</span></div>)}
          </div>
          <div className="shrink-0 border-t border-zoom-room-divider">
            <div className="flex h-7 items-center justify-center bg-zoom-room-panel-secondary text-xs text-zoom-room-copy-muted">♙ Who can see your messages?</div>
            <div className="px-2 pt-2 text-xs text-white/65">to: <span className="rounded-full bg-zoom-schedule-action px-3 py-1 text-white">Meeting Group Chat</span></div>
            {!chatEnabled && <p className="px-3 pt-3 text-xs text-white/50">The host has turned off meeting chat.</p>}
            {sendError && <p role="alert" className="px-3 pt-3 text-xs text-red-300">{sendError}</p>}
            <form onSubmit={send} className="p-2">
              <textarea rows={4} maxLength={500} disabled={!chatEnabled} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { const sendKey = enterToSend ? event.key === "Enter" && !event.shiftKey : event.key === "Enter" && (event.ctrlKey || event.metaKey); if (sendKey) { event.preventDefault(); trySend(); } }} placeholder={chatEnabled ? (chatWithHostOnly && !isHost ? "Message the host…" : "Type message here ...") : "Chat is disabled"} className="w-full resize-none bg-transparent px-1 py-2 text-sm text-white outline-none placeholder:text-white/70 disabled:cursor-not-allowed" />
              <div className="relative flex items-center justify-between text-white/55"><div className="flex gap-3"><button type="button" disabled={!chatEnabled} aria-label="Emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen(open => !open)}><Smile size={14}/></button></div>{emojiOpen && <div className="absolute bottom-8 left-0 z-10 grid grid-cols-6 gap-1 rounded-lg border border-white/10 bg-zoom-room-avatar p-2 shadow-xl">{EMOJIS.map(emoji => <button key={emoji} type="button" onClick={() => { setDraft(current => current + emoji); setEmojiOpen(false); }} className="rounded p-1 text-lg hover:bg-white/10">{emoji}</button>)}</div>}<button type="submit" aria-label="Send message" disabled={!chatEnabled || !draft.trim()} className="rounded bg-zoom-room-divider p-1.5 text-white disabled:opacity-40"><Send size={15} aria-hidden /></button></div>
            </form>
          </div>
        </div>
      </>}
    </aside>
  );
}
