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
import { meetingSocketUrl } from "./api";
import type { ChatMessage, RoomPeer } from "./types";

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

const ICE_SERVERS = configuredIceServers();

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
}

interface ServerPeer {
  peer_id: string;
  user_id: number;
  display_name: string;
  role: "host" | "participant";
  muted: boolean;
  video_off: boolean;
  hand_raised?: boolean;
  admission?: "admitted" | "waiting";
}

function toRoomPeer(peer: ServerPeer): RoomPeer {
  return {
    peerId: peer.peer_id,
    userId: peer.user_id,
    displayName: peer.display_name,
    role: peer.role,
    muted: peer.muted,
    videoOff: peer.video_off,
    handRaised: Boolean(peer.hand_raised),
    admission: peer.admission ?? "admitted",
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

  const socketRef = useRef<WebSocket | null>(null);
  const videoSenders = useRef(new WeakMap<RTCPeerConnection, RTCRtpSender>());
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

  const send = useCallback((message: Record<string, unknown>) => {
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }, []);

  const sendMediaState = useCallback(() => {
    send({
      type: "media-state",
      muted: mediaStateRef.current.muted,
      video_off: mediaStateRef.current.videoOff,
    });
  }, [send]);

  const closePeer = useCallback((peerId: string) => {
    connectionsRef.current.get(peerId)?.close();
    connectionsRef.current.delete(peerId);
    pendingIceRef.current.delete(peerId);
    setPeers((current) => current.filter((peer) => peer.peerId !== peerId));
    setRemoteStreams((current) => {
      const next = { ...current };
      delete next[peerId];
      return next;
    });
  }, []);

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
    if (stream) {
      const sentTrackIds = new Set(connection.getSenders().map(sender => sender.track?.id));
      stream.getAudioTracks().forEach(track => {
        if (!sentTrackIds.has(track.id)) connection.addTrack(track, stream);
      });
    }
    updateVideoSender(connection);
  }, [updateVideoSender]);

  const negotiate = useCallback(
    async (peerId: string, connection: RTCPeerConnection) => {
      // Only offer from a stable state; offering mid-negotiation is how
      // glare happens. The other side's offer will settle things.
      if (connection.signalingState !== "stable") return;
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      send({ type: "offer", to: peerId, sdp: connection.localDescription });
    },
    [send],
  );

  const createConnection = useCallback(
    (peerId: string): RTCPeerConnection => {
      const existing = connectionsRef.current.get(peerId);
      if (existing) return existing;

      const connection = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      connectionsRef.current.set(peerId, connection);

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

    function handleMessage(raw: MessageEvent) {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(raw.data as string) as Record<string, unknown>;
      } catch {
        return;
      }
      const callbacks = callbacksRef.current;

      switch (message.type) {
        case "welcome": {
          reconnectAttemptsRef.current = 0;
          setConnected(true);
          setSelfPeerId(message.peer_id as string);
          setSelfRole(message.role as "host" | "participant");
          setSelfAdmission(message.admission as "admitted" | "waiting");
          setWaitingRoomState(Boolean(message.waiting_room));
          setLocked(Boolean(message.locked));
          setChatEnabledState(Boolean(message.chat_enabled));
          const existing = (message.participants as ServerPeer[]).map(toRoomPeer);
          setPeers(existing);
          setWaitingPeers(((message.waiting as ServerPeer[]) ?? []).map(toRoomPeer));
          // Existing peers offer to us (glare rule); just prepare a
          // connection for each so their offer has somewhere to land.
          existing.forEach((peer) => createConnection(peer.peerId));
          sendMediaState();
          break;
        }
        case "peer-joined": {
          const peer = toRoomPeer(message.peer as ServerPeer);
          setWaitingPeers(current => current.filter(item => item.peerId !== peer.peerId));
          setPeers((current) =>
            current.some((p) => p.peerId === peer.peerId) ? current : [...current, peer],
          );
          // We were here first, so we offer to the newcomer.
          const connection = createConnection(peer.peerId);
          void negotiate(peer.peerId, connection);
          break;
        }
        case "peer-waiting": {
          const peer = toRoomPeer(message.peer as ServerPeer);
          setWaitingPeers(current => current.some(item => item.peerId === peer.peerId) ? current : [...current, peer]);
          break;
        }
        case "admitted": {
          setSelfAdmission("admitted");
          const existing = ((message.participants as ServerPeer[]) ?? []).map(toRoomPeer);
          setPeers(existing);
          existing.forEach(peer => createConnection(peer.peerId));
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
          break;
        case "peer-left":
        case "participant-removed":
          closePeer(message.peer_id as string);
          setWaitingPeers(current => current.filter(peer => peer.peerId !== message.peer_id));
          break;
        case "offer": {
          const from = message.from as string;
          const connection = createConnection(from);
          void (async () => {
            await connection.setRemoteDescription(message.sdp as RTCSessionDescriptionInit);
            addLocalTracks(connection);
            await flushPendingIce(from, connection);
            const answer = await connection.createAnswer();
            await connection.setLocalDescription(answer);
            send({ type: "answer", to: from, sdp: connection.localDescription });
          })();
          break;
        }
        case "answer": {
          const from = message.from as string;
          const connection = connectionsRef.current.get(from);
          if (connection) {
            void (async () => {
              await connection.setRemoteDescription(
                message.sdp as RTCSessionDescriptionInit,
              );
              await flushPendingIce(from, connection);
            })();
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
        default:
          break;
      }
    }

    function connect() {
      const socket = new WebSocket(
        meetingSocketUrl(options.code, options.displayName),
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
        }
      };
    }

    connect();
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
  }, [options.enabled, options.code, createConnection, closePeer, negotiate, send, sendMediaState, addLocalTracks, flushPendingIce]);

  // Camera/mic may arrive after peers connected (permission prompt). Add
  // the tracks then and renegotiate so remote tiles get real video.
  useEffect(() => {
    if (!options.localStream) return;
    connectionsRef.current.forEach((connection, peerId) => {
      const before = connection.getSenders().length;
      addLocalTracks(connection);
      if (connection.getSenders().length > before) {
        void negotiate(peerId, connection);
      }
    });
  }, [options.localStream, addLocalTracks, negotiate]);

  useEffect(() => {
    sendMediaState();
  }, [options.muted, options.videoOff, sendMediaState]);

  const sendChat = useCallback(
    (text: string) => { if (chatEnabled) send({ type: "chat", text }); },
    [chatEnabled, send],
  );
  const muteAll = useCallback(() => send({ type: "mute-all" }), [send]);
  const setWaitingRoom = useCallback((enabled: boolean) => send({ type: "waiting-room", enabled }), [send]);
  const setMeetingLocked = useCallback((enabled: boolean) => send({ type: "lock-meeting", enabled }), [send]);
  const setChatPermission = useCallback((enabled: boolean) => { setChatEnabledState(enabled); send({ type: "chat-permission", enabled }); }, [send]);
  const admitParticipant = useCallback((peerId: string) => send({ type: "admit-participant", peer_id: peerId }), [send]);
  const raiseHand = useCallback((raised: boolean) => send({ type: "raise-hand", raised }), [send]);
  const sendReaction = useCallback((emoji: string) => send({ type: "reaction", emoji }), [send]);
  const removeWaitingPeer = useCallback((peerId: string) => setWaitingPeers(current => current.filter(peer => peer.peerId !== peerId)), []);
  const removeParticipant = useCallback(
    (peerId: string) => { send({ type: "remove-participant", peer_id: peerId }); removeWaitingPeer(peerId); },
    [send, removeWaitingPeer],
  );

  /** Swap the outgoing video track between camera and screen share. */
  const setScreenTrack = useCallback(
    (track: MediaStreamTrack | null) => {
      screenTrackRef.current = track;
      connectionsRef.current.forEach((connection, peerId) => {
        const before = connection.getSenders().length;
        updateVideoSender(connection);
        if (connection.getSenders().length > before) void negotiate(peerId, connection);
      });
    },
    [negotiate, updateVideoSender],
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
  };
}
