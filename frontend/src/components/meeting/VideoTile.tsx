"use client";

import { useEffect, useRef } from "react";
import { MicOff } from "lucide-react";

interface VideoTileProps {
  stream: MediaStream | null;
  name: string;
  muted: boolean;
  videoOff: boolean;
  isLocal?: boolean;
}

export default function VideoTile({ stream, name, muted, videoOff, isLocal }: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  const initials = name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-[#1a1a1a] ring-1 ring-white/10">
      {stream && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isLocal}
          className={`absolute inset-0 h-full w-full object-cover ${isLocal ? "-scale-x-100" : ""} ${videoOff ? "opacity-0" : ""}`}
        />
      )}
      {(!stream || videoOff) && (
        <span className="flex h-24 w-24 items-center justify-center rounded-full bg-[#3a3a4a] text-3xl font-semibold text-white">
          {initials || "?"}
        </span>
      )}
      <span className="absolute bottom-0 left-0 flex items-center gap-1.5 bg-black/70 px-2.5 py-1 text-[13px] text-white">
        {muted && <MicOff className="h-3.5 w-3.5 text-red-400" />}
        {name}
        {isLocal ? " (You)" : ""}
      </span>
    </div>
  );
}
