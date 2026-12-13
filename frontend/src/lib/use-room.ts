"use client";

/**
 * Picks the meeting media engine by environment, with a runtime
 * safety net.
 *
 * With NEXT_PUBLIC_LIVEKIT_URL set (and the backend's LIVEKIT_*
 * variables configured), media runs through the LiveKit SFU and
 * meetings scale to many participants. Without it, the original
 * peer-to-peer mesh engine runs — the small-meeting fallback that
 * needs no media server at all.
 *
 * If the SFU turns out to be unusable mid-flight (token endpoint
 * reports it unconfigured, or the room connection keeps failing
 * after LiveKit's own reconnect attempts), the session falls back
 * to the mesh engine automatically and the page shows a "direct
 * mode" notice. A meeting that works peer-to-peer beats a meeting
 * with no media at all.
 *
 * Both hooks are always called (React's rules require it); the
 * inactive engine receives enabled=false and stays inert.
 */

import { useState } from "react";
import { useLivekit } from "./use-livekit";
import { useWebRtc, type UseWebRtcOptions } from "./use-webrtc";

export function useRoom(options: UseWebRtcOptions) {
  const sfuEnabled = Boolean(process.env.NEXT_PUBLIC_LIVEKIT_URL);
  const [fellBack, setFellBack] = useState(false);
  const useSfu = sfuEnabled && !fellBack;
  const mesh = useWebRtc({ ...options, enabled: options.enabled && !useSfu });
  const sfu = useLivekit({
    ...options,
    enabled: options.enabled && useSfu,
    onSfuUnavailable: () => setFellBack(true),
  });
  return { ...(useSfu ? sfu : mesh), directMode: sfuEnabled && fellBack };
}
