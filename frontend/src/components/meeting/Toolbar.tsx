"use client";

import {
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  Users,
  Video,
  VideoOff,
  Shield,
  Hand,
  Smile,
  MoreHorizontal,
  CircleX,
} from "lucide-react";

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

export default function Toolbar(props: ToolbarProps) {
  const buttons = [
    {
      label: props.muted ? "Unmute" : "Mute",
      icon: props.muted ? MicOff : Mic,
      onClick: props.onToggleMute,
      active: props.muted,
    },
    {
      label: props.videoOff ? "Start Video" : "Stop Video",
      icon: props.videoOff ? VideoOff : Video,
      onClick: props.onToggleVideo,
      active: props.videoOff,
    },
    {
      label: `Participants (${props.participantCount})`,
      icon: Users,
      onClick: props.onToggleParticipants,
      active: false,
    },
    { label: "Chat", icon: MessageSquare, onClick: props.onToggleChat, active: false },
    {
      label: props.sharing ? "Stop Share" : "Share Screen",
      icon: MonitorUp,
      onClick: props.onToggleShare,
      active: props.sharing,
    },
  ];

  return (
    <footer className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 border-t border-slate-700 bg-slate-900 px-2 py-2 sm:px-4">
      <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-2">
        {buttons.map((button) => (
          <button
            key={button.label}
            type="button"
            onClick={button.onClick}
            className={`flex min-w-[48px] flex-col items-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[11px] leading-tight hover:bg-white/10 sm:min-w-[72px] ${
              button.active ? "text-red-400" : "text-white"
            }`}
          >
            <button.icon className="h-5 w-5" aria-hidden />
            {button.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        {!props.isHost && <button type="button" onClick={props.onRaiseHand} className={`flex flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[11px] hover:bg-white/10 ${props.handRaised ? "text-yellow-300" : ""}`}><Hand className="h-5 w-5"/>{props.handRaised ? "Lower hand" : "Raise hand"}</button>}
        {!props.isHost && <button type="button" onClick={props.onReactions} className="flex flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[11px] hover:bg-white/10"><Smile className="h-5 w-5"/>React</button>}
        {props.isHost && <button type="button" onClick={props.onHostTools} className="flex flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[11px] hover:bg-white/10"><Shield className="h-5 w-5"/>Host tools</button>}
        <button type="button" onClick={props.onMore} className="flex flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[11px] hover:bg-white/10"><MoreHorizontal className="h-5 w-5"/>More</button>
        <button
          type="button"
          onClick={props.isHost ? props.onRequestEnd : props.onLeave}
          className="flex min-w-[58px] flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[11px] hover:bg-red-500/15"
        >
          <CircleX className="h-5 w-5 text-red-400" />{props.isHost ? "End" : "Leave"}
        </button>
      </div>
    </footer>
  );
}
