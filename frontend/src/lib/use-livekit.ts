"use client";

/**
 * LiveKit SFU media engine + WebSocket app plane for one meeting room.
 *
 * Media runs through a LiveKit selective forwarding unit: each
 * participant publishes once and subscribes to the others, with
 * simulcast, adaptive stream and dynacast handling quality, so a
 * meeting scales to many participants instead of costing one uplink
 * copy per peer as the mesh fallback does. The FastAPI WebSocket
 * remains the app plane (presence, chat, reactions, hand queue,
 * whiteboard, permissions, waiting room, breakout state); the SFU
 * carries only audio, video and screen share.
 *
 * Admission is decided by the app plane: the client connects to
 * the SFU only after the WebSocket says this participant is
 * admitted, and the backend mints the room token only then.
 * Breakout rooms are separate SFU rooms (meeting code + "-b" +
 * group); moving rooms reconnects with a fresh token.
 *
 * This hook exposes the same API as the mesh engine
 * (use-webrtc.ts); use-room.ts picks the engine by environment.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, meetingSocketUrl } from "./api";
import {
  ConnectionState,
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  VideoQuality,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from "livekit-client";
import type { LinkQuality } from "./adaptive";
import { peerIdFromMetadata, qualityToLinkQuality, sfuFailureAction } from "./livekit-mapping";
import type { ChatMessage, MeetingPermissions, RoomPeer, WhiteboardStroke } from "./types";
import type { UseWebRtcOptions } from "./use-webrtc";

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

export function useLivekit(options: UseWebRtcOptions) {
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
  // Peer ids already announced, so join toasts fire once per arrival.
  const knownPeersRef = useRef<Set<string>>(new Set());
  const selfGroupRef = useRef(0);
  const groupsRef = useRef<Map<string, number>>(new Map());
  const socketRef = useRef<WebSocket | null>(null);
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

  useEffect(() => {
    function markInteracted() { interactedRef.current = true; }
    window.addEventListener("pointerdown", markInteracted);
    window.addEventListener("keydown", markInteracted);
    const heartbeat = window.setInterval(() => {
      send({ type: "activity", interacted: interactedRef.current, speaking: speakingRef.current });
      interactedRef.current = false;
    }, 30000);
    return () => {
      window.removeEventListener("pointerdown", markInteracted);
      window.removeEventListener("keydown", markInteracted);
      window.clearInterval(heartbeat);
    };
  }, [send]);

  // ---- SFU media core ----------------------------------------------
  // Media runs through LiveKit: publish once, subscribe to others,
  // simulcast + adaptive stream + dynacast handle quality. The
  // WebSocket above stays the app plane; this section only moves
  // audio/video/screen tracks between the SFU and the tile model
  // (one persistent MediaStream per peer, keyed by WS peer id).
  const roomRef = useRef<Room | null>(null);
  const sfuConnectingRef = useRef(false);
  const sfuReconnectAttemptsRef = useRef(0);
  const sfuReconnectTimerRef = useRef<number | null>(null);
  const streamsRef = useRef<Map<string, MediaStream>>(new Map());
  // Screen share gets its OWN stream per peer: a <video> element with
  // two video tracks renders the first one, so mixing camera + screen
  // in one stream showed the (often black) camera track on the share
  // tile. Tiles attach the right track explicitly via attachVideo.
  const shareStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const [remoteShareStreams, setRemoteShareStreams] = useState<Record<string, MediaStream>>({});
  const [trackVersion, setTrackVersion] = useState<Record<string, number>>({});
  const remoteTracksRef = useRef<Map<string, { camera?: RemoteTrack; screen?: RemoteTrack; mic?: RemoteTrack; screenAudio?: RemoteTrack }>>(new Map());
  const peerByIdentityRef = useRef<Map<string, string>>(new Map());
  const iceServersRef = useRef<RTCIceServer[]>(STATIC_ICE_SERVERS);
  const codeRef = useRef(options.code);
  codeRef.current = options.code;
  const peersRef = useRef<RoomPeer[]>([]);
  peersRef.current = peers;
  const waitingPeersRef = useRef<RoomPeer[]>([]);
  waitingPeersRef.current = waitingPeers;
  const selfSharingRef = useRef(false);

  const bumpStream = useCallback((peerId: string) => {
    const stream = streamsRef.current.get(peerId);
    if (!stream) return;
    // Same stream object, new record: tiles re-read its tracks.
    setRemoteStreams(current => ({ ...current, [peerId]: stream }));
  }, []);

  const streamFor = useCallback((peerId: string): MediaStream => {
    let stream = streamsRef.current.get(peerId);
    if (!stream) {
      stream = new MediaStream();
      streamsRef.current.set(peerId, stream);
    }
    return stream;
  }, []);

  const shareStreamFor = useCallback((peerId: string): MediaStream => {
    let stream = shareStreamsRef.current.get(peerId);
    if (!stream) {
      stream = new MediaStream();
      shareStreamsRef.current.set(peerId, stream);
    }
    return stream;
  }, []);

  const bumpTrackVersion = useCallback((peerId: string) => {
    setTrackVersion(current => ({ ...current, [peerId]: (current[peerId] ?? 0) + 1 }));
  }, []);

  /**
   * Attach a peer's SFU tracks to a tile's <video> element.
   * LiveKit's adaptiveStream only sends video for tracks attached to
   * a visible element (track.attach registers the element); rendering
   * the raw MediaStreamTrack instead leaves the track "not visible"
   * and the SFU pauses it — the black-screen share bug. Returns a
   * detach function for effect cleanup.
   */
  const attachVideo = useCallback((peerId: string, kind: "camera" | "screen", element: HTMLVideoElement) => {
    const tracks = remoteTracksRef.current.get(peerId);
    if (!tracks) return undefined;
    const detachers: Array<() => void> = [];
    const video = kind === "screen" ? tracks.screen : tracks.camera;
    if (video) {
      video.attach(element);
      detachers.push(() => video.detach(element));
    }
    if (tracks.mic) {
      tracks.mic.attach(element);
      detachers.push(() => tracks.mic?.detach(element));
    }
    if (kind === "screen" && tracks.screenAudio) {
      tracks.screenAudio.attach(element);
      detachers.push(() => tracks.screenAudio?.detach(element));
    }
    if (detachers.length === 0) return undefined;
    void element.play().catch(() => undefined);
    return () => detachers.forEach(detach => detach());
  }, []);

  const clearPeerMedia = useCallback((peerId: string) => {
    streamsRef.current.delete(peerId);
    shareStreamsRef.current.delete(peerId);
    remoteTracksRef.current.delete(peerId);
    setRemoteStreams(current => {
      if (!(peerId in current)) return current;
      const next = { ...current };
      delete next[peerId];
      return next;
    });
    setRemoteShareStreams(current => {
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
    setLinkQuality(current => {
      if (!(peerId in current)) return current;
      const next = { ...current };
      delete next[peerId];
      return next;
    });
  }, []);

  const peerIdForParticipant = useCallback((participant: RemoteParticipant): string | null => {
    const mapped = peerIdFromMetadata(participant.metadata);
    if (mapped) {
      peerByIdentityRef.current.set(participant.identity, mapped);
      return mapped;
    }
    return peerByIdentityRef.current.get(participant.identity) ?? null;
  }, []);

  const applyDataSaverToTrack = useCallback((publication: RemoteTrackPublication) => {
    if (publication.kind === Track.Kind.Video) {
      publication.setVideoQuality(dataSaverRef.current ? VideoQuality.LOW : VideoQuality.HIGH);
    }
  }, []);

  /** Publish/replace/unpublish local tracks to match the page state. */
  const syncLocalTracks = useCallback(async () => {
    const room = roomRef.current;
    if (!room || room.state !== ConnectionState.Connected) return;
    const stream = localStreamRef.current;
    const desired = new Map<Track.Source, MediaStreamTrack>();
    const audio = stream?.getAudioTracks()[0];
    const video = stream?.getVideoTracks()[0];
    if (audio) desired.set(Track.Source.Microphone, audio);
    if (video) desired.set(Track.Source.Camera, video);
    if (screenTrackRef.current) desired.set(Track.Source.ScreenShare, screenTrackRef.current);
    for (const [source, track] of Array.from(desired)) {
      const existing = room.localParticipant.getTrackPublication(source);
      try {
        if (!existing) {
          await room.localParticipant.publishTrack(track, {
            source,
            simulcast: source === Track.Source.Camera,
            ...(source === Track.Source.ScreenShare
              ? { videoEncoding: { maxBitrate: 3_000_000, maxFramerate: 15 } }
              : {}),
          });
        } else if (existing.track && existing.track.mediaStreamTrack !== track) {
          await existing.track.replaceTrack(track);
        }
      } catch {
        // A publish can fail mid-reconnect; the next sync retries.
      }
    }
    for (const source of [Track.Source.Microphone, Track.Source.Camera, Track.Source.ScreenShare]) {
      const publication = room.localParticipant.getTrackPublication(source);
      if (publication?.track && !desired.has(source)) {
        await room.localParticipant.unpublishTrack(publication.track).catch(() => undefined);
      }
    }
  }, []);

  const attachRoomEvents = useCallback((room: Room) => {
    room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      const peerId = peerIdForParticipant(participant);
      if (!peerId) return;
      const tracks = remoteTracksRef.current.get(peerId) ?? {};
      const isShare = publication.source === Track.Source.ScreenShare || publication.source === Track.Source.ScreenShareAudio;
      if (publication.source === Track.Source.ScreenShare) tracks.screen = track;
      else if (publication.source === Track.Source.ScreenShareAudio) tracks.screenAudio = track;
      else if (publication.source === Track.Source.Camera) tracks.camera = track;
      else if (publication.source === Track.Source.Microphone) tracks.mic = track;
      remoteTracksRef.current.set(peerId, tracks);
      const stream = isShare ? shareStreamFor(peerId) : streamFor(peerId);
      if (!stream.getTracks().some(item => item.id === track.mediaStreamTrack.id)) {
        stream.addTrack(track.mediaStreamTrack);
      }
      if (isShare) {
        // Shared content is the focus: always request the top layer,
        // even in Data Saver mode, so text stays readable.
        if (publication.kind === Track.Kind.Video) publication.setVideoQuality(VideoQuality.HIGH);
        setRemoteShareStreams(current => ({ ...current, [peerId]: stream }));
      } else {
        applyDataSaverToTrack(publication);
      }
      bumpStream(peerId);
      bumpTrackVersion(peerId);
      setLinkStates(current => ({ ...current, [peerId]: "connected" }));
    });
    room.on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      const peerId = peerIdForParticipant(participant);
      if (!peerId) return;
      const tracks = remoteTracksRef.current.get(peerId);
      if (tracks) {
        if (tracks.screen === track) delete tracks.screen;
        if (tracks.screenAudio === track) delete tracks.screenAudio;
        if (tracks.camera === track) delete tracks.camera;
        if (tracks.mic === track) delete tracks.mic;
      }
      const isShare = publication.source === Track.Source.ScreenShare || publication.source === Track.Source.ScreenShareAudio;
      if (isShare) {
        shareStreamsRef.current.get(peerId)?.removeTrack(track.mediaStreamTrack);
        setRemoteShareStreams(current => ({ ...current }));
      } else {
        streamsRef.current.get(peerId)?.removeTrack(track.mediaStreamTrack);
      }
      bumpStream(peerId);
      bumpTrackVersion(peerId);
    });
    room.on(RoomEvent.ParticipantConnected, (participant) => {
      const peerId = peerIdForParticipant(participant);
      if (peerId) setLinkStates(current => ({ ...current, [peerId]: "connecting" }));
    });
    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      const peerId = peerIdForParticipant(participant);
      if (peerId) clearPeerMedia(peerId);
    });
    room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
      const mapped = qualityToLinkQuality(quality);
      if (participant === room.localParticipant) {
        setSelfLinkQuality(mapped);
        return;
      }
      const peerId = peerIdForParticipant(participant as RemoteParticipant);
      if (peerId) setLinkQuality(current => ({ ...current, [peerId]: mapped }));
    });
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      const first = speakers.find(speaker => speaker !== room.localParticipant);
      if (first) {
        const peerId = peerIdForParticipant(first as RemoteParticipant);
        if (peerId) activeSpeakerRef.current = peerId;
      }
    });
    room.on(RoomEvent.Reconnecting, () => {
      setLinkStates(current =>
        Object.fromEntries(Object.keys(current).map(key => [key, "connecting" as PeerLinkState])),
      );
    });
    room.on(RoomEvent.Reconnected, () => {
      room.remoteParticipants.forEach(participant => {
        const peerId = peerIdForParticipant(participant);
        if (peerId) setLinkStates(current => ({ ...current, [peerId]: "connected" }));
      });
      void syncLocalTracks();
    });
    room.on(RoomEvent.Disconnected, (reason) => {
      if (roomRef.current !== room) return;
      roomRef.current = null;
      streamsRef.current.clear();
      shareStreamsRef.current.clear();
      remoteTracksRef.current.clear();
      setRemoteStreams({});
      setRemoteShareStreams({});
      if (intentionalCloseRef.current || reason === DisconnectReason.CLIENT_INITIATED) return;
      // Unexpected drop (SFU restart, network loss): rebuild with a
      // fresh token a few times, then hand the session to the mesh
      // fallback so the meeting survives an SFU outage.
      sfuReconnectAttemptsRef.current += 1;
      if (sfuFailureAction(null, sfuReconnectAttemptsRef.current) === "fallback") {
        callbacksRef.current.onSfuUnavailable?.();
        return;
      }
      setLinkStates(current =>
        Object.fromEntries(Object.keys(current).map(key => [key, "connecting" as PeerLinkState])),
      );
      sfuReconnectTimerRef.current = window.setTimeout(
        () => { void connectSfuRef.current(); },
        1000 * sfuReconnectAttemptsRef.current,
      );
    });
  }, [applyDataSaverToTrack, bumpStream, bumpTrackVersion, clearPeerMedia, peerIdForParticipant, shareStreamFor, streamFor, syncLocalTracks]);

  const disconnectSfu = useCallback(() => {
    if (sfuReconnectTimerRef.current) {
      window.clearTimeout(sfuReconnectTimerRef.current);
      sfuReconnectTimerRef.current = null;
    }
    const room = roomRef.current;
    roomRef.current = null;
    if (room) void room.disconnect();
    streamsRef.current.clear();
    shareStreamsRef.current.clear();
    remoteTracksRef.current.clear();
    peerByIdentityRef.current.clear();
    setRemoteStreams({});
    setRemoteShareStreams({});
  }, []);

  const connectSfuRef = useRef<() => Promise<void>>(async () => undefined);
  const connectSfu = useCallback(async () => {
    if (sfuConnectingRef.current || roomRef.current) return;
    sfuConnectingRef.current = true;
    try {
      // The backend mints a token only for an admitted participant;
      // a 403 here means the waiting-room decision has not landed
      // yet, and the admitted event will call us again.
      const { token, url } = await api.sfuToken(codeRef.current, selfPeerIdRef.current ?? undefined);
      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        publishDefaults: { simulcast: true },
        videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
      });
      roomRef.current = room;
      attachRoomEvents(room);
      // External TURN (Metered/Cloudflare/coturn via the backend)
      // rides along for networks where even the SFU's own TURN
      // endpoints are filtered; the SFU's built-in ICE config is
      // merged by the client when rtcConfig is partial.
      await room.connect(url, token, { rtcConfig: { iceServers: iceServersRef.current } });
      sfuReconnectAttemptsRef.current = 0;
      setReconnectFailed(false);
      await syncLocalTracks();
      room.remoteParticipants.forEach(participant => {
        const peerId = peerIdForParticipant(participant);
        if (peerId) setLinkStates(current => ({ ...current, [peerId]: "connected" }));
      });
    } catch (error) {
      if (roomRef.current?.state !== ConnectionState.Connected) roomRef.current = null;
      if (intentionalCloseRef.current) return;
      const tokenStatus = error instanceof ApiError ? error.status : null;
      sfuReconnectAttemptsRef.current += 1;
      const action = sfuFailureAction(tokenStatus, sfuReconnectAttemptsRef.current);
      if (action === "wait") {
        // Still in the waiting room (or admission raced us): the
        // admitted event calls connectSfu again.
        sfuReconnectAttemptsRef.current = 0;
      } else if (action === "fallback") {
        callbacksRef.current.onSfuUnavailable?.();
      } else {
        sfuReconnectTimerRef.current = window.setTimeout(
          () => { void connectSfuRef.current(); },
          1000 * sfuReconnectAttemptsRef.current,
        );
      }
    } finally {
      sfuConnectingRef.current = false;
    }
  }, [attachRoomEvents, peerIdForParticipant, syncLocalTracks]);
  connectSfuRef.current = connectSfu;

  const reconnectSfu = useCallback(async () => {
    disconnectSfu();
    sfuReconnectAttemptsRef.current = 0;
    await connectSfu();
  }, [connectSfu, disconnectSfu]);
  const reconnectSfuRef = useRef(reconnectSfu);
  reconnectSfuRef.current = reconnectSfu;

  // Data Saver: cap subscribed video quality; publishing keeps
  // simulcast layers so other receivers are unaffected.
  useEffect(() => {
    const room = roomRef.current;
    if (!room) return;
    room.remoteParticipants.forEach(participant => {
      participant.trackPublications.forEach(publication => {
        applyDataSaverToTrack(publication);
      });
    });
  }, [dataSaver, applyDataSaverToTrack]);

  // Test hooks for the SFU e2e suite. Inert unless the test sets
  // localStorage "sfu-test-hooks" before the page loads.
  useEffect(() => {
    try {
      if (localStorage.getItem("sfu-test-hooks") !== "1") return;
    } catch {
      return;
    }
    const host = window as unknown as { __sfuTest?: unknown };
    host.__sfuTest = {
      selfPeerId: () => selfPeerIdRef.current,
      roomState: () => roomRef.current?.state ?? "none",
      stats: async () => {
        const out: Record<string, { inAudio: number; inVideo: number; outAudio: number; outVideo: number }> = {};
        const room = roomRef.current;
        if (!room) return out;
        for (const participant of Array.from(room.remoteParticipants.values())) {
          const peerId = peerIdForParticipant(participant);
          if (!peerId) continue;
          let inAudio = 0;
          let inVideo = 0;
          for (const publication of Array.from(participant.trackPublications.values())) {
            const receiver = publication.track?.receiver;
            if (!receiver) continue;
            try {
              const stats = await receiver.getStats();
              stats.forEach(report => {
                const item = report as { type: string; kind?: string; bytesReceived?: number };
                if (item.type !== "inbound-rtp") return;
                if (item.kind === "audio") inAudio += item.bytesReceived ?? 0;
                if (item.kind === "video") inVideo += item.bytesReceived ?? 0;
              });
            } catch { /* track closed mid-read */ }
          }
          out[peerId] = { inAudio, inVideo, outAudio: 0, outVideo: 0 };
        }
        let outAudio = 0;
        let outVideo = 0;
        for (const publication of Array.from(room.localParticipant.trackPublications.values())) {
          const sender = publication.track?.sender;
          if (!sender) continue;
          try {
            const stats = await sender.getStats();
            stats.forEach(report => {
              const item = report as { type: string; kind?: string; bytesSent?: number };
              if (item.type !== "outbound-rtp") return;
              if (item.kind === "audio") outAudio += item.bytesSent ?? 0;
              if (item.kind === "video") outVideo += item.bytesSent ?? 0;
            });
          } catch { /* track closed mid-read */ }
        }
        out.__self = { inAudio: 0, inVideo: 0, outAudio, outVideo };
        return out;
      },
      reconnect: () => reconnectSfuRef.current(),
      simulateDrop: () => {
        const room = roomRef.current as unknown as { simulateScenario?: (scenario: string) => void } | null;
        room?.simulateScenario?.("signal-reconnect");
      },
    };
    return () => {
      delete host.__sfuTest;
    };
  }, [peerIdForParticipant]);

  const sendMediaState = useCallback(() => {
    send({
      type: "media-state",
      muted: mediaStateRef.current.muted,
      video_off: mediaStateRef.current.videoOff,
    });
  }, [send]);

  const closePeer = useCallback((peerId: string) => {
    // Keep the tile for a beat so it can fade out instead of vanishing
    // and snapping the gallery layout, then drop its media.
    setPeers((current) => current.map((peer) => peer.peerId === peerId ? { ...peer, leaving: true } : peer));
    window.setTimeout(() => {
      clearPeerMedia(peerId);
      groupsRef.current.delete(peerId);
      setPeers((current) => current.filter((peer) => peer.peerId !== peerId));
    }, 320);
  }, [clearPeerMedia]);

  /** Media flows only between peers in the same session or breakout room. */
  const sameGroup = useCallback((peerId: string) => (groupsRef.current.get(peerId) ?? 0) === selfGroupRef.current, []);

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
          // Media starts only once admitted: the backend mints the
          // SFU token against this admission decision.
          if (message.admission === "admitted") void connectSfuRef.current();
          sendMediaState();
          break;
        }
        case "peer-joined": {
          const peer = toRoomPeer(message.peer as ServerPeer);
          if (!knownPeersRef.current.has(peer.peerId) && peer.peerId !== selfPeerIdRef.current) {
            callbacks.onPeerJoined?.(peer.displayName);
          }
          knownPeersRef.current.add(peer.peerId);
          setWaitingPeers(current => current.filter(item => item.peerId !== peer.peerId));
          setPeers((current) =>
            current.some((p) => p.peerId === peer.peerId) ? current : [...current, peer],
          );
          groupsRef.current.set(peer.peerId, peer.group);
          // Media arrives through the SFU participant events.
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
          void connectSfuRef.current();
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
        case "quality":
          // Mesh-only receiver requests; the SFU adapts quality
          // itself (simulcast + adaptive stream).
          break;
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
            callbacks.onPeerLeft?.(leftPeer.displayName, message.type === "participant-removed");
          }
          knownPeersRef.current.delete(leftId);
          closePeer(leftId);
          setWaitingPeers(current => current.filter(peer => peer.peerId !== leftId));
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
          disconnectSfu();
          callbacks.onRemoved(message.message as string);
          break;
        case "meeting-ended":
          intentionalCloseRef.current = true;
          disconnectSfu();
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
          // Breakout rooms are separate SFU rooms: moving means a
          // fresh token for the new room. Peers who move away drop
          // out of our SFU room on their own; their tiles clear via
          // the participant-disconnected event.
          if (previousGroup !== nextGroup) {
            void reconnectSfuRef.current();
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
        // so the SFU connection (keyed to the old peer id) must not
        // survive a dropped socket either.
        disconnectSfu();
        setPeers([]);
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
        if (result.ice_servers?.length) {
          iceServersRef.current = [...result.ice_servers, ...STATIC_ICE_SERVERS.filter(server => !String(server.urls).startsWith("stun:"))];
        }
        setRelayAvailable(Boolean(result.relay) || STATIC_ICE_SERVERS.length > 2);
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) connect(); });
    return () => {
      cancelled = true;
      intentionalCloseRef.current = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      socketRef.current?.close();
      disconnectSfu();
    };
    // displayName is read once at connect time; changing it mid-meeting
    // must not reconnect the socket.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.enabled, options.code, closePeer, sameGroup, send, sendMediaState, disconnectSfu]);

  // Camera/mic may arrive after the SFU connection is up (permission
  // prompt). Publish or swap the tracks then; subscribers pick the
  // new publication up automatically.
  useEffect(() => {
    if (!options.localStream) return;
    void syncLocalTracks();
  }, [options.localStream, syncLocalTracks]);

  useEffect(() => {
    sendMediaState();
  }, [options.muted, options.videoOff, sendMediaState]);

  const retryReconnect = useCallback(() => {
    reconnectAttemptsRef.current = 0;
    setReconnectFailed(false);
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      // App plane is fine; only the SFU connection needs rebuilding.
      void reconnectSfuRef.current();
    } else {
      connectRef.current?.();
    }
  }, []);

  const sendChat = useCallback(
    (text: string): boolean => (chatEnabled ? send({ type: "chat", text }) : false),
    [chatEnabled, send],
  );
  // Host actions update this tab at once: the server broadcasts the change
  // to everyone else but not back to the host who made it.
  const muteAll = useCallback(() => {
    // Enforced at the SFU (published tracks muted server-side);
    // the WebSocket message is the fallback if the SFU call fails.
    void api.sfuMuteAll(codeRef.current).catch(() => { send({ type: "mute-all" }); });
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
    (peerId: string) => {
      // The REST endpoint disconnects them from the SFU room and
      // runs the same removal contract as the WebSocket action
      // (persisted removal, passcode rotation). Waiting-room peers
      // have no SFU presence, so they take the WebSocket path.
      const isWaiting = waitingPeersRef.current.some(peer => peer.peerId === peerId);
      if (isWaiting) {
        send({ type: "remove-participant", peer_id: peerId });
      } else {
        void api.sfuRemove(codeRef.current, peerId).catch(() => { send({ type: "remove-participant", peer_id: peerId }); });
      }
      removeWaitingPeer(peerId);
    },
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
    // Muted at the SFU so it binds even if their client ignores the
    // request; the WebSocket message is the fallback.
    void api.sfuMute(codeRef.current, peerId, true).catch(() => { send({ type: "mute-participant", peer_id: peerId }); });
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

  /** Publish or unpublish the screen-share track on the SFU. */
  const setScreenTrack = useCallback(
    (track: MediaStreamTrack | null) => {
      screenTrackRef.current = track;
      void syncLocalTracks();
    },
    [syncLocalTracks],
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
    remoteShareStreams,
    trackVersion,
    attachVideo,
  };
}
