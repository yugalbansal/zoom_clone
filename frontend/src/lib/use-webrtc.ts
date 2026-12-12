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
import type { ChatMessage, MeetingPermissions, RoomPeer, WhiteboardStroke } from "./types";

export const DEFAULT_PERMISSIONS: MeetingPermissions = {
  unmute_self: true,
  start_video: true,
  rename_self: true,
  share_screen: true,
  share_multiple: false,
  // Participants view a shared whiteboard; the host can let them draw.
  whiteboard: false,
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

interface UseWebRtcOptions {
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
  onMeetingEnded: () => void;
  onError: (message: string) => void;
  onWaiting?: () => void;
  onAdmitted?: () => void;
  onHandRaised?: (peerId: string, raised: boolean) => void;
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
  onReactionShown?: (peerId: string, emoji: string) => void;
  /** Removal rotated the passcode; owner-only fresh invite secrets. */
  onPasscodeRotated?: (passcode: string, numericPasscode: string, invitePwd: string) => void;
}

interface ServerPeer {
  peer_id: string;
  display_name: string;
  role: "host" | "participant";
  muted: boolean;
  video_off: boolean;
  hand_raised?: boolean;
  admission?: "admitted" | "waiting";
  group?: number;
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
    admission: peer.admission ?? "admitted",
    group: peer.group ?? 0,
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
  const [breakoutRooms, setBreakoutRooms] = useState<string[]>([]);
  const [selfGroup, setSelfGroup] = useState(0);
  const [selfOwner, setSelfOwner] = useState(false);
  const [whiteboardOpenBy, setWhiteboardOpenBy] = useState<string | null>(null);
  const [linkStates, setLinkStates] = useState<Record<string, PeerLinkState>>({});
  const [relayAvailable, setRelayAvailable] = useState(false);
  const [reconnectFailed, setReconnectFailed] = useState(false);
  const connectRef = useRef<(() => void) | null>(null);
  const selfPeerIdRef = useRef<string | null>(null);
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

  const sendMediaState = useCallback(() => {
    send({
      type: "media-state",
      muted: mediaStateRef.current.muted,
      video_off: mediaStateRef.current.videoOff,
    });
  }, [send]);

  /** Drop the media connection but keep the peer in the participant list. */
  const closeConnection = useCallback((peerId: string) => {
    connectionsRef.current.get(peerId)?.close();
    connectionsRef.current.delete(peerId);
    pendingIceRef.current.delete(peerId);
    makingOfferRef.current.delete(peerId);
    negotiationNeededRef.current.delete(peerId);
    signalingChainsRef.current.delete(peerId);
    iceRestartsRef.current.delete(peerId);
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
  }, []);

  const closePeer = useCallback((peerId: string) => {
    closeConnection(peerId);
    groupsRef.current.delete(peerId);
    setPeers((current) => current.filter((peer) => peer.peerId !== peerId));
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
    (peerId: string): RTCPeerConnection => {
      const existing = connectionsRef.current.get(peerId);
      if (existing) return existing;

      const connection = new RTCPeerConnection({ iceServers });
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
          } else if (restarts >= 2 || (selfPeerIdRef.current ?? "") > peerId) {
            setLinkStates(current => ({ ...current, [peerId]: "failed" }));
          }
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
      setBreakoutRooms((message.breakouts as string[]) ?? []);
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
          applyRoomState(message);
          const existing = ((message.participants as ServerPeer[]) ?? []).map(toRoomPeer);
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
        case "hand-raised":
          setPeers(current => current.map(peer => peer.peerId === message.peer_id ? { ...peer, handRaised: Boolean(message.raised) } : peer));
          break;
        case "reaction":
          callbacks.onReaction?.(message.display_name as string, message.emoji as string);
          callbacks.onReactionShown?.(message.peer_id as string, message.emoji as string);
          break;
        case "peer-left":
        case "participant-removed":
          closePeer(message.peer_id as string);
          setWaitingPeers(current => current.filter(peer => peer.peerId !== message.peer_id));
          break;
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
          });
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
          callbacks.onMeetingEnded();
          break;
        case "error":
          callbacks.onError(message.message as string);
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
        case "breakouts": {
          const rooms = (message.rooms as string[]) ?? [];
          const groups = (message.groups as Record<string, number>) ?? {};
          setBreakoutRooms(rooms);
          const previousGroup = selfGroupRef.current;
          const nextGroup = groups[selfPeerIdRef.current ?? ""] ?? 0;
          selfGroupRef.current = nextGroup;
          setSelfGroup(nextGroup);
          Object.entries(groups).forEach(([peerId, group]) => groupsRef.current.set(peerId, group));
          setPeers(current => current.map(peer => ({ ...peer, group: groups[peer.peerId] ?? 0 })));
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
      socket.onclose = () => {
        setConnected(false);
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
  const raiseHand = useCallback((raised: boolean) => send({ type: "raise-hand", raised }), [send]);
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
  const setShareState = useCallback((enabled: boolean) => send({ type: "share-state", enabled }), [send]);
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
  const openBreakouts = useCallback((rooms: string[], assignments: Record<string, number>) => send({ type: "breakout-open", rooms, assignments }), [send]);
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
    closeBreakouts,
    broadcastToBreakouts,
    joinBreakout,
  };
}
