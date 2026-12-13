"use client";

/**
 * WebRTC mesh + WebSocket signaling for one meeting room.
 *
 * Topology: every browser holds one RTCPeerConnection to every other
 * browser (a mesh). That is the simplest topology that gives real video
 * with no media server, and it is fine for small meetings. It does not
 * scale to large ones: each participant uploads their stream once per
 * peer, so cost grows with the square of the participant count. A
 * production system would put an SFU (selective forwarding unit) in the
 * middle so each client uploads once.
 *
 * Signaling (offer/answer/ICE) goes over one WebSocket to the backend,
 * which only relays messages; media itself flows peer-to-peer.
 * Glare rule: peers already in the room offer to the newcomer. The
 * newcomer never offers first, so both sides never offer at once.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { api, meetingSocketUrl } from "./api";
import {
  capIndexForPeerCount,
  decideStep,
  LADDER,
  PAUSED_STEP,
  receiverPauseDecision,
  receiverQuality,
  SHARE_LADDER,
  type LinkQuality,
} from "./adaptive";
import type { ChatMessage, MeetingPermissions, RoomPeer, WhiteboardStroke } from "./types";

export const DEFAULT_PERMISSIONS: MeetingPermissions = {
  unmute_self: true,
  start_video: true,
  rename_self: true,
  share_screen: true,
  share_multiple: false,
  // Participants view a shared whiteboard; the host can let them draw.
  whiteboard: false,
  // Only the host starts a whiteboard unless the host allows everyone.
  whiteboard_share: false,
  share_takeover_all: false,
  rename_participants: true,
  captions: true,
  notes: true,
  ai_summary: true,
  ai_questions: true,
};

// TURN servers are configured as JSON in NEXT_PUBLIC_TURN_SERVERS. Because
// this value ships to browsers, use time-limited credentials from your TURN
// provider rather than a permanent shared secret.
function configuredIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  ];
  const raw = process.env.NEXT_PUBLIC_TURN_SERVERS;
  if (!raw) return servers;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const server of parsed) {
        if (server && typeof server === "object" && "urls" in server) {
          servers.push(server as RTCIceServer);
        }
      }
    }
  } catch {
    console.error("NEXT_PUBLIC_TURN_SERVERS must be a JSON array of RTCIceServer objects");
  }
  return servers;
}

const STATIC_ICE_SERVERS = configuredIceServers();
// Replaced by the backend's list (with short-lived TURN credentials) once
// it loads; every peer connection is created after that.
let iceServers: RTCIceServer[] = STATIC_ICE_SERVERS;

export type PeerLinkState = "connecting" | "connected" | "failed";

export interface UseWebRtcOptions {
  code: string;
  displayName: string;
  /** Connect only once the REST join has succeeded. */
  enabled: boolean;
  localStream: MediaStream | null;
  muted: boolean;
  videoOff: boolean;
  onChat: (message: ChatMessage) => void;
  onMuteAll: (fromName: string) => void;
  onRemoved: (message: string) => void;
  /** Why the meeting ended: host-ended, host-disconnected, idle, ... */
  onMeetingEnded: (reason: string) => void;
  /** The meeting is locked; reconnecting will not help until unlocked. */
  onLocked?: () => void;
  /** The meeting has been inactive; it ends at endsAt unless extended. */
  onIdleWarning?: (seconds: number, endsAt: number) => void;
  onIdleCancelled?: () => void;
  /** Only one person remains; the meeting ends at endsAt. */
  onSingleWarning?: (endsAt: number) => void;
  onSingleCancelled?: () => void;
  /** The meeting is near its maximum duration. */
  onMaxWarning?: (endsAt: number) => void;
  onError: (message: string, code?: string) => void;
  onWaiting?: () => void;
  onAdmitted?: () => void;
  /** A participant joined the meeting (for the on-screen toast). */
  onPeerJoined?: (name: string) => void;
  /** A participant left (removed=true when the host removed them). */
  onPeerLeft?: (name: string, removed: boolean) => void;
  onHandRaised?: (peerId: string, raised: boolean, displayName: string) => void;
  /** The host lowered this participant's hand. */
  onHandLowered?: (fromName: string) => void;
  /** The host cleared all hands and feedback in this session. */
  onFeedbackCleared?: () => void;
  /** The host asked this participant to unmute. */
  onAskUnmute?: (fromName: string) => void;
  onChatEnabled?: (enabled: boolean) => void;
  onReaction?: (displayName: string, emoji: string) => void;
  onCaption?: (peerId: string, displayName: string, text: string, final: boolean) => void;
  onWhiteboardStroke?: (stroke: WhiteboardStroke) => void;
  onWhiteboardReset?: (strokes: WhiteboardStroke[]) => void;
  /** The server refused or ended this browser's screen share. */
  onShareStopped?: (message: string) => void;
  /** Host turned off unmuting/starting video while this user was muted. */
  onForceMute?: (message: string) => void;
  onForceVideoOff?: (message: string) => void;
  onAskStartVideo?: (fromName: string) => void;
  onRenamed?: (displayName: string) => void;
  onBreakoutMessage?: (fromName: string, text: string) => void;
  onBreakoutMoved?: (group: number, roomName: string) => void;
  /** Someone entered the waiting room (host and co-hosts only). */
  onPeerWaiting?: (displayName: string) => void;
  /** The shared whiteboard opened or closed for everyone. */
  onWhiteboardShare?: (enabled: boolean, byName: string, bySelf: boolean) => void;
  onAiRequested?: (name: string) => void;
  onAiRequestSent?: () => void;
  onReactionShown?: (peerId: string, emoji: string) => void;
  /** Removal rotated the passcode; owner-only fresh invite secrets. */
  onPasscodeRotated?: (passcode: string, numericPasscode: string, invitePwd: string) => void;
  /** SFU engine only: the media server is unusable; fall back to mesh. */
  onSfuUnavailable?: () => void;
}

interface ServerPeer {
  peer_id: string;
  display_name: string;
  role: "host" | "participant";
  muted: boolean;
  video_off: boolean;
  hand_raised?: boolean;
  hand_order?: number | null;
  feedback?: string | null;
  reaction?: string | null;
  admission?: "admitted" | "waiting";
  group?: number;
  assigned_group?: number | null;
  sharing?: boolean;
  owner?: boolean;
}

function toRoomPeer(peer: ServerPeer): RoomPeer {
  return {
    peerId: peer.peer_id,
    // The server no longer discloses account ids to other peers.
    userId: 0,
    displayName: peer.display_name,
    role: peer.role,
    muted: peer.muted,
    videoOff: peer.video_off,
    handRaised: Boolean(peer.hand_raised),
    handOrder: peer.hand_order ?? null,
    feedback: peer.feedback ?? null,
    reaction: peer.reaction ?? null,
    admission: peer.admission ?? "admitted",
    group: peer.group ?? 0,
    assignedGroup: peer.assigned_group ?? null,
    sharing: Boolean(peer.sharing),
    owner: Boolean(peer.owner),
  };
}

export function useWebRtc(options: UseWebRtcOptions) {
  const [connected, setConnected] = useState(false);
  const [selfPeerId, setSelfPeerId] = useState<string | null>(null);
  const [selfRole, setSelfRole] = useState<"host" | "participant">("participant");
  const [selfAdmission, setSelfAdmission] = useState<"admitted" | "waiting">("admitted");
  const [chatEnabled, setChatEnabledState] = useState(true);
  const [waitingRoom, setWaitingRoomState] = useState(false);
  const [locked, setLocked] = useState(false);
  const [peers, setPeers] = useState<RoomPeer[]>([]);
  const [waitingPeers, setWaitingPeers] = useState<RoomPeer[]>([]);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [permissions, setPermissions] = useState<MeetingPermissions>(DEFAULT_PERMISSIONS);
  const [roomPolicies, setRoomPolicies] = useState({
    chatWith: "everyone" as "everyone" | "host_only",
    reactionsEnabled: true,
    reactionsAllowed: [] as string[],
    breakoutEnabled: true,
    aiQuestionsWho: "everyone" as "everyone" | "host_only",
    aiSummaryShare: "everyone" as "host_only" | "hosts" | "everyone",
    feedbackEnabled: true,
    aiParticipantsCanRequest: true,
  });
  const [breakoutRooms, setBreakoutRooms] = useState<string[]>([]);
  const [selfGroup, setSelfGroup] = useState(0);
  const [breakoutOptions, setBreakoutOptions] = useState({ auto_move: false, allow_return: true, allow_choose: false, auto_return: false });
  const [selfAssignedGroup, setSelfAssignedGroup] = useState<number | null>(null);
  const [breakoutClosingEndsAt, setBreakoutClosingEndsAt] = useState<number | null>(null);
  const [selfOwner, setSelfOwner] = useState(false);
  const [whiteboardOpenBy, setWhiteboardOpenBy] = useState<string | null>(null);
  // Weak-network adaptation state.
  const [dataSaver, setDataSaverState] = useState(() => {
    try { return localStorage.getItem("zoomclone-data-saver") === "on"; } catch { return false; }
  });
  const [linkQuality, setLinkQuality] = useState<Record<string, LinkQuality>>({});
  const [selfLinkQuality, setSelfLinkQuality] = useState<LinkQuality>("good");
  const [selfVideoPausedWeak, setSelfVideoPausedWeak] = useState(false);
  const [peerPausedByReceiver, setPeerPausedByReceiver] = useState<Record<string, boolean>>({});
  const [selfHandRaised, setSelfHandRaised] = useState(false);
  const [selfHandOrder, setSelfHandOrder] = useState<number | null>(null);
  const [selfFeedback, setSelfFeedback] = useState<string | null>(null);
  const [linkStates, setLinkStates] = useState<Record<string, PeerLinkState>>({});
  const [relayAvailable, setRelayAvailable] = useState(false);
  const [reconnectFailed, setReconnectFailed] = useState(false);
  const connectRef = useRef<(() => void) | null>(null);
  const selfPeerIdRef = useRef<string | null>(null);
  // Peer ids already announced, so join toasts fire once per arrival
  // (breakout moves re-send peer-joined for known peers).
  const knownPeersRef = useRef<Set<string>>(new Set());
  const selfGroupRef = useRef(0);
  const groupsRef = useRef<Map<string, number>>(new Map());
  const makingOfferRef = useRef<Set<string>>(new Set());
  // Peers whose local tracks changed while an offer could not be sent yet
  // (signaling not stable). Drained as soon as the state settles, so a
  // renegotiation request is never silently dropped.
  const negotiationNeededRef = useRef<Set<string>>(new Set());
  // Offer/answer handling per peer runs through one promise chain, so a
  // renegotiation offer can never race an in-flight answer for the same
  // connection and get swallowed by the catch block.
  const signalingChainsRef = useRef<Map<string, Promise<void>>>(new Map());

  const socketRef = useRef<WebSocket | null>(null);
  const videoSenders = useRef(new WeakMap<RTCPeerConnection, RTCRtpSender>());
  const audioSenders = useRef(new WeakMap<RTCPeerConnection, RTCRtpSender>());
  const iceRestartsRef = useRef<Map<string, number>>(new Map());
  const connectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  const intentionalCloseRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);

  // Refs for values used inside socket/peer callbacks, so changing them
  // never forces a reconnect or rebuilds peer connections.
  const localStreamRef = useRef(options.localStream);
  localStreamRef.current = options.localStream;
  const mediaStateRef = useRef({ muted: options.muted, videoOff: options.videoOff });
  mediaStateRef.current = { muted: options.muted, videoOff: options.videoOff };
  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  const send = useCallback((message: Record<string, unknown>): boolean => {
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
      return true;
    }
    return false;
  }, []);

  // Activity heartbeat inputs: any pointer/key interaction counts,
  // and the page reports whether the local user is speaking. The
  // server uses these to tell a live meeting from a forgotten one.
  const interactedRef = useRef(false);
  const speakingRef = useRef(false);
  const setSpeaking = useCallback((speaking: boolean) => { speakingRef.current = speaking; }, []);
  const activeSpeakerRef = useRef<string | null>(null);
  const setActiveSpeaker = useCallback((peerId: string | null) => { activeSpeakerRef.current = peerId; }, []);
  const dataSaverRef = useRef(dataSaver);
  dataSaverRef.current = dataSaver;
  const setDataSaver = useCallback((enabled: boolean) => {
    setDataSaverState(enabled);
    try { localStorage.setItem("zoomclone-data-saver", enabled ? "on" : "off"); } catch { /* storage unavailable */ }
  }, []);
  const extendIdle = useCallback(() => send({ type: "idle-extend" }), [send]);
  const requestAi = useCallback(() => send({ type: "ai-request" }), [send]);

  // TURN relay byte accounting: cumulative relay bytes per peer
  // connection, reported to the server as deltas every minute so
  // relay traffic can be estimated for operations.
  const relayTotalsRef = useRef<Map<string, number>>(new Map());
  const flushRelayUsage = useCallback(async (peerId?: string) => {
    const peerIds = peerId ? [peerId] : Array.from(connectionsRef.current.keys());
    let delta = 0;
    for (const id of peerIds) {
      const connection = connectionsRef.current.get(id);
      if (!connection) continue;
      try {
        const stats = await connection.getStats();
        let total = 0;
        stats.forEach(report => {
          if (report.type !== "candidate-pair") return;
          const pair = report as RTCIceCandidatePairStats;
          if (!pair.nominated && pair.state !== "succeeded") return;
          const local = pair.localCandidateId ? stats.get(pair.localCandidateId) as { candidateType?: string } | undefined : undefined;
          const remote = pair.remoteCandidateId ? stats.get(pair.remoteCandidateId) as { candidateType?: string } | undefined : undefined;
          if (local?.candidateType === "relay" || remote?.candidateType === "relay") {
            total += (pair.bytesSent ?? 0) + (pair.bytesReceived ?? 0);
          }
        });
        const previous = relayTotalsRef.current.get(id) ?? 0;
        if (total > previous) delta += total - previous;
        relayTotalsRef.current.set(id, total);
      } catch {
        // Stats are best-effort; a closed connection just skips.
      }
    }
    if (delta > 0) send({ type: "turn-usage", bytes: Math.round(delta) });
  }, [send]);

  useEffect(() => {
    function markInteracted() { interactedRef.current = true; }
    window.addEventListener("pointerdown", markInteracted);
    window.addEventListener("keydown", markInteracted);
    const heartbeat = window.setInterval(() => {
      send({ type: "activity", interacted: interactedRef.current, speaking: speakingRef.current });
      interactedRef.current = false;
    }, 30000);
    const usage = window.setInterval(() => { void flushRelayUsage(); }, 60000);
    return () => {
      window.removeEventListener("pointerdown", markInteracted);
      window.removeEventListener("keydown", markInteracted);
      window.clearInterval(heartbeat);
      window.clearInterval(usage);
    };
  }, [send, flushRelayUsage]);

  // ---- Weak-network adaptation -------------------------------------
  // Per-connection ladder state, receiver requests from peers, and
  // the stats loop that drives both. Decision logic lives in
  // adaptive.ts (pure, unit-tested); this is the browser plumbing.
  const adaptiveRef = useRef<Map<string, { step: number; goodStreak: number; poorStreak: number; freezeCount: number; packetsLost: number; packetsReceived: number; lastQualitySent: string }>>(new Map());
  const receiverRequestsRef = useRef<Map<string, "ok" | "low" | "pause">>(new Map());
  const selfSharingRef = useRef(false);
  const peersRef = useRef<RoomPeer[]>([]);
  const slowNetworkCapRef = useRef(0);

  const applySenderParams = useCallback(async (peerId: string) => {
    const connection = connectionsRef.current.get(peerId);
    const state = adaptiveRef.current.get(peerId);
    if (!connection || !state) return;
    const sender = connection.getSenders().find(item => item.track?.kind === "video");
    if (!sender) return;
    const requests = Array.from(receiverRequestsRef.current.values());
    const receiverPause = requests.includes("pause");
    const receiverLow = requests.includes("low");
    const sharing = selfSharingRef.current;
    const ladder = sharing ? SHARE_LADDER : LADDER;
    const stepIndex = Math.min(state.step, ladder.length - 1);
    const step = ladder[stepIndex];
    const paused = !sharing && (state.step >= PAUSED_STEP || receiverPause);
    const effective = !sharing && receiverLow && stepIndex < 2 ? LADDER[2] : step;
    try {
      const params = sender.getParameters();
      params.encodings = [{
        ...(params.encodings?.[0] ?? {}),
        maxBitrate: paused ? undefined : effective.maxBitrate,
        scaleResolutionDownBy: effective.scaleResolutionDownBy,
        maxFramerate: effective.maxFramerate,
        active: !paused,
      }];
      params.degradationPreference = "balanced";
      await sender.setParameters(params);
    } catch {
      // Some browsers reject parameter changes mid-negotiation; the
      // next stats tick retries.
    }
  }, []);

  const runAdaptiveTick = useCallback(async () => {
    const peerIds = Array.from(connectionsRef.current.keys());
    if (peerIds.length === 0) return;
    const anyoneSharing = selfSharingRef.current || peersRef.current.some(peer => peer.sharing);
    const cap = Math.max(
      capIndexForPeerCount(peerIds.length),
      dataSaverRef.current ? 2 : 0,
      slowNetworkCapRef.current,
      anyoneSharing && !selfSharingRef.current ? 1 : 0,
    );
    let worstStep = 0;
    let allPaused = peerIds.length > 0;
    for (const peerId of peerIds) {
      const connection = connectionsRef.current.get(peerId);
      if (!connection) continue;
      let state = adaptiveRef.current.get(peerId);
      if (!state) {
        state = { step: cap, goodStreak: 0, poorStreak: 0, freezeCount: 0, packetsLost: 0, packetsReceived: 0, lastQualitySent: "ok" };
        adaptiveRef.current.set(peerId, state);
      }
      try {
        const stats = await connection.getStats();
        let availableOutgoingBitrate = 0;
        let roundTripTime = 0;
        let qualityLimitationReason: string | undefined;
        let fractionLost = 0;
        let jitter = 0;
        let freezeDelta = 0;
        let inboundFractionLost = 0;
        stats.forEach(report => {
          if (report.type === "candidate-pair") {
            const pair = report as RTCIceCandidatePairStats;
            if (pair.nominated || pair.state === "succeeded") {
              availableOutgoingBitrate = pair.availableOutgoingBitrate ?? 0;
              roundTripTime = pair.currentRoundTripTime ?? 0;
            }
          } else if (report.type === "outbound-rtp" && report.kind === "video") {
            qualityLimitationReason = (report as { qualityLimitationReason?: string }).qualityLimitationReason;
          } else if (report.type === "remote-inbound-rtp" && report.kind === "video") {
            fractionLost = (report as { fractionLost?: number }).fractionLost ?? 0;
          } else if (report.type === "inbound-rtp" && report.kind === "video") {
            const inbound = report as RTCInboundRtpStreamStats & { freezeCount?: number };
            jitter = inbound.jitter ?? 0;
            const freezes = inbound.freezeCount ?? 0;
            freezeDelta = Math.max(0, freezes - state.freezeCount);
            state.freezeCount = freezes;
            const lost = inbound.packetsLost ?? 0;
            const received = inbound.packetsReceived ?? 0;
            const lostDelta = Math.max(0, lost - state.packetsLost);
            const receivedDelta = Math.max(0, received - state.packetsReceived);
            inboundFractionLost = lostDelta + receivedDelta > 0 ? lostDelta / (lostDelta + receivedDelta) : 0;
            state.packetsLost = lost;
            state.packetsReceived = received;
          }
        });
        // While ICE is still connecting, stats report a bandwidth
        // limitation that says nothing about the real link; stepping
        // down (or pausing) then would start every call muted. Only
        // adapt once media is actually flowing.
        const flowing = connection.iceConnectionState === "connected" || connection.iceConnectionState === "completed";
        if (flowing) {
          const decided = decideStep(state.step, state.goodStreak, { availableOutgoingBitrate, qualityLimitationReason, fractionLost, roundTripTime }, { capIndex: cap });
          state.step = decided.step;
          state.goodStreak = decided.goodStreak;
        }
        worstStep = Math.max(worstStep, state.step);
        if (state.step < PAUSED_STEP) allPaused = false;
        await applySenderParams(peerId);

        // Receiver-side protection for this peer's incoming video.
        const quality = receiverQuality({ fractionLost: inboundFractionLost, jitter, freezeDelta });
        state.poorStreak = quality === "poor" ? state.poorStreak + 1 : 0;
        setLinkQuality(current => (current[peerId] === quality ? current : { ...current, [peerId]: quality }));
        const peer = peersRef.current.find(item => item.peerId === peerId);
        const decision = receiverPauseDecision({
          quality,
          poorStreak: state.poorStreak,
          isActiveSpeaker: activeSpeakerRef.current === peerId,
          isSharing: Boolean(peer?.sharing),
          dataSaver: dataSaverRef.current,
        });
        if (decision !== state.lastQualitySent) {
          state.lastQualitySent = decision;
          send({ type: "quality", to: peerId, level: decision });
          setPeerPausedByReceiver(current => ({ ...current, [peerId]: decision === "pause" }));
        }
      } catch {
        // Stats are best-effort.
      }
    }
    setSelfVideoPausedWeak(allPaused);
    setSelfLinkQuality(worstStep >= 3 ? "poor" : worstStep >= 1 ? "fair" : "good");
  }, [applySenderParams, send]);

  useEffect(() => {
    const timer = window.setInterval(() => { void runAdaptiveTick(); }, 2000);
    return () => window.clearInterval(timer);
  }, [runAdaptiveTick]);

  // Pre-emptively cap quality on very slow links, and recover fast
  // when the network comes back.
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { effectiveType?: string; addEventListener?: (type: string, cb: () => void) => void; removeEventListener?: (type: string, cb: () => void) => void } }).connection;
    function applyNetworkCap() {
      const type = connection?.effectiveType;
      slowNetworkCapRef.current = type === "2g" || type === "slow-2g" ? 2 : type === "3g" ? 1 : 0;
    }
    applyNetworkCap();
    connection?.addEventListener?.("change", applyNetworkCap);
    function onOnline() {
      connectionsRef.current.forEach((pc, peerId) => {
        if (pc.iceConnectionState === "failed" || pc.iceConnectionState === "disconnected") {
          try { pc.restartIce(); } catch { /* older browser */ }
          void negotiate(peerId, pc);
        }
      });
    }
    window.addEventListener("online", onOnline);
    return () => {
      connection?.removeEventListener?.("change", applyNetworkCap);
      window.removeEventListener("online", onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendMediaState = useCallback(() => {
    send({
      type: "media-state",
      muted: mediaStateRef.current.muted,
      video_off: mediaStateRef.current.videoOff,
    });
  }, [send]);

  /** Drop the media connection but keep the peer in the participant list. */
  const closeConnection = useCallback((peerId: string) => {
    void flushRelayUsage(peerId);
    connectionsRef.current.get(peerId)?.close();
    connectionsRef.current.delete(peerId);
    pendingIceRef.current.delete(peerId);
    makingOfferRef.current.delete(peerId);
    negotiationNeededRef.current.delete(peerId);
    signalingChainsRef.current.delete(peerId);
    iceRestartsRef.current.delete(peerId);
    adaptiveRef.current.delete(peerId);
    receiverRequestsRef.current.delete(peerId);
    setLinkQuality(current => {
      if (!(peerId in current)) return current;
      const next = { ...current };
      delete next[peerId];
      return next;
    });
    setPeerPausedByReceiver(current => {
      if (!(peerId in current)) return current;
      const next = { ...current };
      delete next[peerId];
      return next;
    });
    setLinkStates(current => {
      if (!(peerId in current)) return current;
      const next = { ...current };
      delete next[peerId];
      return next;
    });
    setRemoteStreams((current) => {
      if (!(peerId in current)) return current;
      const next = { ...current };
      delete next[peerId];
      return next;
    });
  }, [flushRelayUsage]);

  const closePeer = useCallback((peerId: string) => {
    // Keep the tile for a beat so it can fade out instead of vanishing
    // and snapping the gallery layout, then drop the connection.
    setPeers((current) => current.map((peer) => peer.peerId === peerId ? { ...peer, leaving: true } : peer));
    window.setTimeout(() => {
      closeConnection(peerId);
      groupsRef.current.delete(peerId);
      setPeers((current) => current.filter((peer) => peer.peerId !== peerId));
    }, 320);
  }, [closeConnection]);

  /** Media flows only between peers in the same session or breakout room. */
  const sameGroup = useCallback((peerId: string) => (groupsRef.current.get(peerId) ?? 0) === selfGroupRef.current, []);

  const updateVideoSender = useCallback((connection: RTCPeerConnection) => {
    const stream = localStreamRef.current;
    const track = screenTrackRef.current ?? stream?.getVideoTracks()[0] ?? null;
    const sender = videoSenders.current.get(connection);
    if (sender) {
      if (sender.track !== track) void sender.replaceTrack(track);
    } else if (track) {
      videoSenders.current.set(connection, connection.addTrack(track, stream ?? new MediaStream([track])));
    }
  }, []);

  const addLocalTracks = useCallback((connection: RTCPeerConnection) => {
    const stream = localStreamRef.current;
    const track = stream?.getAudioTracks()[0] ?? null;
    const sender = audioSenders.current.get(connection);
    // One audio sender per connection: a new microphone track (unmuting
    // after joining without one) replaces the old track instead of adding
    // a second, silent audio line.
    if (sender) {
      if (track && sender.track !== track) void sender.replaceTrack(track);
    } else if (track && stream) {
      audioSenders.current.set(connection, connection.addTrack(track, stream));
    }
    updateVideoSender(connection);
  }, [updateVideoSender]);

  const negotiateRef = useRef<(peerId: string, connection: RTCPeerConnection) => Promise<void>>(async () => undefined);
  const relayAvailableRef = useRef(false);
  relayAvailableRef.current = relayAvailable;
  const closeConnectionRef = useRef<(peerId: string) => void>(() => undefined);
  const createConnectionRef = useRef<(peerId: string, relayOnly?: boolean) => RTCPeerConnection>(() => { throw new Error("not ready"); });
  const negotiate = useCallback(
    async (peerId: string, connection: RTCPeerConnection) => {
      // Only offer from a stable state; offering mid-negotiation is how
      // glare happens. If we cannot offer yet, remember that a
      // renegotiation is owed and send it once the state settles —
      // dropping the request here is what left late-arriving camera/mic
      // tracks stuck in a recvonly m-line (one-way media).
      if (connection.signalingState !== "stable" || makingOfferRef.current.has(peerId)) {
        negotiationNeededRef.current.add(peerId);
        return;
      }
      makingOfferRef.current.add(peerId);
      try {
        await connection.setLocalDescription(await connection.createOffer());
        send({ type: "offer", to: peerId, sdp: connection.localDescription });
      } catch {
        // The connection closed or the remote offer won; if our tracks
        // still differ from what was negotiated, the state-change retry
        // below offers again.
        negotiationNeededRef.current.add(peerId);
      } finally {
        makingOfferRef.current.delete(peerId);
        if (
          negotiationNeededRef.current.has(peerId) &&
          connection.signalingState === "stable" &&
          connectionsRef.current.get(peerId) === connection
        ) {
          negotiationNeededRef.current.delete(peerId);
          void negotiateRef.current(peerId, connection);
        }
      }
    },
    [send],
  );
  negotiateRef.current = negotiate;

  /** Run one offer/answer step after earlier steps for the same peer. */
  const enqueueSignaling = useCallback((peerId: string, task: () => Promise<void>) => {
    const previous = signalingChainsRef.current.get(peerId) ?? Promise.resolve();
    const next = previous.then(task, task);
    signalingChainsRef.current.set(peerId, next);
    void next.finally(() => {
      if (signalingChainsRef.current.get(peerId) === next) {
        signalingChainsRef.current.delete(peerId);
      }
    });
  }, []);

  /** Which tracks each sender carries, per kind, for change detection. */
  const senderTrackIds = useCallback((connection: RTCPeerConnection) => {
    const ids: Record<string, string> = {};
    for (const transceiver of connection.getTransceivers()) {
      const kind = transceiver.sender.track?.kind ?? transceiver.receiver.track?.kind ?? "?";
      ids[kind] = transceiver.sender.track?.id ?? "";
    }
    return ids;
  }, []);

  const createConnection = useCallback(
    (peerId: string, relayOnly = false): RTCPeerConnection => {
      const existing = connectionsRef.current.get(peerId);
      if (existing) return existing;

      const connection = new RTCPeerConnection({
        iceServers,
        // Last-resort retry: force media through the TURN relay when
        // direct paths keep failing on a hostile network.
        ...(relayOnly ? { iceTransportPolicy: "relay" as RTCIceTransportPolicy } : {}),
      });
      connectionsRef.current.set(peerId, connection);
      setLinkStates(current => ({ ...current, [peerId]: "connecting" }));

      connection.onconnectionstatechange = () => {
        if (connectionsRef.current.get(peerId) !== connection) return;
        const state = connection.connectionState;
        if (state === "connected") {
          iceRestartsRef.current.delete(peerId);
          setLinkStates(current => ({ ...current, [peerId]: "connected" }));
        } else if (state === "failed") {
          // One side restarts ICE (the same side that would offer), at most
          // twice; after that the tile says the network blocked the call.
          const restarts = iceRestartsRef.current.get(peerId) ?? 0;
          if (restarts < 2 && (selfPeerIdRef.current ?? "") < peerId) {
            iceRestartsRef.current.set(peerId, restarts + 1);
            connection.restartIce();
            void negotiateRef.current(peerId, connection);
          } else if (restarts === 2 && relayAvailableRef.current && (selfPeerIdRef.current ?? "") < peerId) {
            // Direct paths keep failing: rebuild once, relay-only.
            iceRestartsRef.current.set(peerId, restarts + 1);
            closeConnectionRef.current(peerId);
            const relayed = createConnectionRef.current(peerId, true);
            void negotiateRef.current(peerId, relayed);
          } else if (restarts >= 2 || (selfPeerIdRef.current ?? "") > peerId) {
            setLinkStates(current => ({ ...current, [peerId]: "failed" }));
          }
        }
      };

      // A "disconnected" ICE state often recovers on its own, but on
      // weak networks waiting for the full failure timeout wastes
      // half a minute: restart after 3 seconds instead.
      let disconnectTimer: number | undefined;
      connection.oniceconnectionstatechange = () => {
        if (connectionsRef.current.get(peerId) !== connection) return;
        if (connection.iceConnectionState === "disconnected") {
          window.clearTimeout(disconnectTimer);
          disconnectTimer = window.setTimeout(() => {
            if (connectionsRef.current.get(peerId) !== connection) return;
            if (connection.iceConnectionState !== "disconnected" && connection.iceConnectionState !== "failed") return;
            if ((selfPeerIdRef.current ?? "") < peerId) {
              try { connection.restartIce(); } catch { /* older browser */ }
              void negotiateRef.current(peerId, connection);
            }
          }, 3000);
        } else {
          window.clearTimeout(disconnectTimer);
        }
      };

      connection.onicecandidate = (event) => {
        if (event.candidate) {
          send({ type: "ice-candidate", to: peerId, candidate: event.candidate.toJSON() });
        }
      };
      connection.ontrack = (event) => {
        setRemoteStreams(current => {
          const tracks = current[peerId]?.getTracks() ?? [];
          if (tracks.some(track => track.id === event.track.id)) return current;
          return { ...current, [peerId]: new MediaStream([...tracks, event.track]) };
        });
      };
      // The browser knows when the negotiated SDP no longer matches our
      // senders — including when addTrack reuses a recvonly transceiver
      // created by the remote offer and flips it to sendrecv. Listening
      // here (instead of only counting senders) is what makes a camera
      // granted after the first answer still reach the other side.
      connection.onnegotiationneeded = () => {
        void negotiateRef.current(peerId, connection);
      };
      connection.onsignalingstatechange = () => {
        if (
          connection.signalingState === "stable" &&
          negotiationNeededRef.current.has(peerId) &&
          connectionsRef.current.get(peerId) === connection
        ) {
          negotiationNeededRef.current.delete(peerId);
          void negotiateRef.current(peerId, connection);
        }
      };
      addLocalTracks(connection);
      return connection;
    },
    [addLocalTracks, send],
  );
  createConnectionRef.current = createConnection;
  closeConnectionRef.current = closeConnection;
  peersRef.current = peers;

  const flushPendingIce = useCallback(async (peerId: string, connection: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(peerId) ?? [];
    pendingIceRef.current.delete(peerId);
    for (const candidate of queued) {
      try {
        await connection.addIceCandidate(candidate);
      } catch {
        // A stale candidate from a previous connection attempt is harmless.
      }
    }
  }, []);

  useEffect(() => {
    if (!options.enabled || !options.code) return;
    intentionalCloseRef.current = false;
    let cancelled = false;

    function applyRoomState(message: Record<string, unknown>) {
      if (message.permissions) {
        setPermissions({ ...DEFAULT_PERMISSIONS, ...(message.permissions as Partial<MeetingPermissions>) });
      }
      setRoomPolicies({
        chatWith: message.chat_with === "host_only" ? "host_only" : "everyone",
        reactionsEnabled: message.reactions_enabled !== false,
        reactionsAllowed: Array.isArray(message.reactions_allowed) ? (message.reactions_allowed as string[]) : [],
        breakoutEnabled: message.breakout_enabled !== false,
        aiQuestionsWho: message.ai_questions_who === "host_only" ? "host_only" : "everyone",
        aiSummaryShare:
          message.ai_summary_share === "host_only" || message.ai_summary_share === "hosts"
            ? (message.ai_summary_share as "host_only" | "hosts")
            : "everyone",
        feedbackEnabled: message.feedback_enabled !== false,
        aiParticipantsCanRequest: message.ai_participants_can_request !== false,
      });
      setBreakoutRooms((message.breakouts as string[]) ?? []);
      if (message.breakout_options) {
        setBreakoutOptions(current => ({ ...current, ...(message.breakout_options as typeof current) }));
      }
      setSelfAssignedGroup((message.assigned_group as number | null) ?? null);
      setBreakoutClosingEndsAt(message.breakout_closing_ends_at ? (message.breakout_closing_ends_at as number) * 1000 : null);
      callbacksRef.current.onWhiteboardReset?.((message.whiteboard as WhiteboardStroke[]) ?? []);
      const openBy = (message.whiteboard_open_by as string | null | undefined) ?? null;
      setWhiteboardOpenBy(openBy);
      if (openBy) callbacksRef.current.onWhiteboardShare?.(true, "", openBy === selfPeerIdRef.current);
    }

    function handleMessage(raw: MessageEvent) {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(raw.data as string) as Record<string, unknown>;
      } catch {
        return;
      }
      // A malformed frame must never throw inside the handler and kill
      // presence for the rest of the meeting.
      if (!message || typeof message.type !== "string") return;
      if (message.type === "welcome" && !Array.isArray(message.participants)) return;
      if (message.type === "admitted" && message.participants !== undefined && !Array.isArray(message.participants)) return;
      if (message.type === "peer-joined" && !(message.peer as ServerPeer | undefined)?.peer_id) return;
      const callbacks = callbacksRef.current;

      switch (message.type) {
        case "welcome": {
          reconnectAttemptsRef.current = 0;
          setReconnectFailed(false);
          setConnected(true);
          setSelfPeerId(message.peer_id as string);
          setSelfHandRaised(Boolean(message.hand_raised));
          setSelfHandOrder((message.hand_order as number | null) ?? null);
          setSelfFeedback((message.feedback as string | null) ?? null);
          setSelfRole(message.role as "host" | "participant");
          setSelfAdmission(message.admission as "admitted" | "waiting");
          setWaitingRoomState(Boolean(message.waiting_room));
          setLocked(Boolean(message.locked));
          setChatEnabledState(Boolean(message.chat_enabled));
          selfPeerIdRef.current = message.peer_id as string;
          setSelfOwner(Boolean(message.owner));
          selfGroupRef.current = 0;
          setSelfGroup(0);
          applyRoomState(message);
          const existing = (message.participants as ServerPeer[]).map(toRoomPeer);
          knownPeersRef.current = new Set(existing.map(peer => peer.peerId));
          groupsRef.current = new Map(existing.map(peer => [peer.peerId, peer.group]));
          setPeers(existing);
          setWaitingPeers(((message.waiting as ServerPeer[]) ?? []).map(toRoomPeer));
          // Existing peers offer to us (glare rule); just prepare a
          // connection for each so their offer has somewhere to land.
          existing.filter(peer => sameGroup(peer.peerId)).forEach((peer) => createConnection(peer.peerId));
          sendMediaState();
          break;
        }
        case "peer-joined": {
          const peer = toRoomPeer(message.peer as ServerPeer);
          if (!knownPeersRef.current.has(peer.peerId) && peer.peerId !== selfPeerIdRef.current) {
            callbacksRef.current.onPeerJoined?.(peer.displayName);
          }
          knownPeersRef.current.add(peer.peerId);
          setWaitingPeers(current => current.filter(item => item.peerId !== peer.peerId));
          setPeers((current) =>
            current.some((p) => p.peerId === peer.peerId) ? current : [...current, peer],
          );
          groupsRef.current.set(peer.peerId, peer.group);
          // We were here first, so we offer to the newcomer (newcomers
          // always start in the main session).
          if (sameGroup(peer.peerId)) {
            const connection = createConnection(peer.peerId);
            void negotiate(peer.peerId, connection);
          }
          break;
        }
        case "peer-waiting": {
          const peer = toRoomPeer(message.peer as ServerPeer);
          setWaitingPeers(current => current.some(item => item.peerId === peer.peerId) ? current : [...current, peer]);
          callbacks.onPeerWaiting?.(peer.displayName);
          break;
        }
        case "waiting-list":
          setWaitingPeers(((message.waiting as ServerPeer[]) ?? []).map(toRoomPeer));
          break;
        case "whiteboard-share": {
          const enabled = Boolean(message.enabled);
          setWhiteboardOpenBy(enabled ? (message.peer_id as string) : null);
          callbacks.onWhiteboardShare?.(enabled, message.display_name as string, message.peer_id === selfPeerIdRef.current);
          break;
        }
        case "admitted": {
          setSelfAdmission("admitted");
          callbacks.onAdmitted?.();
          applyRoomState(message);
          const existing = ((message.participants as ServerPeer[]) ?? []).map(toRoomPeer);
          knownPeersRef.current = new Set(existing.map(peer => peer.peerId));
          groupsRef.current = new Map(existing.map(peer => [peer.peerId, peer.group]));
          setPeers(existing);
          existing.filter(peer => sameGroup(peer.peerId)).forEach(peer => createConnection(peer.peerId));
          break;
        }
        case "waiting-room-changed":
          setWaitingRoomState(Boolean(message.enabled));
          break;
        case "meeting-locked":
          setLocked(Boolean(message.locked));
          break;
        case "chat-enabled":
          setChatEnabledState(Boolean(message.enabled));
          break;
        case "hand-raised": {
          const raised = Boolean(message.raised);
          const order = (message.hand_order as number | null) ?? null;
          if (message.peer_id === selfPeerIdRef.current) {
            setSelfHandRaised(raised);
            setSelfHandOrder(order);
          } else {
            setPeers(current => current.map(peer => peer.peerId === message.peer_id ? { ...peer, handRaised: raised, handOrder: order } : peer));
          }
          callbacks.onHandRaised?.(message.peer_id as string, raised, (message.display_name as string) ?? "");
          break;
        }
        case "hand-lowered":
          setSelfHandRaised(false);
          setSelfHandOrder(null);
          callbacks.onHandLowered?.(message.from_name as string);
          break;
        case "feedback": {
          const feedback = (message.feedback as string | null) ?? null;
          if (message.peer_id === selfPeerIdRef.current) setSelfFeedback(feedback);
          else setPeers(current => current.map(peer => peer.peerId === message.peer_id ? { ...peer, feedback } : peer));
          break;
        }
        case "feedback-cleared":
          setSelfHandRaised(false);
          setSelfHandOrder(null);
          setSelfFeedback(null);
          setPeers(current => current.map(peer => ({ ...peer, handRaised: false, handOrder: null, feedback: null, reaction: null })));
          callbacks.onFeedbackCleared?.();
          break;
        case "ask-unmute":
          callbacks.onAskUnmute?.(message.from_name as string);
          break;
        case "ping":
          send({ type: "pong" });
          break;
        case "quality": {
          // A receiver is struggling: honour their pause/low request
          // on the sender feeding them.
          receiverRequestsRef.current.set(message.from as string, message.level as "ok" | "low" | "pause");
          void applySenderParams(message.from as string);
          break;
        }
        case "idle-warning":
          callbacks.onIdleWarning?.(message.seconds as number, (message.ends_at as number) * 1000);
          break;
        case "idle-cancelled":
          callbacks.onIdleCancelled?.();
          break;
        case "single-warning":
          callbacks.onSingleWarning?.((message.ends_at as number) * 1000);
          break;
        case "single-cancelled":
          callbacks.onSingleCancelled?.();
          break;
        case "max-warning":
          callbacks.onMaxWarning?.((message.ends_at as number) * 1000);
          break;
        case "reaction":
          setPeers(current => current.map(peer => peer.peerId === message.peer_id ? { ...peer, reaction: message.emoji as string } : peer));
          callbacks.onReaction?.(message.display_name as string, message.emoji as string);
          callbacks.onReactionShown?.(message.peer_id as string, message.emoji as string);
          break;
        case "peer-left":
        case "participant-removed": {
          const leftId = message.peer_id as string;
          const leftPeer = peersRef.current.find(peer => peer.peerId === leftId);
          if (leftPeer && knownPeersRef.current.has(leftId)) {
            callbacksRef.current.onPeerLeft?.(leftPeer.displayName, message.type === "participant-removed");
          }
          knownPeersRef.current.delete(leftId);
          closePeer(leftId);
          setWaitingPeers(current => current.filter(peer => peer.peerId !== leftId));
          break;
        }
        case "offer": {
          const from = message.from as string;
          if (!sameGroup(from)) break;
          const connection = createConnection(from);
          // "Perfect negotiation": if both sides renegotiate at once (for
          // example both granted camera access late), the polite peer
          // yields to the other's offer and the impolite peer ignores it.
          const collision = makingOfferRef.current.has(from) || connection.signalingState !== "stable";
          const polite = (selfPeerIdRef.current ?? "") > from;
          if (collision && !polite) break;
          enqueueSignaling(from, async () => {
            try {
              // Polite peer with our own offer in flight: roll it back
              // explicitly so the remote offer can land, then re-offer
              // afterwards if our tracks still need negotiating.
              if (collision && connection.signalingState === "have-local-offer") {
                await connection.setLocalDescription({ type: "rollback" });
              }
              await connection.setRemoteDescription(message.sdp as RTCSessionDescriptionInit);
              addLocalTracks(connection);
              await flushPendingIce(from, connection);
              await connection.setLocalDescription(await connection.createAnswer());
              send({ type: "answer", to: from, sdp: connection.localDescription });
              if (negotiationNeededRef.current.has(from)) {
                negotiationNeededRef.current.delete(from);
                void negotiate(from, connection);
              }
            } catch {
              // A stale offer for a connection that was replaced.
            }
          });
          break;
        }
        case "answer": {
          const from = message.from as string;
          const connection = connectionsRef.current.get(from);
          if (connection) {
            enqueueSignaling(from, async () => {
              try {
                if (connection.signalingState !== "have-local-offer") return;
                await connection.setRemoteDescription(message.sdp as RTCSessionDescriptionInit);
                await flushPendingIce(from, connection);
                if (negotiationNeededRef.current.has(from)) {
                  negotiationNeededRef.current.delete(from);
                  void negotiate(from, connection);
                }
              } catch {
                // Late answer after a rollback; the next offer settles it.
              }
            });
          }
          break;
        }
        case "ice-candidate": {
          const from = message.from as string;
          const candidate = message.candidate as RTCIceCandidateInit;
          const connection = connectionsRef.current.get(from);
          // Candidates can arrive before the offer/answer that makes them
          // usable; queue them instead of dropping them.
          if (!connection || !connection.remoteDescription) {
            const queued = pendingIceRef.current.get(from) ?? [];
            queued.push(candidate);
            pendingIceRef.current.set(from, queued);
          } else {
            void connection.addIceCandidate(candidate).catch(() => undefined);
          }
          break;
        }
        case "chat":
          callbacks.onChat({
            id: message.id as string,
            sender: message.sender_name as string,
            text: message.text as string,
            sentAt: message.sent_at as string,
            audience: message.audience === "host" ? "host" : undefined,
          });
          break;
        case "ai-requested":
          callbacks.onAiRequested?.(message.display_name as string);
          break;
        case "ai-request-sent":
          callbacks.onAiRequestSent?.();
          break;
        case "media-state":
          setPeers((current) =>
            current.map((peer) =>
              peer.peerId === message.peer_id
                ? { ...peer, muted: message.muted as boolean, videoOff: message.video_off as boolean }
                : peer,
            ),
          );
          break;
        case "mute-all":
          callbacks.onMuteAll(message.from_name as string);
          break;
        case "removed":
          // Do not reconnect after removal; the page shows why and leaves.
          intentionalCloseRef.current = true;
          callbacks.onRemoved(message.message as string);
          break;
        case "meeting-ended":
          intentionalCloseRef.current = true;
          callbacks.onMeetingEnded((message.reason as string) || "host-ended");
          break;
        case "error":
          callbacks.onError(message.message as string, message.code as string | undefined);
          break;
        case "caption":
          callbacks.onCaption?.(message.peer_id as string, message.display_name as string, message.text as string, Boolean(message.final));
          break;
        case "whiteboard-stroke":
          callbacks.onWhiteboardStroke?.(message.stroke as WhiteboardStroke);
          break;
        case "whiteboard-clear":
          callbacks.onWhiteboardReset?.([]);
          break;
        case "permissions":
          setPermissions({ ...DEFAULT_PERMISSIONS, ...(message.permissions as Partial<MeetingPermissions>) });
          break;
        case "peer-renamed": {
          const name = message.display_name as string;
          if (message.peer_id === selfPeerIdRef.current) callbacks.onRenamed?.(name);
          setPeers(current => current.map(peer => peer.peerId === message.peer_id ? { ...peer, displayName: name } : peer));
          break;
        }
        case "share-state":
          setPeers(current => current.map(peer => peer.peerId === message.peer_id ? { ...peer, sharing: Boolean(message.enabled) } : peer));
          break;
        case "share-denied":
        case "stop-share":
          callbacks.onShareStopped?.(message.message as string);
          break;
        case "force-mute":
          callbacks.onForceMute?.(message.message as string);
          break;
        case "force-video-off":
          callbacks.onForceVideoOff?.(message.message as string);
          break;
        case "ask-start-video":
          callbacks.onAskStartVideo?.(message.from_name as string);
          break;
        case "role-changed":
          if (message.peer_id === selfPeerIdRef.current) {
            setSelfRole(message.role as "host" | "participant");
            if (message.role !== "host") setWaitingPeers([]);
          }
          setPeers(current => current.map(peer => peer.peerId === message.peer_id ? { ...peer, role: message.role as "host" | "participant" } : peer));
          break;
        case "breakout-message":
          callbacks.onBreakoutMessage?.(message.from_name as string, message.text as string);
          break;
        case "passcode-rotated":
          callbacks.onPasscodeRotated?.(
            message.passcode as string,
            message.numeric_passcode as string,
            message.invite_pwd as string,
          );
          break;
        case "breakout-closing":
          setBreakoutClosingEndsAt((message.ends_at as number) * 1000);
          break;
        case "breakouts": {
          const rooms = (message.rooms as string[]) ?? [];
          const groups = (message.groups as Record<string, number>) ?? {};
          const assigned = (message.assigned as Record<string, number | null>) ?? {};
          setBreakoutRooms(rooms);
          if (message.options) {
            setBreakoutOptions(current => ({ ...current, ...(message.options as typeof current) }));
          }
          setSelfAssignedGroup(assigned[selfPeerIdRef.current ?? ""] ?? null);
          setBreakoutClosingEndsAt(message.closing_ends_at ? (message.closing_ends_at as number) * 1000 : null);
          const previousGroup = selfGroupRef.current;
          const nextGroup = groups[selfPeerIdRef.current ?? ""] ?? 0;
          selfGroupRef.current = nextGroup;
          setSelfGroup(nextGroup);
          Object.entries(groups).forEach(([peerId, group]) => groupsRef.current.set(peerId, group));
          setPeers(current => current.map(peer => ({ ...peer, group: groups[peer.peerId] ?? 0, assignedGroup: assigned[peer.peerId] ?? null })));
          // Rewire the mesh: drop media to peers now elsewhere, connect to
          // peers newly in our room. The lower peer id offers, so exactly
          // one side starts each new connection.
          groupsRef.current.forEach((group, peerId) => {
            if (peerId === selfPeerIdRef.current) return;
            if (group !== nextGroup) {
              closeConnection(peerId);
            } else if (!connectionsRef.current.has(peerId) && (selfPeerIdRef.current ?? "") < peerId) {
              const connection = createConnection(peerId);
              void negotiate(peerId, connection);
            }
          });
          if (previousGroup !== nextGroup) {
            callbacks.onBreakoutMoved?.(nextGroup, nextGroup === 0 ? "Main session" : rooms[nextGroup - 1] ?? `Room ${nextGroup}`);
          }
          break;
        }
        default:
          break;
      }
    }

    async function connect() {
      // Mint a 60-second WS ticket so the session token never appears
      // in a URL (and therefore never in proxy logs). If the ticket
      // call fails, fall back to the cookie on the handshake.
      let ticket: string | undefined;
      try {
        ticket = (await api.wsTicket()).ticket;
      } catch {
        ticket = undefined;
      }
      if (cancelled) return;
      const socket = new WebSocket(
        meetingSocketUrl(options.code, options.displayName, ticket),
      );
      socketRef.current = socket;
      socket.onmessage = handleMessage;
      socket.onclose = (event) => {
        setConnected(false);
        // Terminal close codes: reconnecting cannot succeed, and the
        // page should say what happened instead of retrying silently.
        if (event.code === 4409) {
          intentionalCloseRef.current = true;
          callbacksRef.current.onMeetingEnded("host-ended");
        } else if (event.code === 4410) {
          intentionalCloseRef.current = true;
          callbacksRef.current.onRemoved("You were removed from the meeting by the host.");
        } else if (event.code === 4412) {
          intentionalCloseRef.current = true;
          callbacksRef.current.onLocked?.();
        }
        // Presence will be rebuilt from the welcome message on reconnect,
        // so stale peer connections must not survive a dropped socket.
        connectionsRef.current.forEach((connection) => connection.close());
        connectionsRef.current.clear();
        pendingIceRef.current.clear();
        setPeers([]);
        setRemoteStreams({});
        if (cancelled || intentionalCloseRef.current) return;
        // Basic reconnect with backoff. A new peer_id is issued on
        // reconnect and existing peers offer again, so video recovers
        // without the user rejoining manually.
        if (reconnectAttemptsRef.current < 5) {
          reconnectAttemptsRef.current += 1;
          reconnectTimerRef.current = window.setTimeout(
            connect,
            1000 * reconnectAttemptsRef.current,
          );
        } else {
          // Out of automatic retries: surface a manual Reconnect
          // action instead of sitting on "Connecting…" forever.
          setReconnectFailed(true);
        }
      };
    }

    connectRef.current = () => { void connect(); };
    // Fetch TURN credentials first; fall back to STUN if that fails so
    // the meeting still works on networks that allow direct connections.
    api.iceServers()
      .then(result => {
        if (result.ice_servers?.length) iceServers = [...result.ice_servers, ...STATIC_ICE_SERVERS.filter(server => !String(server.urls).startsWith("stun:"))];
        setRelayAvailable(Boolean(result.relay) || STATIC_ICE_SERVERS.length > 2);
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) connect(); });
    const connections = connectionsRef.current;
    return () => {
      cancelled = true;
      intentionalCloseRef.current = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      socketRef.current?.close();
      connections.forEach((connection) => connection.close());
      connections.clear();
    };
    // displayName is read once at connect time; changing it mid-meeting
    // must not reconnect the socket.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.enabled, options.code, createConnection, closePeer, closeConnection, sameGroup, negotiate, enqueueSignaling, send, sendMediaState, addLocalTracks, flushPendingIce]);

  // Camera/mic may arrive after peers connected (permission prompt). Add
  // the tracks then and renegotiate so remote tiles get real video.
  // Change detection compares the track on each sender, not the sender
  // count: addTrack reuses a recvonly transceiver from the remote offer
  // without adding a sender, and counting senders missed exactly that
  // case, leaving the guest's media negotiated as recvonly.
  useEffect(() => {
    if (!options.localStream) return;
    connectionsRef.current.forEach((connection, peerId) => {
      const before = senderTrackIds(connection);
      addLocalTracks(connection);
      const after = senderTrackIds(connection);
      const changed = Object.keys({ ...before, ...after }).some(kind => before[kind] !== after[kind]);
      if (changed) {
        void negotiate(peerId, connection);
      }
    });
  }, [options.localStream, addLocalTracks, negotiate, senderTrackIds]);

  useEffect(() => {
    sendMediaState();
  }, [options.muted, options.videoOff, sendMediaState]);

  const retryReconnect = useCallback(() => {
    reconnectAttemptsRef.current = 0;
    setReconnectFailed(false);
    connectRef.current?.();
  }, []);

  const sendChat = useCallback(
    (text: string): boolean => (chatEnabled ? send({ type: "chat", text }) : false),
    [chatEnabled, send],
  );
  // Host actions update this tab at once: the server broadcasts the change
  // to everyone else but not back to the host who made it.
  const muteAll = useCallback(() => {
    send({ type: "mute-all" });
    setPeers(current => current.map(peer => ({ ...peer, muted: true })));
  }, [send]);
  const setWaitingRoom = useCallback((enabled: boolean) => { setWaitingRoomState(enabled); send({ type: "waiting-room", enabled }); }, [send]);
  const setMeetingLocked = useCallback((enabled: boolean) => { setLocked(enabled); send({ type: "lock-meeting", enabled }); }, [send]);
  const setChatPermission = useCallback((enabled: boolean) => { setChatEnabledState(enabled); send({ type: "chat-permission", enabled }); }, [send]);
  const admitParticipant = useCallback((peerId: string) => send({ type: "admit-participant", peer_id: peerId }), [send]);
  const raiseHand = useCallback((raised: boolean) => {
    setSelfHandRaised(raised);
    if (!raised) setSelfHandOrder(null);
    send({ type: "raise-hand", raised });
  }, [send]);
  const lowerHand = useCallback((peerId: string) => send({ type: "lower-hand", peer_id: peerId }), [send]);
  const clearFeedback = useCallback(() => send({ type: "clear-feedback" }), [send]);
  const sendFeedback = useCallback((feedback: string | null) => {
    setSelfFeedback(feedback);
    send({ type: "feedback", feedback });
  }, [send]);
  const askUnmute = useCallback((peerId: string) => send({ type: "ask-unmute", peer_id: peerId }), [send]);
  const sendReaction = useCallback((emoji: string) => send({ type: "reaction", emoji }), [send]);
  const removeWaitingPeer = useCallback((peerId: string) => setWaitingPeers(current => current.filter(peer => peer.peerId !== peerId)), []);
  const removeParticipant = useCallback(
    (peerId: string) => { send({ type: "remove-participant", peer_id: peerId }); removeWaitingPeer(peerId); },
    [send, removeWaitingPeer],
  );

  const sendCaption = useCallback((text: string, final: boolean) => send({ type: "caption", text: text.slice(0, 500), final }), [send]);
  const sendStroke = useCallback((stroke: WhiteboardStroke) => send({ type: "whiteboard-stroke", stroke }), [send]);
  const clearWhiteboard = useCallback(() => send({ type: "whiteboard-clear" }), [send]);
  const rename = useCallback((name: string, peerId?: string) => send({ type: "rename", name, ...(peerId ? { peer_id: peerId } : {}) }), [send]);
  const setShareState = useCallback((enabled: boolean) => {
    selfSharingRef.current = enabled;
    send({ type: "share-state", enabled });
  }, [send]);
  const muteParticipant = useCallback((peerId: string) => {
    send({ type: "mute-participant", peer_id: peerId });
    setPeers(current => current.map(peer => peer.peerId === peerId ? { ...peer, muted: true } : peer));
  }, [send]);
  const askStartVideo = useCallback((peerId: string) => send({ type: "ask-start-video", peer_id: peerId }), [send]);
  const makeHost = useCallback((peerId: string) => {
    send({ type: "make-host", peer_id: peerId });
    setPeers(current => current.map(peer => peer.peerId === peerId ? { ...peer, role: "host" } : peer));
  }, [send]);
  const revokeHost = useCallback((peerId: string) => {
    send({ type: "revoke-host", peer_id: peerId });
    setPeers(current => current.map(peer => peer.peerId === peerId ? { ...peer, role: "participant" } : peer));
  }, [send]);
  const shareWhiteboard = useCallback((enabled: boolean) => send({ type: "whiteboard-share", enabled }), [send]);
  const updatePermissions = useCallback((next: Partial<MeetingPermissions>) => {
    setPermissions(current => ({ ...current, ...next }));
    send({ type: "permissions", permissions: next });
  }, [send]);
  const openBreakouts = useCallback((rooms: string[], assignments: Record<string, number>, options?: { auto_move: boolean; allow_return: boolean; allow_choose: boolean; auto_return: boolean }) => send({ type: "breakout-open", rooms, assignments, options }), [send]);
  const assignBreakout = useCallback((peerId: string, group: number) => send({ type: "breakout-assign", peer_id: peerId, group }), [send]);
  const closeBreakouts = useCallback(() => send({ type: "breakout-close" }), [send]);
  const broadcastToBreakouts = useCallback((text: string) => send({ type: "breakout-broadcast", text }), [send]);
  const joinBreakout = useCallback((group: number) => send({ type: "breakout-join", group }), [send]);

  /** Swap the outgoing video track between camera and screen share. */
  const setScreenTrack = useCallback(
    (track: MediaStreamTrack | null) => {
      screenTrackRef.current = track;
      connectionsRef.current.forEach((connection, peerId) => {
        const before = senderTrackIds(connection);
        updateVideoSender(connection);
        const after = senderTrackIds(connection);
        // replaceTrack on an already-negotiated sender needs no new
        // offer; a sender that gained a track it never had does.
        if (before.video !== after.video && !before.video) void negotiate(peerId, connection);
      });
    },
    [negotiate, updateVideoSender, senderTrackIds],
  );

  return {
    connected,
    selfPeerId,
    selfRole,
    selfAdmission,
    peers,
    waitingPeers,
    waitingRoom,
    locked,
    chatEnabled,
    remoteStreams,
    sendChat,
    muteAll,
    setWaitingRoom,
    setMeetingLocked,
    setChatPermission,
    admitParticipant,
    raiseHand,
    lowerHand,
    clearFeedback,
    sendFeedback,
    askUnmute,
    setSpeaking,
    setActiveSpeaker,
    extendIdle,
    requestAi,
    roomPolicies,
    dataSaver,
    setDataSaver,
    linkQuality,
    selfLinkQuality,
    selfVideoPausedWeak,
    peerPausedByReceiver,
    selfHandRaised,
    selfHandOrder,
    selfFeedback,
    sendReaction,
    removeParticipant,
    setScreenTrack,
    permissions,
    breakoutRooms,
    selfGroup,
    sendCaption,
    sendStroke,
    clearWhiteboard,
    rename,
    setShareState,
    muteParticipant,
    askStartVideo,
    makeHost,
    revokeHost,
    selfOwner,
    whiteboardOpenBy,
    shareWhiteboard,
    linkStates,
    relayAvailable,
    reconnectFailed,
    retryReconnect,
    updatePermissions,
    openBreakouts,
    assignBreakout,
    breakoutOptions,
    selfAssignedGroup,
    breakoutClosingEndsAt,
    closeBreakouts,
    broadcastToBreakouts,
    joinBreakout,
    // Mesh renders straight from remoteStreams (one video track per
    // peer); the SFU engine overrides these with attach-based video.
    remoteShareStreams: {} as Record<string, MediaStream>,
    trackVersion: {} as Record<string, number>,
    attachVideo: null as
      | ((peerId: string, kind: "camera" | "screen", element: HTMLVideoElement) => (() => void) | undefined)
      | null,
  };
}
