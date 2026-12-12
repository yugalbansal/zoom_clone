"use client";

import { ChevronUp, CircleEllipsis, Hexagon, Hand, MessageSquare, Mic, MonitorUp, Shield, Heart, Users, Video } from "lucide-react";

interface ToolbarProps {
  muted: boolean;
  videoOff: boolean;
  sharing: boolean;
  participantCount: number;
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
}

function Control({ label, icon: Icon, onClick, active = false, trailing = false, count, disabledMedia = false }: {
  label: string;
  icon: typeof Mic;
  onClick: () => void;
  active?: boolean;
  trailing?: boolean;
  count?: number;
  disabledMedia?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className={`group relative flex h-[48px] min-w-[86px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg text-white hover:bg-zoom-room-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-zoom-room-blue ${active ? "bg-zoom-room-hover" : ""}`}>
      <span className="relative"><Icon size={22} strokeWidth={1.7} aria-hidden />{disabledMedia && <span aria-hidden className="absolute left-0 top-1/2 h-[2px] w-6 -rotate-45 bg-zoom-room-end" />}{count !== undefined && <sup className="absolute -right-2 top-0 text-[10px]">{count}</sup>}</span>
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
        <Control label="Participants" count={props.participantCount} icon={Users} onClick={props.onToggleParticipants} trailing />
        <Control label="Chat" icon={MessageSquare} onClick={props.onToggleChat} trailing />
        <Control label={props.handRaised ? "Lower hand" : "React"} icon={props.isHost ? Heart : (props.handRaised ? Hand : Heart)} onClick={props.handRaised ? props.onRaiseHand : props.onReactions} active={props.handRaised} />
        <Control label={props.sharing ? "Stop Share" : "Share"} icon={MonitorUp} onClick={props.onToggleShare} active={props.sharing} trailing />
        {props.isHost && <Control label="Host tools" icon={Shield} onClick={props.onHostTools} />}
        {!props.isHost && <Control label={props.handRaised ? "Lower hand" : "Raise hand"} icon={Hand} onClick={props.onRaiseHand} active={props.handRaised} />}
        <Control label="More" icon={CircleEllipsis} onClick={props.onMore} />
      </div>
      <div className="flex items-center justify-end">
        <button type="button" onClick={props.isHost ? props.onRequestEnd : props.onLeave} className="relative flex h-[48px] min-w-[86px] flex-col items-center justify-center gap-0.5 rounded-lg text-white hover:bg-zoom-room-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-zoom-room-blue">
          <Hexagon size={22} strokeWidth={1.8} className="text-zoom-room-end" aria-hidden /><span aria-hidden className="absolute top-[5px] font-bold">×</span>
          <span className="text-xs leading-[14px]">{props.isHost ? "End" : "Leave"}</span>
        </button>
      </div>
    </footer>
  );
}
