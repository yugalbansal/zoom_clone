"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UserPlus, Captions, Grid2X2, Presentation, VideoOff, Users, Heart, Hand, MonitorUp, Shield, MessageSquare, Info, LayoutGrid, NotebookPen, Settings, ShieldCheck, Sparkles, X } from "lucide-react";
import styles from "./room.module.css";
import HostTools from "@/components/meeting/HostTools";
import Toolbar from "@/components/meeting/Toolbar";
import SidePanel from "@/components/meeting/SidePanel";
import VideoTile from "@/components/meeting/VideoTile";
import Whiteboard from "@/components/meeting/Whiteboard";
import BreakoutRooms from "@/components/meeting/BreakoutRooms";
import NotesPanel from "@/components/meeting/NotesPanel";
import InviteDialog from "@/components/meeting/InviteDialog";
import MeetingInfo from "@/components/meeting/MeetingInfo";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { normaliseCodeInput } from "@/lib/format";
import { useWebRtc } from "@/lib/use-webrtc";
import { useCaptions } from "@/lib/use-captions";
import { useActiveSpeaker } from "@/lib/use-active-speaker";
import { summarise } from "@/lib/summary";
import type { CaptionLine, ChatMessage, Meeting, RoomParticipant, WhiteboardStroke } from "@/lib/types";

type Entry = { name?: string; muted?: boolean; videoOff?: boolean; shareOnly?: boolean; passcode?: string; pwd?: string };

type PanelKind = "host" | "participants" | "chat" | "breakout" | "notes" | null;
type QuickPanel = "info" | "security" | "notes" | "ai" | "client" | "more" | "reactions" | "view" | null;

/** A short two-note chime, like Zoom's waiting-room alert. */
function playChime() {
  try {
    const AudioContextClass = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    [660, 880].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, context.currentTime + index * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.15, context.currentTime + index * 0.18 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + index * 0.18 + 0.3);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(context.currentTime + index * 0.18);
      oscillator.stop(context.currentTime + index * 0.18 + 0.32);
    });
    setTimeout(() => void context.close(), 1000);
  } catch {
    // Sound is a nicety; the banner is the real notification.
  }
}

export default function MeetingRoomPage({ params }: { params: { code: string } }) {
  const code = normaliseCodeInput(params.code);
  const { user, loading } = useAuth();
  const router = useRouter();

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [panel, setPanel] = useState<PanelKind>(null);
  const [quickPanel, setQuickPanel] = useState<QuickPanel>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ending, setEnding] = useState(false);
  const [controlsActive, setControlsActive] = useState(true);
  const idleTimer = useRef<ReturnType<typeof setTimeout>>();
  const [sortMenu, setSortMenu] = useState(false);
  const [galleryOrder, setGalleryOrder] = useState("Join order");
  const revealControls = useCallback(() => {
    setControlsActive(true);
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setControlsActive(false), 2400);
  }, []);
  useEffect(() => {
    revealControls();
    return () => clearTimeout(idleTimer.current);
  }, [revealControls]);
  useEffect(() => {
    if (!quickPanel) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Element && !event.target.closest("[data-room-popover], header, footer")) setQuickPanel(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setQuickPanel(null);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [quickPanel]);
  const [useTranscript, setUseTranscript] = useState(true);
  const [autoNotes, setAutoNotes] = useState(false);
  const [aiQuestions, setAiQuestions] = useState(true);
  const [aiSummary, setAiSummary] = useState(true);
  const [handRaised, setHandRaised] = useState(false);
  const [layout, setLayout] = useState<"Speaker View" | "Gallery View" | "Multi-speaker View">("Speaker View");
  const [hideSelf, setHideSelf] = useState(false);
  const [hideNonVideo, setHideNonVideo] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  // "Joining Meeting…" until the REST join and the meeting socket are both
  // up, like Zoom's web client, instead of dropping the user into a room
  // that is not connected yet.
  const [joining, setJoining] = useState(true);
  const joinStartedAt = useRef(Date.now());
  const [cameraError, setCameraError] = useState("");
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const entryRef = useRef<Entry>({});
  const [sharePrompt, setSharePrompt] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [captionsOn, setCaptionsOn] = useState(false);
  const [captionLines, setCaptionLines] = useState<CaptionLine[]>([]);
  const [transcript, setTranscript] = useState<string[]>([]);
  const summaryLines = useMemo(() => [...transcript, ...messages.map(message => `${message.sender}: ${message.text}`)], [transcript, messages]);
  const summary = useMemo(() => summarise(summaryLines), [summaryLines]);
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  const [strokes, setStrokes] = useState<WhiteboardStroke[]>([]);
  const [stopIncoming, setStopIncoming] = useState(false);
  const [giveFeedback, setGiveFeedback] = useState(false);
  const [aiStarted, setAiStarted] = useState(false);
  const stopShareRef = useRef<() => void>(() => undefined);
  const [reactions, setReactions] = useState<Record<string, string>>({});
  const reactionTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const showReaction = useCallback((peerId: string, emoji: string) => {
    setReactions(current => ({ ...current, [peerId]: emoji }));
    clearTimeout(reactionTimers.current[peerId]);
    reactionTimers.current[peerId] = setTimeout(() => setReactions(current => {
      const next = { ...current };
      delete next[peerId];
      return next;
    }), 8000);
  }, []);
  const [waitingAlert, setWaitingAlert] = useState<string | null>(null);
  const failedNoticeRef = useRef<Set<string>>(new Set());
  const captionLanguage = typeof navigator !== "undefined" ? navigator.language || "en-US" : "en-US";

  /** Keep the latest line per speaker on screen; finals go to the transcript. */
  const addCaption = useCallback((peerId: string, speaker: string, text: string, final: boolean) => {
    setCaptionLines(current => {
      const others = current.filter(line => line.peerId !== peerId || line.final);
      const next = [...others, { id: `${peerId}-${Date.now()}`, peerId, speaker, text, final, at: Date.now() }];
      return next.slice(-4);
    });
    if (final) setTranscript(current => [...current, `${speaker}: ${text}`].slice(-2000));
  }, []);

  // Captions fade out a few seconds after the last words.
  useEffect(() => {
    if (!captionLines.length) return;
    const timer = setTimeout(() => setCaptionLines(current => current.filter(line => Date.now() - line.at < 6000)), 6500);
    return () => clearTimeout(timer);
  }, [captionLines]);

  const roomClosed = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);

  const applyMute = useCallback((next: boolean) => {
    streamRef.current?.getAudioTracks().forEach((track) => (track.enabled = !next));
    setMuted(next);
  }, []);

  // Presence, chat, host actions and WebRTC signaling all ride this one
  // WebSocket. It connects after the REST join succeeds, so a bad meeting
  // code fails with the REST error message before any socket opens.
  const room = useWebRtc({
    code,
    displayName,
    enabled: meeting !== null && displayName !== "",
    localStream,
    muted,
    videoOff: videoOff && !sharing,
    onChat: useCallback(
      (message: ChatMessage) => setMessages((current) => [...current, message]),
      [],
    ),
    onMuteAll: useCallback(
      (fromName: string) => {
        applyMute(true);
        setNotice(`${fromName} muted everyone. You can unmute yourself if needed.`);
      },
      [applyMute],
    ),
    onRemoved: useCallback((message: string) => {
      roomClosed.current = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      setError(message);
    }, []),
    onMeetingEnded: useCallback(() => {
      roomClosed.current = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      router.replace("/wc/home");
    }, [router]),
    onError: useCallback((message: string) => setNotice(message), []),
    onReactionShown: showReaction,
    onPeerWaiting: useCallback((name: string) => {
      setWaitingAlert(name);
      playChime();
    }, []),
    onWhiteboardShare: useCallback((enabled: boolean, byName: string, bySelf: boolean) => {
      setWhiteboardOpen(enabled);
      if (!bySelf && byName) setNotice(enabled ? `${byName} started sharing a whiteboard.` : `${byName} stopped sharing the whiteboard.`);
    }, []),
    onCaption: useCallback((peerId: string, name: string, text: string, final: boolean) => addCaption(peerId, name, text, final), [addCaption]),
    onWhiteboardStroke: useCallback((stroke: WhiteboardStroke) => setStrokes(current => [...current, stroke]), []),
    onWhiteboardReset: useCallback((next: WhiteboardStroke[]) => setStrokes(next), []),
    onShareStopped: useCallback((message: string) => { stopShareRef.current(); setNotice(message); }, []),
    onForceMute: useCallback((message: string) => { applyMute(true); setNotice(message); }, [applyMute]),
    onForceVideoOff: useCallback((message: string) => {
      streamRef.current?.getVideoTracks().forEach(track => (track.enabled = false));
      setVideoOff(true);
      setNotice(message);
    }, []),
    onAskStartVideo: useCallback((fromName: string) => setNotice(`${fromName} is asking you to start your video.`), []),
    onRenamed: useCallback((name: string) => setDisplayName(name), []),
    onBreakoutMessage: useCallback((fromName: string, text: string) => setNotice(`Message from ${fromName}: ${text}`), []),
    onBreakoutMoved: useCallback((_group: number, roomName: string) => { setNotice(`You joined ${roomName}.`); setCaptionLines([]); setMessages([]); }, []),
    onPasscodeRotated: useCallback((passcode: string, numericPasscode: string, invitePwd: string) => {
      setMeeting(current => current ? { ...current, passcode, numeric_passcode: numericPasscode, invite_pwd: invitePwd, has_passcode: true } : current);
      setNotice("The meeting passcode was changed because a participant was removed. Share the new invite from Meeting information.");
    }, []),
  });

  // A reconnect issues a fresh peer id with hand down on the server;
  // mirror that locally so the toolbar cannot desync.
  useEffect(() => { setHandRaised(false); }, [room.selfPeerId]);

  useEffect(() => {
    if (!joining) return;
    const ready = meeting !== null && room.connected;
    if (ready) {
      const timer = setTimeout(() => setJoining(false), Math.max(0, 900 - (Date.now() - joinStartedAt.current)));
      return () => clearTimeout(timer);
    }
    // Not ready after 15s: show an error with a retry instead of
    // dropping the user into a room UI that never connected.
    const timer = setTimeout(() => {
      setJoining(false);
      setError("Could not connect to the meeting. Check your connection and try again.");
    }, 15000);
    return () => clearTimeout(timer);
  }, [joining, meeting, room.connected]);

  const permissions = room.permissions;
  const isHost = room.selfRole === "host";
  const captions = useCaptions({
    enabled: captionsOn && (isHost || permissions.captions) && room.connected,
    muted,
    language: captionLanguage,
    onText: (text, final) => {
      room.sendCaption(text, final);
      addCaption(room.selfPeerId ?? "self", displayName || "You", text, final);
    },
  });
  useEffect(() => {
    if (captionsOn && !isHost && !permissions.captions) {
      setCaptionsOn(false);
      setNotice("The host has turned off captions.");
    }
  }, [captionsOn, isHost, permissions.captions]);

  // "Stop Incoming Video": stop rendering every remote camera locally.
  useEffect(() => {
    Object.values(room.remoteStreams).forEach(stream => stream.getVideoTracks().forEach(track => (track.enabled = !stopIncoming)));
  }, [room.remoteStreams, stopIncoming]);

  useEffect(() => {
    Object.entries(room.linkStates).forEach(([peerId, state]) => {
      if (state !== "failed" || failedNoticeRef.current.has(peerId)) return;
      failedNoticeRef.current.add(peerId);
      const peer = room.peers.find(item => item.peerId === peerId);
      setNotice(`Couldn't connect audio and video with ${peer?.displayName ?? "a participant"}. ${room.relayAvailable ? "Their network is blocking the call; ask them to try another network." : "This server has no TURN relay configured, which some networks need."}`);
    });
  }, [room.linkStates, room.peers, room.relayAvailable]);

  const activeSpeaker = useActiveSpeaker({ ...room.remoteStreams, [room.selfPeerId ?? "self"]: muted ? null : localStream });

  // Join (or rejoin after refresh) once the session is known. The backend
  // de-duplicates active participant rows for the same account.
  useEffect(() => {
    if (loading) return;
    if (!user) {
      // Signed out: the join page handles sign-in/guest entry properly.
      router.replace(`/join?code=${code}`);
      return;
    }
    const savedEntry = sessionStorage.getItem(`meeting-entry:${code}`);
    if (!savedEntry) {
      router.replace(`/join?code=${code}`);
      return;
    }
    try {
      entryRef.current = JSON.parse(savedEntry) as Entry;
    } catch {
      // Corrupted entry storage must not crash the room.
      sessionStorage.removeItem(`meeting-entry:${code}`);
      router.replace(`/join?code=${code}`);
      return;
    }
    const name = entryRef.current.name || user.name;
    setMuted(Boolean(entryRef.current.muted));
    setVideoOff(Boolean(entryRef.current.videoOff));
    setDisplayName(name);
    setSharePrompt(Boolean(entryRef.current.shareOnly));
    api
      .joinMeeting(code, name, { passcode: entryRef.current.passcode, pwd: entryRef.current.pwd })
      .then(setMeeting)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : "Could not join this meeting."),
      );
  }, [loading, user, code, router]);

  // Local camera. Denied permission is a normal state, not a crash: the
  // tile falls back to an avatar, we explain, and the user can still hear
  // and see everyone else.
  useEffect(() => {
    if (!meeting) return;
    let cancelled = false;
    roomClosed.current = false;
    async function startCamera() {
      try {
        const shareOnly = Boolean(entryRef.current.shareOnly);
        const wantsVideo = !shareOnly && !entryRef.current.videoOff;
        // The microphone is always opened (just disabled while muted), so
        // "Unmute" works instantly without a second permission prompt.
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: wantsVideo, audio: true });
        } catch (error) {
          if (!wantsVideo) throw error;
          // No camera (or camera denied): keep audio rather than nothing.
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          setVideoOff(true);
          setCameraError("Your camera is unavailable. You joined with audio only.");
        }
        if (shareOnly) {
          stream.getAudioTracks().forEach((track) => (track.enabled = false));
          setMuted(true);
        }
        if (cancelled || roomClosed.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        // Honour the join page options: start muted / camera-off.
        if (entryRef.current.muted) {
          stream.getAudioTracks().forEach((track) => (track.enabled = false));
        }
        if (entryRef.current.videoOff) {
          stream.getVideoTracks().forEach((track) => (track.enabled = false));
        }
        streamRef.current = stream;
        setLocalStream(stream);
      } catch {
        if (!cancelled) {
          setCameraError(
            "Camera or microphone access was denied. You can still stay in the meeting; allow access in your browser settings to turn video on.",
          );
          setVideoOff(true);
          setMuted(true);
        }
      }
    }
    startCamera();
    return () => {
      cancelled = true;
      roomClosed.current = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [meeting]);

  async function toggleMute() {
    if (muted && !isHost && !permissions.unmute_self) {
      setNotice("The host has disabled unmuting for participants.");
      return;
    }
    if (muted && !streamRef.current?.getAudioTracks().length) {
      try {
        const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (roomClosed.current) {
          microphone.getTracks().forEach(track => track.stop());
          return;
        }
        const stream = new MediaStream([...(streamRef.current?.getVideoTracks() ?? []), ...microphone.getAudioTracks()]);
        streamRef.current = stream;
        setLocalStream(stream);
        setCameraError("");
      } catch {
        setCameraError("Microphone access was denied. Allow it in your browser settings to unmute.");
        return;
      }
    }
    applyMute(!muted);
  }

  async function toggleVideo() {
    const next = !videoOff;
    if (!next && !isHost && !permissions.start_video) {
      setNotice("The host has disabled starting video for participants.");
      return;
    }
    const previous = streamRef.current;
    if (!next && !previous?.getVideoTracks().length) {
      try {
        const camera = await navigator.mediaDevices.getUserMedia({ video: true });
        if (streamRef.current !== previous || roomClosed.current) {
          camera.getTracks().forEach(track => track.stop());
          return;
        }
        const stream = new MediaStream([...(previous?.getAudioTracks() ?? []), ...camera.getVideoTracks()]);
        streamRef.current = stream;
        setLocalStream(stream);
        setCameraError("");
      } catch {
        setCameraError("Camera access was denied.");
        return;
      }
    }
    streamRef.current?.getVideoTracks().forEach(track => (track.enabled = !next));
    setVideoOff(next);
  }

  const stopSharing = useCallback(() => {
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    setScreenStream(null);
    setSharing(false);
    room.setScreenTrack(null);
    room.setShareState(false);
    // room.setScreenTrack / setShareState are stable; the room object is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.setScreenTrack, room.setShareState]);
  stopShareRef.current = () => { if (screenStreamRef.current) stopSharing(); };

  async function toggleShare() {
    if (sharing) {
      stopSharing();
      return;
    }
    if (!isHost && !permissions.share_screen) {
      setNotice("The host has disabled screen sharing for participants.");
      return;
    }
    const currentSharer = room.peers.find(peer => peer.sharing && peer.group === room.selfGroup);
    if (currentSharer && !isHost && !permissions.share_multiple) {
      setNotice(`You cannot share while ${currentSharer.displayName} is sharing.`);
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setNotice("Screen sharing is not supported on this device's browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      if (roomClosed.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      screenStreamRef.current = stream;
      setSharePrompt(false);
      setScreenStream(stream);
      setSharing(true);
      // Send the screen to peers instead of the camera track.
      room.setScreenTrack(stream.getVideoTracks()[0]);
      room.setShareState(true);
      stream.getVideoTracks()[0].addEventListener("ended", stopSharing);
    } catch {
      setCameraError("Screen sharing was cancelled or denied.");
    }
  }

  async function leave() {
    roomClosed.current = true;
    // The entry (name/passcode) must not linger for a later visit.
    sessionStorage.removeItem(`meeting-entry:${code}`);
    try {
      await api.leaveMeeting(code);
    } catch {
      // Leaving locally matters more than recording it; never trap the user.
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    router.push(giveFeedback ? `/wc/home?feedback=${code}` : "/wc/home");
  }

  async function endForEveryone() {
    setEnding(true);
    try {
      await api.endMeeting(code);
      sessionStorage.removeItem(`meeting-entry:${code}`);
      roomClosed.current = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      setConfirmEnd(false);
      router.replace(giveFeedback ? `/wc/home?feedback=${code}` : "/wc/home");
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Could not end the meeting.");
    } finally {
      setEnding(false);
    }
  }

  if (!error && joining) {
    return (
      <main className="grid h-dvh place-items-center bg-[#232323] text-white" aria-busy="true">
        <div className="flex flex-col items-center gap-6">
          <span className="size-[52px] animate-spin rounded-full border-[3px] border-white/25 border-t-[#9ec5ff]" aria-hidden />
          <p className="text-2xl font-normal tracking-tight">Joining Meeting…</p>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-zoom-dark px-4 text-center text-white">
        <h1 className="text-xl font-semibold">{error}</h1>
        <div className="flex gap-3">
          <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-zoom-blue px-5 py-2.5 font-semibold hover:bg-blue-700">
            Try again
          </button>
          <Link href="/dashboard" className="rounded-lg bg-white/10 px-5 py-2.5 font-semibold hover:bg-white/20">
            Back to dashboard
          </Link>
        </div>
      </main>
    );
  }

  const selfParticipant: RoomParticipant = {
    peerId: room.selfPeerId ?? "self",
    userId: user?.id ?? 0,
    displayName: displayName || user?.name || "You",
    role: room.selfRole,
    muted,
    videoOff,
    handRaised,
    admission: room.selfAdmission,
    group: room.selfGroup,
    sharing,
    owner: room.selfOwner,
    isSelf: true,
  };
  const allParticipants: RoomParticipant[] = [
    selfParticipant,
    ...room.peers.map((peer) => ({ ...peer, isSelf: false })),
  ];

  const meetingTitle = meeting?.type === "instant" ? `${meeting.host_name}'s Zoom Meeting` : meeting?.title ?? "Meeting";

  // Media tiles: only people in the same session or breakout room.
  const groupPeers = room.peers.filter(peer => peer.group === room.selfGroup);
  const roomPeers = groupPeers
    .filter(peer => !hideNonVideo || !peer.videoOff || peer.sharing)
    .sort((a, b) => galleryOrder === "Display name" ? a.displayName.localeCompare(b.displayName) : galleryOrder === "Host first" ? Number(b.owner) - Number(a.owner) || Number(b.role === "host") - Number(a.role === "host") : 0);
  // Peers hidden by "Hide non-video participants" keep a mounted (but
  // invisible) tile: their <video> element is also their audio output,
  // so unmounting it would silence them.
  const hiddenAudioPeers = groupPeers.filter(peer => hideNonVideo && peer.videoOff && !peer.sharing);
  const selfTileId = room.selfPeerId ?? "self";
  const selfTile = (fill: boolean) => sharing && screenStream
    ? <VideoTile key={selfTileId} stream={screenStream} name={`${displayName || "You"} is sharing`} muted={muted} videoOff={false} contain fill={fill} reaction={reactions[selfTileId]} />
    : <VideoTile key={selfTileId} stream={localStream} name={displayName || user?.name || "You"} muted={muted} videoOff={videoOff} isLocal fill={fill} speaking={activeSpeaker === selfTileId && !muted} handRaised={handRaised} reaction={reactions[selfTileId]} />;
  const peerTile = (peer: (typeof roomPeers)[number], fill: boolean) => (
    <VideoTile
      key={peer.peerId}
      stream={room.remoteStreams[peer.peerId] ?? null}
      name={peer.sharing ? `${peer.displayName} is sharing` : peer.displayName}
      muted={peer.muted}
      videoOff={peer.videoOff && !peer.sharing || stopIncoming}
      contain={peer.sharing}
      fill={fill}
      speaking={activeSpeaker === peer.peerId}
      handRaised={peer.handRaised}
      reaction={reactions[peer.peerId]}
      status={room.linkStates[peer.peerId] === "failed" ? "Can't connect audio and video" : room.linkStates[peer.peerId] === "connecting" && room.connected ? "Connecting audio and video…" : undefined}
    />
  );
  // Speaker View features whoever is sharing, else whoever is talking.
  const featured = roomPeers.find(peer => peer.sharing) ?? roomPeers.find(peer => peer.peerId === activeSpeaker) ?? roomPeers[0];
  // The whiteboard is shared like a screen: opening it opens it for
  // everyone, and the person who opened it (or a host) closes it for all.
  const whiteboardMine = room.whiteboardOpenBy !== null && room.whiteboardOpenBy === room.selfPeerId;
  function closeWhiteboard() {
    if (room.whiteboardOpenBy && (isHost || whiteboardMine)) room.shareWhiteboard(false);
    setWhiteboardOpen(false);
  }
  function toggleWhiteboard() {
    if (whiteboardOpen) {
      closeWhiteboard();
      return;
    }
    if (room.whiteboardOpenBy) {
      setWhiteboardOpen(true);
      return;
    }
    if (!isHost && !permissions.share_screen) {
      setNotice("The host has disabled sharing for participants.");
      return;
    }
    setWhiteboardOpen(true);
    room.shareWhiteboard(true);
  }
  let stage: React.ReactNode;
  if (whiteboardOpen) {
    stage = <div className="flex h-full w-full gap-2 p-2"><div className="min-w-0 flex-1"><Whiteboard strokes={strokes} canDraw={isHost || permissions.whiteboard} canClear={isHost || (whiteboardMine && permissions.whiteboard)} onStroke={stroke => { setStrokes(current => [...current, stroke]); room.sendStroke(stroke); }} onClear={() => { setStrokes([]); room.clearWhiteboard(); }} onClose={closeWhiteboard} /></div><div className="hidden w-48 shrink-0 flex-col gap-2 overflow-y-auto lg:flex">{!hideSelf && <div className="h-28 shrink-0">{selfTile(true)}</div>}{roomPeers.map(peer => <div key={peer.peerId} className="h-28 shrink-0">{peerTile(peer, true)}</div>)}</div></div>;
  } else if (roomPeers.length === 0) {
    stage = <div className="grid aspect-video h-full max-h-full w-full max-w-[177.778dvh] grid-cols-1 grid-rows-1">{hideSelf ? <p className="self-center text-center text-white/60">Self view is hidden</p> : selfTile(true)}</div>;
  } else if (layout === "Multi-speaker View" && featured) {
    const speakers = [featured, ...roomPeers.filter(peer => peer.peerId !== featured.peerId)].slice(0, 4);
    const rest = roomPeers.filter(peer => !speakers.some(speaker => speaker.peerId === peer.peerId));
    stage = <div className="flex h-full w-full flex-col gap-2 p-2"><div className="grid min-h-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-2">{speakers.map(peer => <div key={peer.peerId} className="min-h-0">{peerTile(peer, true)}</div>)}</div>{(rest.length > 0 || !hideSelf) && <div className="flex h-24 shrink-0 gap-2 overflow-x-auto sm:h-28">{!hideSelf && <div className="aspect-video h-full shrink-0">{selfTile(true)}</div>}{rest.map(peer => <div key={peer.peerId} className="aspect-video h-full shrink-0">{peerTile(peer, true)}</div>)}</div>}</div>;
  } else if (layout === "Speaker View" && featured) {
    const strip = roomPeers.filter(peer => peer.peerId !== featured.peerId);
    stage = <div className="flex h-full w-full flex-col gap-2 p-2"><div className="min-h-0 flex-1">{peerTile(featured, true)}</div><div className="flex h-24 shrink-0 gap-2 overflow-x-auto sm:h-28">{!hideSelf && <div className="aspect-video h-full shrink-0">{selfTile(true)}</div>}{strip.map(peer => <div key={peer.peerId} className="aspect-video h-full shrink-0">{peerTile(peer, true)}</div>)}</div></div>;
  } else {
    const count = roomPeers.length + (hideSelf ? 0 : 1);
    const columns = count <= 1 ? "grid-cols-1" : count <= 4 ? "grid-cols-1 sm:grid-cols-2" : count <= 9 ? "grid-cols-2 lg:grid-cols-3" : "grid-cols-2 md:grid-cols-3 xl:grid-cols-4";
    stage = <div className={`grid h-full w-full content-center items-stretch gap-2 overflow-y-auto p-2 ${columns}`}>{!hideSelf && selfTile(false)}{roomPeers.map(peer => peerTile(peer, false))}</div>;
  }

  function muteEveryone() {
    const others = room.peers.filter(peer => peer.admission === "admitted");
    if (others.length === 0) {
      setNotice("There are no other participants to mute.");
      return;
    }
    room.muteAll();
    setNotice("All current participants have been muted.");
  }

  function removePerson(peerId: string) {
    const target = [...room.peers, ...room.waitingPeers].find(peer => peer.peerId === peerId);
    if (target && !window.confirm(`Remove ${target.displayName}? They won't be able to rejoin this meeting.`)) return;
    room.removeParticipant(peerId);
    if (target) setNotice(`${target.displayName} was removed from the meeting.`);
  }

  const breakoutsAvailable = isHost || room.breakoutRooms.length > 0;
  const moreActions = [
    { label: "Invite", icon: UserPlus, onSelect: () => setInviteOpen(true), disabled: !meeting, title: "Invite people to this meeting" },
    {
      label: captionsOn ? "Hide Captions" : "Show Captions",
      icon: Captions,
      onSelect: () => setCaptionsOn(value => !value),
      disabled: !captions.supported || (!isHost && !permissions.captions),
      title: !captions.supported ? "Live captions use speech recognition available in Chrome and Edge" : !isHost && !permissions.captions ? "The host has turned off captions" : "Live captions",
    },
    {
      label: "Breakout Rooms",
      icon: Grid2X2,
      onSelect: () => setPanel("breakout"),
      disabled: !breakoutsAvailable,
      title: breakoutsAvailable ? "Breakout rooms" : "The host has not opened breakout rooms",
    },
    {
      label: whiteboardOpen ? (isHost || whiteboardMine ? "Close Whiteboard" : "Hide Whiteboard") : room.whiteboardOpenBy ? "Show Whiteboard" : "Whiteboards",
      icon: Presentation,
      onSelect: toggleWhiteboard,
      disabled: false,
      title: "Shared whiteboard",
    },
    { label: "Settings", icon: Settings, onSelect: () => setQuickPanel("security"), disabled: false, title: "Meeting settings" },
    {
      label: stopIncoming ? "Start Incoming Video" : "Stop Incoming Video",
      icon: VideoOff,
      onSelect: () => setStopIncoming(value => !value),
      disabled: false,
      title: "Stop showing other participants' video",
    },
  ];

  const showSummary = aiSummary && (isHost || permissions.ai_summary);
  const showQuestions = aiQuestions && (isHost || permissions.ai_questions);
  const aiSummaryView = (
    <div className="max-h-[50vh] space-y-3 overflow-y-auto text-sm">
      {captions.error && <p className="text-amber-200">{captions.error}</p>}
      <p className="text-xs text-white/45">Captions use your browser speech recognition; in Chrome the audio is processed by Google. The summary is built locally from captions and chat.</p>
      {summaryLines.length === 0 ? <p className="text-white/60">Listening… The summary builds from live captions and chat as the meeting goes on.</p> : <>
        {showSummary && <section><h3 className="mb-1 font-semibold">Summary</h3>{summary.keyPoints.length ? <ul className="list-disc space-y-1 pl-5 text-white/80">{summary.keyPoints.map((point, index) => <li key={`${index}-${point}`}>{point}</li>)}</ul> : <p className="text-white/60">Not enough discussion yet.</p>}</section>}
        {showSummary && summary.actionItems.length > 0 && <section><h3 className="mb-1 font-semibold">Next steps</h3><ul className="list-disc space-y-1 pl-5 text-white/80">{summary.actionItems.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></section>}
        {showQuestions && <section><h3 className="mb-1 font-semibold">Questions asked</h3>{summary.questions.length ? <ul className="list-disc space-y-1 pl-5 text-white/80">{summary.questions.map((question, index) => <li key={`${index}-${question}`}>{question}</li>)}</ul> : <p className="text-white/60">No questions yet.</p>}</section>}
        {!showSummary && !showQuestions && <p className="text-white/60">Turn on Meeting summary or Meeting questions above.</p>}
        <p className="text-xs text-white/45">Based on {summary.wordCount} words of captions and chat.</p>
      </>}
      <button type="button" onClick={() => setAiStarted(false)} className="w-full rounded-full border border-white/30 px-4 py-2 text-sm">Stop Zoom AI</button>
    </div>
  );

  return (
    <div className={styles.room} onPointerMove={revealControls} onPointerDown={revealControls} onKeyDown={revealControls}>
      <div className={styles.conference} data-idle={!controlsActive && !quickPanel && !panel && !confirmEnd} data-docked={Boolean(panel)}>
      <header className="z-10 flex h-12 shrink-0 items-center gap-2 bg-zoom-room-topbar pl-1 pr-5">
        <button type="button" aria-label="Meeting information" onClick={() => setQuickPanel(quickPanel === "info" ? null : "info")} className="rounded p-1 text-white hover:bg-white/10"><Info size={17} aria-hidden /></button>
        <h1 className="min-w-0 flex-1 truncate text-xs font-semibold"><button type="button" onClick={() => setQuickPanel(quickPanel === "info" ? null : "info")} className="max-w-full truncate hover:underline">{meetingTitle}</button></h1>
        {!room.connected && meeting && <span className="mr-2 text-xs text-white/50">Connecting…</span>}
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Meeting security" onClick={() => setQuickPanel(quickPanel === "security" ? null : "security")} className="grid size-7 place-items-center rounded-full text-green-400 hover:bg-white/10"><ShieldCheck className="size-4" /></button>
          <button type="button" aria-label="My Notes" aria-expanded={quickPanel === "notes"} onPointerEnter={e => { if (e.pointerType === "mouse") setQuickPanel("notes"); }} onClick={() => setQuickPanel("notes")} className="grid size-7 place-items-center rounded-full hover:bg-white/10"><NotebookPen className="size-4" /></button>
          <button type="button" aria-label="Zoom AI" aria-expanded={quickPanel === "ai"} onPointerEnter={e => { if (e.pointerType === "mouse") setQuickPanel("ai"); }} onClick={() => setQuickPanel("ai")} className="grid size-7 place-items-center rounded-full hover:bg-white/10"><Sparkles className="size-4" /></button>
          <span className="mx-1 h-6 w-px bg-white/15" />
          <button type="button" aria-label="View" aria-expanded={quickPanel === "view"} onClick={() => setQuickPanel(quickPanel === "view" ? null : "view")} className="grid size-7 place-items-center rounded-full hover:bg-white/10"><LayoutGrid className="h-4 w-4" aria-hidden /></button>
          <button type="button" aria-label="Switch to Zoom Workplace Client" aria-expanded={quickPanel === "client"} onClick={() => setQuickPanel(quickPanel === "client" ? null : "client")} className="grid size-6 place-items-center rounded-lg bg-zoom-room-hover"><span className="rounded-full bg-white px-0.5 text-[10px] font-semibold leading-4 text-black">zm</span></button>
        </div>
      </header>

      {quickPanel && <aside data-room-popover={quickPanel} className={`${quickPanel === "more" ? styles.more : ""} absolute ${quickPanel === "info" ? "left-1.5 w-[min(400px,calc(100vw-12px))]" : "right-3"} z-30 w-[min(360px,calc(100vw-24px))] rounded-lg border border-zoom-room-divider bg-zoom-room-panel p-4 shadow-2xl ${quickPanel === "more" ? "bottom-[62px]" : "top-[54px]"}`}>
        <div className={["more", "client", "view", "info"].includes(quickPanel) ? "sr-only focus-within:not-sr-only" : "mb-3 flex items-center justify-between"}><h2 className="font-semibold">{quickPanel === "info" ? "Meeting information" : quickPanel === "security" ? "Meeting security" : quickPanel === "notes" ? "My Notes" : quickPanel === "ai" ? "Start Zoom AI" : quickPanel === "reactions" ? "Reactions" : quickPanel === "view" ? "View" : "More"}</h2><button type="button" aria-label="Close" onClick={() => setQuickPanel(null)} className="rounded p-1 text-white/70 hover:bg-white/10"><X className="h-4 w-4" /></button></div>
        {quickPanel === "client" && <><p>Join from Zoom Workplace app for best media quality.</p><button className="mt-3 float-right rounded-full bg-zoom-room-blue px-3 text-xs leading-5" onClick={() => { setQuickPanel(null); setNotice("You're in the browser meeting. Audio, video, sharing, chat, captions, whiteboard and breakout rooms all work here."); }}>Switch ↗</button></>}
        {quickPanel === "info" && meeting && <MeetingInfo meeting={meeting} title={meetingTitle} participantId={room.selfPeerId} isHost={isHost} />}
        {quickPanel === "view" && <div className="space-y-1 text-sm">{(["Speaker View", "Gallery View", "Multi-speaker View"] as const).map(option => <button key={option} type="button" onClick={() => { setLayout(option); setQuickPanel(null); }} className="flex w-full items-center rounded px-2 py-2 text-left hover:bg-white/10"><span className="w-5">{layout === option ? "✓" : ""}</span>{option}</button>)}<div className="my-2 border-t border-white/15"/><button type="button" onClick={() => setSortMenu(v => !v)}>Sort Gallery By ›</button>{sortMenu && ["Join order", "Display name", "Host first"].map(order => <button key={order} onClick={() => { setGalleryOrder(order); setSortMenu(false); }}>{galleryOrder === order ? "✓ " : ""}{order}</button>)}<button onClick={() => { setGalleryOrder("Host first"); setSortMenu(false); }}>Follow Host’s Video Order</button><div className="border-t border-white/15"/><button type="button" onClick={() => setHideSelf(value => !value)} className="block w-full rounded px-2 py-2 text-left hover:bg-white/10">{hideSelf ? "Show Self View" : "Hide Self View"}</button><button type="button" onClick={() => setHideNonVideo(value => !value)} className="block w-full rounded px-2 py-2 text-left hover:bg-white/10">{hideNonVideo ? "Show Non-video Participants" : "Hide Non-video Participants"}</button><div className="my-2 border-t border-white/15"/><button type="button" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => setNotice("Fullscreen is unavailable in this browser.")); setQuickPanel(null); }} className="block w-full rounded px-2 py-2 text-left hover:bg-white/10">Fullscreen</button></div>}
        {quickPanel === "security" && <><p className="text-sm leading-5 text-white/60">Audio and video are encrypted in transit (WebRTC DTLS-SRTP). Chat, captions, whiteboard and signaling pass through this app server, so this is not end-to-end encryption.</p><div className="my-4 space-y-2 border-b border-white/10 pb-3 text-sm"><div className="flex justify-between"><span className="text-white/60">Media encryption</span><span>DTLS-SRTP</span></div><div className="flex justify-between"><span className="text-white/60">End-to-end encryption</span><span>Not available</span></div><div className="flex justify-between"><span className="text-white/60">Waiting room</span><span>{room.waitingRoom ? "On" : "Off"}</span></div><div className="flex justify-between"><span className="text-white/60">Meeting lock</span><span>{room.locked ? "Locked" : "Unlocked"}</span></div></div>{isHost ? <button onClick={() => { setQuickPanel(null); setPanel("host"); }} className="block py-2 text-sm text-blue-300">Security settings</button> : <p className="text-xs text-white/50">Only the host can change security settings.</p>}</>}
        {quickPanel === "notes" && <><p className="mb-3 text-xs leading-5 text-white/60">Take notes or use meeting transcript to create a personal summary for you.</p><label className="mb-1 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Use meeting transcript<input type="checkbox" checked={useTranscript} onChange={e => setUseTranscript(e.target.checked)} className="accent-blue-500" /></label><label className="mb-4 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm"><span>Auto-start note for<br/> future meetings</span><input type="checkbox" checked={autoNotes} onChange={e => setAutoNotes(e.target.checked)} className="accent-blue-500" /></label>{!isHost && !permissions.notes ? <p className="text-center text-xs text-white/60">The host has turned off My Notes for participants.</p> : <button onClick={() => { setQuickPanel(null); setPanel("notes"); if (useTranscript && !captionsOn && (isHost || permissions.captions) && captions.supported) setCaptionsOn(true); }} className="w-full rounded-full border border-blue-400 px-4 py-2.5 text-sm">Start taking notes</button>}</>}
        {quickPanel === "ai" && <><label className="mb-1 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Meeting questions<input type="checkbox" checked={aiQuestions} onChange={e => setAiQuestions(e.target.checked)} className="accent-blue-500" /></label><label className="mb-4 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Meeting summary<input type="checkbox" checked={aiSummary} onChange={e => setAiSummary(e.target.checked)} className="accent-blue-500" /></label>{aiStarted ? aiSummaryView : <button onClick={() => { setAiStarted(true); if (!captionsOn && (isHost || permissions.captions) && captions.supported) setCaptionsOn(true); }} className="w-full rounded-full border border-blue-400 px-4 py-2.5 text-sm">Start Zoom AI</button>}</>}
        {quickPanel === "reactions" && <div className="grid grid-cols-6 gap-2">{["👏", "👍", "❤️", "😂", "🎉", "☝️"].map(reaction => <button key={reaction} type="button" onClick={() => { room.sendReaction(reaction); showReaction(selfTileId, reaction); setQuickPanel(null); }} className="rounded-lg bg-white/[0.06] p-2 text-xl hover:bg-white/15">{reaction}</button>)}</div>}
        {quickPanel === "more" && <div className="space-y-1 text-sm"><div className={styles.compactActions}>{[...(room.selfRole === "host" ? ["Host tools"] : ["Raise hand"]), "Participants", "Share", "Chat", "React"].map(label => <button key={label} onClick={() => { setQuickPanel(null); if (label === "Participants") setPanel("participants"); if (label === "Chat") setPanel("chat"); if (label === "Host tools") setPanel("host"); if (label === "React") setQuickPanel("reactions"); if (label === "Raise hand") { const next = !handRaised; setHandRaised(next); room.raiseHand(next); } if (label === "Share") void toggleShare(); }}>{label === "Participants" ? <Users/> : label === "Chat" ? <MessageSquare/> : label === "React" ? <Heart/> : label === "Share" ? <MonitorUp/> : label === "Raise hand" ? <Hand/> : <Shield/>}{label}</button>)}</div><div className="grid grid-cols-3 gap-1 text-center text-xs">{moreActions.map(({label, icon: Icon, onSelect, disabled, title}) => <button key={label} type="button" onClick={() => { setQuickPanel(null); onSelect(); }} disabled={disabled} title={title} className="flex min-h-[62px] flex-col items-center justify-center gap-1 rounded p-1 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"><Icon size={16} strokeWidth={1.7} aria-hidden /><span>{label}</span></button>)}</div><div className="mt-2 border-t border-white/15 pt-2 text-center text-xs text-white/65">Reset to default <button type="button" onClick={() => { setLayout("Speaker View"); setHideSelf(false); setHideNonVideo(false); setStopIncoming(false); setGalleryOrder("Join order"); setQuickPanel(null); setNotice("View settings were reset to default."); }} className="ml-2 text-[#2d8cff]">Reset</button></div></div>}
      </aside>}

      {sharePrompt && meeting && (
        <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-800 px-3 py-2 text-sm text-white">
          <span>Your camera is off. Choose what to share.</span>
          <button type="button" onClick={toggleShare} className="rounded-lg bg-zoom-blue px-3 py-1.5 font-semibold">Choose screen</button>
        </div>
      )}
      {room.reconnectFailed && (
        <p role="alert" className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-200">
          Connection lost. Automatic reconnects did not work.
          <button type="button" onClick={room.retryReconnect} className="rounded-lg bg-zoom-blue px-3 py-1.5 font-semibold text-white">Reconnect</button>
        </p>
      )}
      {captionsOn && captions.error && (
        <p role="alert" className="mx-4 mb-3 rounded-lg bg-amber-500/15 px-3 py-2 text-sm text-amber-200">{captions.error}</p>
      )}
      {cameraError && (
        <p className="mx-4 mb-3 rounded-lg bg-amber-500/15 px-3 py-2 text-sm text-amber-200">
          {cameraError}
        </p>
      )}
      {notice && (
        <p className="mx-4 mb-3 flex items-center justify-between rounded-lg bg-zoom-blue/20 px-3 py-2 text-sm text-blue-100">
          {notice}
          <button type="button" onClick={() => setNotice("")} className="ml-3 font-semibold">
            Dismiss
          </button>
        </p>
      )}

      {isHost && waitingAlert && room.waitingPeers.length > 0 && (
        <div role="alert" className="absolute right-4 top-14 z-40 w-[300px] rounded-xl border border-white/10 bg-zoom-room-panel p-3 text-sm text-white shadow-2xl">
          <p className="mb-3">{room.waitingPeers.length > 1 ? `${room.waitingPeers.length} people are waiting in the waiting room.` : `${waitingAlert} has entered the waiting room.`}</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setWaitingAlert(null); setPanel("participants"); }} className="rounded-full bg-zoom-room-panel-button px-3 py-1.5 text-xs hover:bg-zoom-room-panel-hover">See waiting room</button>
            <button type="button" onClick={() => { room.waitingPeers.forEach(peer => room.admitParticipant(peer.peerId)); setWaitingAlert(null); }} className="rounded-full bg-zoom-room-blue px-3 py-1.5 text-xs font-semibold">{room.waitingPeers.length > 1 ? "Admit all" : "Admit"}</button>
          </div>
        </div>
      )}
      {room.selfGroup > 0 && (
        <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zoom-room-panel px-3 py-2 text-sm">
          <span>You are in {room.breakoutRooms[room.selfGroup - 1] ?? `Room ${room.selfGroup}`}</span>
          <button type="button" onClick={() => room.joinBreakout(0)} className="rounded-full bg-zoom-room-blue px-3 py-1 text-xs font-semibold">Leave Room</button>
        </div>
      )}
      {room.selfAdmission === "waiting" ? <div className="grid min-h-0 flex-1 place-items-center bg-zoom-room-bg text-center text-white"><div><div className="mx-auto mb-5 size-10 animate-spin rounded-full border-4 border-white/20 border-t-blue-400"/><h2 className="text-xl font-medium">Please wait for the host to admit you</h2><p className="mt-2 text-sm text-white/55">You’re in the waiting room.</p><button onClick={leave} className="mt-6 rounded-lg bg-white/10 px-4 py-2 text-sm">Leave meeting</button></div></div> : <div className={styles.stage} onPointerEnter={() => { if (quickPanel === "notes" || quickPanel === "ai") setQuickPanel(null); }}>
        <main className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden bg-zoom-room-bg p-0">
          {stage}
          {hiddenAudioPeers.map(peer => <div key={peer.peerId} className="hidden" aria-hidden>{peerTile(peer, true)}</div>)}
          {captionLines.length > 0 && <div aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex flex-col items-center gap-1 px-4">{captionLines.map(line => <p key={line.id} className="max-w-3xl rounded bg-black/75 px-3 py-1 text-center text-sm leading-6 sm:text-base"><span className="font-semibold text-white/70">{line.speaker}: </span>{line.text}</p>)}</div>}
        </main>


      </div>
      }

      {room.selfAdmission === "admitted" && <Toolbar
        muted={muted}
        videoOff={videoOff}
        sharing={sharing}
        participantCount={allParticipants.length}
        waitingCount={isHost ? room.waitingPeers.length : 0}
        canEnd={room.selfOwner}
        isHost={room.selfRole === "host"}
        onToggleMute={toggleMute}
        onToggleVideo={toggleVideo}
        onToggleParticipants={() => { setQuickPanel(null); setPanel(current => current === "participants" ? null : "participants"); }}
        onToggleChat={() => { setQuickPanel(null); setPanel(current => current === "chat" ? null : "chat"); }}
        onToggleShare={toggleShare}
        onLeave={leave}
        onRequestEnd={() => setConfirmEnd(true)}
        handRaised={handRaised}
        onRaiseHand={() => { const next = !handRaised; setHandRaised(next); room.raiseHand(next); }}
        onReactions={() => setQuickPanel(quickPanel === "reactions" ? null : "reactions")}
        onHostTools={() => { setQuickPanel(null); setPanel(current => current === "host" ? null : "host"); }}
        onMore={() => setQuickPanel(quickPanel === "more" ? null : "more")}
      />}
      </div>
        <HostTools open={panel === "host" && isHost} onClose={() => setPanel(null)} onMuteAll={muteEveryone} waitingRoom={room.waitingRoom} locked={room.locked} chatEnabled={room.chatEnabled} permissions={permissions} onToggleWaitingRoom={room.setWaitingRoom} onToggleLocked={room.setMeetingLocked} onToggleChat={room.setChatPermission} onPermissions={room.updatePermissions} onBreakoutRooms={() => setPanel("breakout")} />
        {panel === "breakout" && <BreakoutRooms isHost={isHost} participants={allParticipants} rooms={room.breakoutRooms} selfGroup={room.selfGroup} onOpen={room.openBreakouts} onClose={room.closeBreakouts} onBroadcast={text => { room.broadcastToBreakouts(text); setNotice("Message sent to all rooms."); }} onJoin={room.joinBreakout} onDismiss={() => setPanel(null)} />}
        {panel === "notes" && meeting && <NotesPanel code={code} title={meetingTitle} transcript={transcript} useTranscript={useTranscript} onClose={() => setPanel(null)} />}
        {(panel === "participants" || panel === "chat") && (
          <SidePanel
            kind={panel}
            participants={allParticipants}
            waitingParticipants={room.waitingPeers.map(peer => ({ ...peer, isSelf: false }))}
            messages={messages}
            onSendMessage={room.sendChat}
            isHost={room.selfRole === "host"}
            chatEnabled={room.chatEnabled}
            onMuteAll={muteEveryone}
            onRemoveParticipant={removePerson}
            onAdmitParticipant={room.admitParticipant}
            onClose={() => setPanel(null)}
            onInvite={() => setInviteOpen(true)}
            onMore={() => { if (isHost) setPanel("host"); }}
            meetingTitle={room.selfGroup > 0 ? room.breakoutRooms[room.selfGroup - 1] ?? "Breakout Room" : meetingTitle}
            onMuteParticipant={room.muteParticipant}
            onAskStartVideo={room.askStartVideo}
            onMakeHost={room.makeHost}
            onRevokeHost={room.revokeHost}
            isOwner={room.selfOwner}
            onRename={room.rename}
            canRenameSelf={isHost || permissions.rename_self}
            breakoutRooms={room.breakoutRooms}
          />
        )}
      {inviteOpen && meeting && <InviteDialog meeting={meeting} title={meetingTitle} onClose={() => setInviteOpen(false)} onCopied={setNotice} />}
      {confirmEnd && <div className="absolute inset-0 z-30 bg-black/30" onClick={() => setConfirmEnd(false)}><div role="dialog" aria-modal="true" aria-labelledby="end-meeting-heading" onClick={e => e.stopPropagation()} className="absolute bottom-[4.6rem] right-3 w-[250px] rounded-xl bg-neutral-900 p-3 shadow-xl"><h2 id="end-meeting-heading" className="sr-only">End meeting</h2><button type="button" disabled={ending} onClick={endForEveryone} className="mb-2 w-full rounded-lg bg-zoom-work-red px-4 py-2 text-sm font-medium disabled:opacity-60">{ending ? "Ending…" : "End Meeting for All"}</button><button type="button" onClick={leave} className="w-full rounded-lg bg-neutral-800 px-4 py-2 text-sm font-medium hover:bg-neutral-700">Leave Meeting</button></div><div className="absolute bottom-3 right-4 flex items-center gap-5"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={giveFeedback} onChange={event => setGiveFeedback(event.target.checked)} className="accent-blue-500" />Give feedback</label><button type="button" onClick={() => setConfirmEnd(false)} className="rounded-lg bg-neutral-900 px-4 py-2 text-sm">Cancel</button></div></div>}
    </div>
  );
}
