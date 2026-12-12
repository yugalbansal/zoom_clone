"use client";

import { useEffect, useRef } from "react";
import { MicOff } from "lucide-react";

interface VideoTileProps {
  stream: MediaStream | null;
  name: string;
  muted: boolean;
  videoOff: boolean;
  isLocal?: boolean;
  fill?: boolean;
}

export default function VideoTile({ stream, name, muted, videoOff, isLocal, fill }: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream, videoOff]);

  const initials = name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const liveVideo = Boolean(stream && !videoOff);

  return (
    <div className={`relative flex w-full items-center justify-center overflow-hidden bg-zoom-room-stage ${liveVideo ? `${fill ? "h-full" : "aspect-video"} rounded-sm ring-1 ring-white/10` : "h-full min-h-[220px]"}`}>
      {liveVideo && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isLocal}
          className={`absolute inset-0 h-full w-full object-cover ${isLocal ? "-scale-x-100" : ""}`}
        />
      )}
      {!liveVideo && (
        <span className="grid size-24 place-items-center bg-zoom-room-avatar text-2xl font-medium text-white">
          {initials || "?"}
        </span>
      )}
      <span data-tile-name className="absolute bottom-1 left-1 flex items-center gap-1.5 bg-black/75 px-1.5 py-1 text-sm text-white">
        {muted && <MicOff className="h-3.5 w-3.5 text-red-400" />}
        {name}
      </span>
    </div>
  );
}
