"use client";

import { useEffect, useRef } from "react";
import { Hand, MicOff } from "lucide-react";

interface VideoTileProps {
  stream: MediaStream | null;
  name: string;
  muted: boolean;
  videoOff: boolean;
  isLocal?: boolean;
  fill?: boolean;
  /** Screen shares are letterboxed instead of cropped. */
  contain?: boolean;
  speaking?: boolean;
  handRaised?: boolean;
  /** Emoji reaction shown on the tile for a few seconds, as in Zoom. */
  reaction?: string;
  /** Shown over the tile while the media connection is not up. */
  status?: string;
}

export default function VideoTile({ stream, name, muted, videoOff, isLocal, fill, contain, speaking, handRaised, reaction, status }: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  // The <video> element stays mounted even when the camera is off: it is
  // also what plays the remote participant's audio. Unmounting it with the
  // camera would silence people who only turned their video off.
  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    if (element.srcObject !== stream) element.srcObject = stream;
    if (stream) void element.play().catch(() => undefined);
  }, [stream]);

  const initials = name.replace(/ is sharing$/i, "")
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const liveVideo = Boolean(stream && !videoOff && stream.getVideoTracks().length);

  return (
    <div className={`relative flex w-full items-center justify-center overflow-hidden bg-zoom-room-stage ${liveVideo ? `${fill ? "h-full" : "aspect-video"} rounded-sm` : fill ? "h-full" : "h-full min-h-[220px]"} ${speaking ? "ring-2 ring-[#23d959]" : liveVideo ? "ring-1 ring-white/10" : ""}`}>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        aria-hidden={!liveVideo}
        className={liveVideo ? `absolute inset-0 h-full w-full ${contain ? "object-contain" : "object-cover"} ${isLocal && !contain ? "-scale-x-100" : ""}` : "pointer-events-none absolute size-px opacity-0"}
      />
      {!liveVideo && (
        <span className="grid aspect-square h-[min(96px,45%)] place-items-center rounded-lg bg-zoom-room-avatar-muted text-[clamp(14px,2.2vw,30px)] font-medium text-white">
          {initials || "?"}
        </span>
      )}
      {reaction && <span key={reaction + name} className="absolute left-2 top-2 z-10 animate-[reaction-pop_0.35s_ease-out] text-[clamp(28px,5vw,48px)] leading-none drop-shadow-lg" role="img" aria-label={`${name} reacted ${reaction}`}>{reaction}</span>}
      {status && <span className="absolute inset-x-0 top-2 mx-auto w-fit max-w-[90%] rounded bg-black/70 px-2 py-1 text-center text-xs text-white/85">{status}</span>}
      {handRaised && <span className="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-amber-400 text-black" aria-label="Hand raised"><Hand size={16} /></span>}
      <span data-tile-name className="absolute bottom-1.5 left-1.5 flex items-center gap-1.5 rounded bg-black/70 px-2 py-1 text-[13px] text-white">
        {muted && <MicOff className="h-3.5 w-3.5 text-red-400" />}
        {name}
      </span>
    </div>
  );
}
