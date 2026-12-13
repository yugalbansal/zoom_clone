/**
 * Pure mappings between LiveKit participant data and the room's tile
 * model. Kept separate from the hook so they can be unit-tested
 * without a browser or a running SFU.
 */

import type { LinkQuality } from "./adaptive";

/**
 * The backend embeds the WebSocket peer id in the SFU token
 * metadata, so a subscribed participant can be matched to the tile
 * presence already renders. Returns null for missing or malformed
 * metadata (the caller then falls back to a cached mapping).
 */
export function peerIdFromMetadata(metadata: string | undefined): string | null {
  if (!metadata) return null;
  try {
    const parsed: unknown = JSON.parse(metadata);
    if (parsed && typeof parsed === "object" && "peer_id" in parsed) {
      const peerId = (parsed as { peer_id?: unknown }).peer_id;
      return typeof peerId === "string" && peerId ? peerId : null;
    }
  } catch {
    // Metadata is ours, but a malformed value must never break media.
  }
  return null;
}

/** LiveKit reports connection quality as excellent/good/poor/lost. */
export function qualityToLinkQuality(quality: string): LinkQuality {
  switch (quality) {
    case "excellent":
    case "good":
      return "good";
    case "poor":
      return "poor";
    case "lost":
      return "poor";
    default:
      return "fair";
  }
}

export type SfuFailureAction = "fallback" | "retry" | "wait";

/**
 * What to do when an SFU connection attempt fails.
 *
 * - 503 from the token endpoint means the server has no SFU
 *   configured: fall back to the mesh immediately, retrying cannot
 *   change that.
 * - 403 means admission is still pending (waiting room): wait for
 *   the admission event instead of counting a failure.
 * - Anything else (SFU unreachable, connect error) retries a few
 *   times — LiveKit's own reconnect handles brief drops — and then
 *   falls back to a direct mesh session so the meeting still works.
 */
export function sfuFailureAction(tokenStatus: number | null, attempts: number): SfuFailureAction {
  if (tokenStatus === 503) return "fallback";
  if (tokenStatus === 403) return "wait";
  return attempts >= 3 ? "fallback" : "retry";
}

/**
 * Whether a subscribed track set counts as a live link for the
 * tile status line: the participant is present in the SFU room and
 * at least one track is subscribed, or they simply have nothing
 * published right now (camera and mic off still means connected).
 */
export function linkStateForParticipant(
  present: boolean,
  roomReconnecting: boolean,
  roomFailed: boolean,
): "connecting" | "connected" | "failed" {
  if (roomFailed) return "failed";
  if (!present || roomReconnecting) return "connecting";
  return "connected";
}
