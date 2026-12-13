"use client";

import { ChevronUp, CircleEllipsis, Hexagon, Hand, MessageSquare, Mic, MonitorUp, Shield, Heart, Users, Video, SignalHigh, SignalLow, SignalMedium } from "lucide-react";

interface ToolbarProps {
  muted: boolean;
  videoOff: boolean;
  sharing: boolean;
  participantCount: number;
  /** People in the waiting room, shown to hosts as a badge. */
  waitingCount?: number;
  /** Only the meeting's own host can end it for everyone. */
  canEnd?: boolean;
  onToggleMute: () => void;
  onToggleVideo: () => void;
  onToggleParticipants: () => void;
  onToggleChat: () => void;
  onToggleShare: () => void;
  onLeave: () => void;
  isHost: boolean;
  onRequestEnd: () => void;
  onRaiseHand: () => void;
  onReactions: () => void;
  onHostTools: () => void;
  onMore: () => void;
  handRaised: boolean;
  /** Raised hands in the room, shown as an amber badge for hosts. */
  handCount?: number;
  /** Own uplink quality, shown as a small signal indicator. */
  selfQuality?: "good" | "fair" | "poor";
}

function Control({ label, icon: Icon, onClick, active = false, trailing = false, count, disabledMedia = false, badge = 0, handBadge = 0 }: {
  label: string;
  icon: typeof Mic;
  onClick: () => void;
  active?: boolean;
  trailing?: boolean;
  count?: number;
  disabledMedia?: boolean;
  badge?: number;
  handBadge?: number;
}) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className={`group relative flex h-[48px] min-w-[86px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg text-white hover:bg-zoom-room-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-zoom-room-blue ${active ? "bg-zoom-room-hover" : ""}`}>
      <span className="relative"><Icon size={22} strokeWidth={1.7} aria-hidden />{disabledMedia && <span aria-hidden className="absolute left-0 top-1/2 h-[2px] w-6 -rotate-45 bg-zoom-room-end" />}{count !== undefined && <sup className="absolute -right-2 top-0 text-[10px]">{count}</sup>}{badge > 0 && <span className="absolute -right-4 -top-2 grid h-4 min-w-4 place-items-center rounded-full bg-zoom-room-end px-1 text-[10px] font-semibold" aria-label={`${badge} waiting`}>{badge}</span>}{handBadge > 0 && <span className="absolute -left-4 -top-2 grid h-4 min-w-4 place-items-center rounded-full bg-amber-400 px-1 text-[10px] font-semibold text-black" aria-label={`${handBadge} hands raised`}>{handBadge}</span>}</span>
      <span className="whitespace-nowrap text-xs leading-[14px]">{label}</span>
      {trailing && <ChevronUp size={11} className="absolute right-0.5 top-[10px]" aria-hidden />}
    </button>
  );
}

export default function Toolbar(props: ToolbarProps) {
  return (
    <footer className="relative z-20 grid h-[52px] shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center bg-black/70 text-white">
      <div className="flex items-center [&>button]:min-w-[90px]">
        <Control label={props.muted ? "Unmute" : "Mute"} icon={Mic} disabledMedia={props.muted} onClick={props.onToggleMute} trailing />
        <Control label="Video" icon={Video} disabledMedia={props.videoOff} onClick={props.onToggleVideo} trailing />
      </div>
      <div className="flex min-w-0 items-center justify-center room-toolbar-center">
        <Control label="Participants" count={props.participantCount} badge={props.waitingCount ?? 0} handBadge={props.isHost ? props.handCount ?? 0 : 0} icon={Users} onClick={props.onToggleParticipants} trailing />
        <Control label="Chat" icon={MessageSquare} onClick={props.onToggleChat} trailing />
        <Control label="React" icon={Heart} onClick={props.onReactions} />
        <Control label={props.sharing ? "Stop Share" : "Share"} icon={MonitorUp} onClick={props.onToggleShare} active={props.sharing} trailing />
        {props.isHost && <Control label="Host tools" icon={Shield} onClick={props.onHostTools} />}
        <Control label={props.handRaised ? "Lower hand" : "Raise hand"} icon={Hand} onClick={props.onRaiseHand} active={props.handRaised} />
        <Control label="More" icon={CircleEllipsis} onClick={props.onMore} />
      </div>
      <div className="flex items-center justify-end gap-1">
        {props.selfQuality && <span className="hidden items-center gap-1 px-2 text-xs text-white/70 sm:flex" role="status" aria-label={`Your connection is ${props.selfQuality}`}>{props.selfQuality === "poor" ? <SignalLow size={16} className="text-red-300" aria-hidden /> : props.selfQuality === "fair" ? <SignalMedium size={16} className="text-amber-300" aria-hidden /> : <SignalHigh size={16} aria-hidden />}</span>}
        <button type="button" onClick={(props.canEnd ?? props.isHost) ? props.onRequestEnd : props.onLeave} className="relative flex h-[48px] min-w-[86px] flex-col items-center justify-center gap-0.5 rounded-lg text-white hover:bg-zoom-room-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-zoom-room-blue">
          <Hexagon size={22} strokeWidth={1.8} className="text-zoom-room-end" aria-hidden /><span aria-hidden className="absolute top-[5px] font-bold">×</span>
          <span className="text-xs leading-[14px]">{(props.canEnd ?? props.isHost) ? "End" : "Leave"}</span>
        </button>
      </div>
    </footer>
  );
}
