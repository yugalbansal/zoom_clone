"use client";

import {
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  Users,
  Video,
  VideoOff,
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
    <footer className="flex items-center justify-between gap-2 bg-[#1c1c28] px-2 py-2 sm:px-4">
      <div className="hidden w-24 sm:block" />
      <div className="flex flex-1 items-center justify-center gap-1 sm:gap-2">
        {buttons.map((button) => (
          <button
            key={button.label}
            type="button"
            onClick={button.onClick}
            className={`flex min-w-[60px] flex-col items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] hover:bg-white/10 sm:min-w-[76px] ${
              button.active ? "text-red-400" : "text-white"
            }`}
          >
            <button.icon className="h-6 w-6" />
            {button.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={props.onLeave}
        className="rounded-lg bg-[#e02828] px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
      >
        Leave
      </button>
    </footer>
  );
}
