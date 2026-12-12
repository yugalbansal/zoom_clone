"use client";

import { useState } from "react";
import {
  AppWindow,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  Smile,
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
  const [placeholder, setPlaceholder] = useState("");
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
    {
      label: "Reactions",
      icon: Smile,
      onClick: () => setPlaceholder("Reactions are a placeholder in this clone."),
      active: false,
    },
    {
      label: "Apps",
      icon: AppWindow,
      onClick: () => setPlaceholder("Apps are a placeholder in this clone."),
      active: false,
    },
    {
      label: "More",
      icon: MoreHorizontal,
      onClick: () => setPlaceholder("More options are a placeholder in this clone."),
      active: false,
    },
  ];

  return (
    <footer className="relative flex items-center justify-between gap-2 bg-[#1a1a1a] px-2 py-1.5 sm:px-4">
      {placeholder && (
        <button
          type="button"
          onClick={() => setPlaceholder("")}
          className="absolute -top-11 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-white px-3.5 py-2 text-sm font-medium text-[#232333] shadow-xl"
        >
          {placeholder}
        </button>
      )}
      <div className="hidden w-24 sm:block" />
      <div className="flex flex-1 items-center justify-center gap-1 sm:gap-2">
        {buttons.map((button) => (
          <button
            key={button.label}
            type="button"
            onClick={button.onClick}
            className={`flex min-w-[56px] flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[11px] leading-tight hover:bg-white/10 sm:min-w-[72px] ${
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
        className="rounded-lg bg-[#e02828] px-5 py-2 text-sm font-semibold text-white hover:bg-[#c81e1e]"
      >
        Leave
      </button>
    </footer>
  );
}
