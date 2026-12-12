"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Captions, Grid2X2, Presentation, VideoOff, Users, Heart, Hand, MonitorUp, Shield, MessageSquare, ChevronRight, Info, LayoutGrid, NotebookPen, Settings, ShieldCheck, Sparkles, X } from "lucide-react";
import styles from "./room.module.css";
import HostTools from "@/components/meeting/HostTools";
import Toolbar from "@/components/meeting/Toolbar";
import SidePanel from "@/components/meeting/SidePanel";
import VideoTile from "@/components/meeting/VideoTile";
import CopyInviteButton from "@/components/CopyInviteButton";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { normaliseCodeInput } from "@/lib/format";
import { useWebRtc } from "@/lib/use-webrtc";
import type { ChatMessage, Meeting, RoomParticipant } from "@/lib/types";

type Entry = { name?: string; muted?: boolean; videoOff?: boolean; shareOnly?: boolean };

type PanelKind = "host" | "participants" | "chat" | null;
type QuickPanel = "info" | "security" | "notes" | "ai" | "client" | "more" | "reactions" | "view" | null;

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
  const [cameraError, setCameraError] = useState("");
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const entryRef = useRef<Entry>({});
  const [sharePrompt, setSharePrompt] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [displayName, setDisplayName] = useState("");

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
    onReaction: useCallback((name: string, emoji: string) => setNotice(`${name} reacted ${emoji}`), []),
  });

  // Join (or rejoin after refresh) once the session is known. The backend
  // de-duplicates active participant rows for the same account.
  useEffect(() => {
    if (loading) return;
    if (!user) {
      setError("Could not connect to the meeting server.");
      return;
    }
    const savedEntry = sessionStorage.getItem(`meeting-entry:${code}`);
    if (!savedEntry) {
      router.replace(`/join?code=${code}`);
      return;
    }
    entryRef.current = JSON.parse(savedEntry) as Entry;
    const name = entryRef.current.name || user.name;
    setMuted(Boolean(entryRef.current.muted));
    setVideoOff(Boolean(entryRef.current.videoOff));
    setDisplayName(name);
    setSharePrompt(Boolean(entryRef.current.shareOnly));
    api
      .joinMeeting(code, name)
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
        const wantsAudio = !shareOnly && !entryRef.current.muted;
        if (!wantsVideo && !wantsAudio) {
          setVideoOff(true);
          setMuted(true);
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: wantsVideo,
          audio: wantsAudio,
        });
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

  function toggleMute() {
    applyMute(!muted);
  }

  async function toggleVideo() {
    const next = !videoOff;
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
    // room.setScreenTrack is stable; the room object identity is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.setScreenTrack]);

  async function toggleShare() {
    if (sharing) {
      stopSharing();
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
      stream.getVideoTracks()[0].addEventListener("ended", stopSharing);
    } catch {
      setCameraError("Screen sharing was cancelled or denied.");
    }
  }

  async function leave() {
    roomClosed.current = true;
    try {
      await api.leaveMeeting(code);
    } catch {
      // Leaving locally matters more than recording it; never trap the user.
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    router.push("/wc/home");
  }

  async function endForEveryone() {
    setEnding(true);
    try {
      await api.endMeeting(code);
      roomClosed.current = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      setConfirmEnd(false);
      router.replace("/wc/home");
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Could not end the meeting.");
    } finally {
      setEnding(false);
    }
  }

  if (error) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-zoom-dark px-4 text-center text-white">
        <h1 className="text-xl font-semibold">{error}</h1>
        <Link href="/dashboard" className="rounded-lg bg-zoom-blue px-5 py-2.5 font-semibold hover:bg-blue-700">
          Back to dashboard
        </Link>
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
    isSelf: true,
  };
  const allParticipants: RoomParticipant[] = [
    selfParticipant,
    ...room.peers.map((peer) => ({ ...peer, isSelf: false })),
  ];

  return (
    <div className={styles.room} onPointerMove={revealControls} onPointerDown={revealControls} onKeyDown={revealControls}>
      <div className={styles.conference} data-idle={!controlsActive && !quickPanel && !panel && !confirmEnd} data-docked={Boolean(panel)}>
      <header className="z-10 flex h-12 shrink-0 items-center gap-2 bg-zoom-room-topbar pl-1 pr-5">
        <button type="button" aria-label="Meeting information" onClick={() => setQuickPanel(quickPanel === "info" ? null : "info")} className="rounded p-1 text-white hover:bg-white/10"><Info size={17} aria-hidden /></button>
        <h1 className="min-w-0 flex-1 truncate text-xs font-semibold">{meeting?.type === "instant" ? `${meeting.host_name}'s Zoom Meeting` : meeting?.title ?? "Meeting"}</h1>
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

      {quickPanel && <aside data-room-popover={quickPanel} className={`${quickPanel === "more" ? styles.more : ""} absolute right-3 z-30 w-[min(360px,calc(100vw-24px))] rounded-lg border border-zoom-room-divider bg-zoom-room-panel p-4 shadow-2xl ${quickPanel === "more" ? "bottom-[62px]" : "top-[54px]"}`}>
        <div className={["more", "client", "view"].includes(quickPanel) ? "sr-only focus-within:not-sr-only" : "mb-3 flex items-center justify-between"}><h2 className="font-semibold">{quickPanel === "info" ? "Meeting information" : quickPanel === "security" ? "Enhanced encryption is on" : quickPanel === "notes" ? "My Notes" : quickPanel === "ai" ? "Start Zoom AI" : quickPanel === "reactions" ? "Reactions" : quickPanel === "view" ? "View" : "More"}</h2><button type="button" aria-label="Close" onClick={() => setQuickPanel(null)} className="rounded p-1 text-white/70 hover:bg-white/10"><X className="h-4 w-4" /></button></div>
        {quickPanel === "client" && <><p>Join from Zoom Workplace app for best media quality.</p><button className="mt-3 float-right rounded-full bg-zoom-room-blue px-3 text-xs leading-5" onClick={() => { setQuickPanel(null); setNotice("You are connected through the browser. Desktop switching is unavailable in this demo."); }}>Switch ↗</button></>}
        {quickPanel === "info" && <div className="space-y-3 text-sm"><p>Meeting ID　{code}</p><CopyInviteButton meetingCode={code} /></div>}
        {quickPanel === "view" && <div className="space-y-1 text-sm">{(["Speaker View", "Gallery View", "Multi-speaker View"] as const).map(option => <button key={option} type="button" onClick={() => { setLayout(option); setQuickPanel(null); }} className="flex w-full items-center rounded px-2 py-2 text-left hover:bg-white/10"><span className="w-5">{layout === option ? "✓" : ""}</span>{option}</button>)}<div className="my-2 border-t border-white/15"/><button type="button" onClick={() => setSortMenu(v => !v)}>Sort Gallery By ›</button>{sortMenu && ["Join order", "Display name"].map(order => <button key={order} onClick={() => { setGalleryOrder(order); setSortMenu(false); }}>{galleryOrder === order ? "✓ " : ""}{order}</button>)}<button onClick={() => setGalleryOrder("Join order")}>Follow Host’s Video Order</button><div className="border-t border-white/15"/><button type="button" onClick={() => setHideSelf(value => !value)} className="block w-full rounded px-2 py-2 text-left hover:bg-white/10">{hideSelf ? "Show Self View" : "Hide Self View"}</button><button type="button" onClick={() => setHideNonVideo(value => !value)} className="block w-full rounded px-2 py-2 text-left hover:bg-white/10">{hideNonVideo ? "Show Non-video Participants" : "Hide Non-video Participants"}</button><div className="my-2 border-t border-white/15"/><button type="button" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen(); setQuickPanel(null); }} className="block w-full rounded px-2 py-2 text-left hover:bg-white/10">Fullscreen</button></div>}
        {quickPanel === "security" && <><p className="text-sm leading-5 text-white/60">You are connected to this meeting with enhanced encryption.</p><div className="my-4 flex justify-between border-b border-white/10 pb-3 text-sm"><span className="text-white/60">Encryption</span><span>Enabled</span></div><button onClick={() => { setQuickPanel(null); setPanel("host"); }} className="block py-2 text-sm text-blue-300">Security settings</button></>}
        {quickPanel === "notes" && <><p className="mb-3 text-xs leading-5 text-white/60">Take notes or use meeting transcript to create a personal summary for you.</p><label className="mb-1 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Use meeting transcript<input type="checkbox" checked={useTranscript} onChange={e => setUseTranscript(e.target.checked)} className="accent-blue-500" /></label><label className="mb-4 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm"><span>Auto-start note for<br/> future meetings</span><input type="checkbox" checked={autoNotes} onChange={e => setAutoNotes(e.target.checked)} className="accent-blue-500" /></label><button onClick={() => { setNotice("Notes are ready for this meeting."); setQuickPanel(null); }} className="w-full rounded-full border border-blue-400 px-4 py-2.5 text-sm">Start taking notes</button></>}
        {quickPanel === "ai" && <><label className="mb-1 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Meeting questions<input type="checkbox" checked={aiQuestions} onChange={e => setAiQuestions(e.target.checked)} className="accent-blue-500" /></label><label className="mb-4 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Meeting summary<input type="checkbox" checked={aiSummary} onChange={e => setAiSummary(e.target.checked)} className="accent-blue-500" /></label><button onClick={() => { setNotice("AI processing is unavailable in this demo."); setQuickPanel(null); }} className="w-full rounded-full border border-blue-400 px-4 py-2.5 text-sm">Start Zoom AI</button></>}
        {quickPanel === "reactions" && <div className="grid grid-cols-6 gap-2">{["👏", "👍", "❤️", "😂", "🎉", "☝️"].map(reaction => <button key={reaction} type="button" onClick={() => { room.sendReaction(reaction); setNotice(`You reacted ${reaction}`); setQuickPanel(null); }} className="rounded-lg bg-white/[0.06] p-2 text-xl hover:bg-white/15">{reaction}</button>)}</div>}
        {quickPanel === "more" && <div className="space-y-1 text-sm"><div className={styles.compactActions}>{[...(room.selfRole === "host" ? ["Host tools"] : ["Raise hand"]), "Participants", "Share", "Chat", "React"].map(label => <button key={label} onClick={() => { setQuickPanel(null); if (label === "Participants") setPanel("participants"); if (label === "Chat") setPanel("chat"); if (label === "Host tools") setPanel("host"); if (label === "React") setQuickPanel("reactions"); if (label === "Raise hand") { const next = !handRaised; setHandRaised(next); room.raiseHand(next); } if (label === "Share") void toggleShare(); }}>{label === "Participants" ? <Users/> : label === "Chat" ? <MessageSquare/> : label === "React" ? <Heart/> : label === "Share" ? <MonitorUp/> : label === "Raise hand" ? <Hand/> : <Shield/>}{label}</button>)}</div><div className="grid grid-cols-3 gap-1 text-center text-xs">{([{label: "Show Captions", icon: Captions}, {label: "Breakout Rooms", icon: Grid2X2}, {label: "Whiteboards", icon: Presentation}, {label: "Settings", icon: Settings}, {label: "Stop Incoming Video", icon: VideoOff}]).map(({label, icon: Icon}) => <button key={label} type="button" onClick={() => { if (label === "Settings") setQuickPanel("security"); }} disabled={label !== "Settings"} title={label === "Settings" ? "Meeting settings" : `${label} is unavailable in this meeting`} className="flex min-h-[62px] flex-col items-center justify-center gap-1 rounded p-1 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"><Icon size={16} strokeWidth={1.7} aria-hidden /><span>{label}</span></button>)}</div><div className="mt-2 border-t border-white/15 pt-2 text-center text-xs text-white/65">Reset to default <button type="button" onClick={() => setNotice("Meeting controls are set to default.")} className="ml-2 text-[#2d8cff]">Reset</button></div></div>}
      </aside>}

      {sharePrompt && meeting && (
        <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-800 px-3 py-2 text-sm text-white">
          <span>Your camera is off. Choose what to share.</span>
          <button type="button" onClick={toggleShare} className="rounded-lg bg-zoom-blue px-3 py-1.5 font-semibold">Choose screen</button>
        </div>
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

      {room.selfAdmission === "waiting" ? <div className="grid min-h-0 flex-1 place-items-center bg-zoom-room-bg text-center text-white"><div><div className="mx-auto mb-5 size-10 animate-spin rounded-full border-4 border-white/20 border-t-blue-400"/><h2 className="text-xl font-medium">Please wait for the host to admit you</h2><p className="mt-2 text-sm text-white/55">You’re in the waiting room.</p><button onClick={leave} className="mt-6 rounded-lg bg-white/10 px-4 py-2 text-sm">Leave meeting</button></div></div> : <div className={styles.stage} onPointerEnter={() => { if (quickPanel === "notes" || quickPanel === "ai") setQuickPanel(null); }}>
        <main className="flex min-w-0 flex-1 items-center justify-center overflow-hidden bg-zoom-room-bg p-0">
          <div
            className={`grid h-full w-full items-stretch gap-2 ${room.peers.length === 0 ? "aspect-video max-h-full max-w-[177.778dvh] grid-cols-1 grid-rows-1" : layout === "Speaker View" ? "grid-cols-1 overflow-y-auto p-2" : "grid-cols-1 overflow-y-auto p-2 md:grid-cols-2"}`}
          >
            {!hideSelf && (sharing && screenStream ? (
              <VideoTile
                stream={screenStream}
                name={`${displayName || "You"} is sharing`}
                muted={muted}
                videoOff={false}
                fill={room.peers.length === 0}
              />
            ) : (
              <VideoTile
                stream={localStream}
                name={displayName || user?.name || "You"}
                muted={muted}
                videoOff={videoOff}
                isLocal
                fill={room.peers.length === 0}
              />
            ))}
            {room.peers.filter(peer => !hideNonVideo || !peer.videoOff).sort((a, b) => galleryOrder === "Display name" ? a.displayName.localeCompare(b.displayName) : 0).map((peer) => (
              <VideoTile
                key={peer.peerId}
                stream={room.remoteStreams[peer.peerId] ?? null}
                name={peer.displayName}
                muted={peer.muted}
                videoOff={peer.videoOff}
              />
            ))}
          </div>
        </main>


      </div>
      }

      {room.selfAdmission === "admitted" && <Toolbar
        muted={muted}
        videoOff={videoOff}
        sharing={sharing}
        participantCount={allParticipants.length}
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
        <HostTools open={panel === "host" && room.selfRole === "host"} onClose={() => setPanel(null)} onMuteAll={room.muteAll} waitingRoom={room.waitingRoom} locked={room.locked} chatEnabled={room.chatEnabled} onToggleWaitingRoom={room.setWaitingRoom} onToggleLocked={room.setMeetingLocked} onToggleChat={room.setChatPermission} />
        {panel && panel !== "host" && (
          <SidePanel
            kind={panel}
            participants={allParticipants}
            waitingParticipants={room.waitingPeers.map(peer => ({ ...peer, isSelf: false }))}
            messages={messages}
            onSendMessage={room.sendChat}
            isHost={room.selfRole === "host"}
            chatEnabled={room.chatEnabled}
            onMuteAll={room.muteAll}
            onRemoveParticipant={room.removeParticipant}
            onAdmitParticipant={room.admitParticipant}
            onClose={() => setPanel(null)}
            onInvite={() => { void navigator.clipboard.writeText(`${window.location.origin}/join?code=${code}`).then(() => setNotice("Invite link copied."), () => setNotice("Could not copy the invite link.")); }}
            onMore={() => { if (room.selfRole === "host") setPanel("host"); }}
            meetingTitle={meeting?.type === "instant" ? `${meeting.host_name}'s Zoom Meeting` : meeting?.title ?? "Meeting Group Chat"}
          />
        )}
      {confirmEnd && <div className="absolute inset-0 z-30 bg-black/30" onClick={() => setConfirmEnd(false)}><div role="dialog" aria-modal="true" aria-labelledby="end-meeting-heading" onClick={e => e.stopPropagation()} className="absolute bottom-[4.6rem] right-3 w-[250px] rounded-xl bg-neutral-900 p-3 shadow-xl"><h2 id="end-meeting-heading" className="sr-only">End meeting</h2><button type="button" disabled={ending} onClick={endForEveryone} className="mb-2 w-full rounded-lg bg-zoom-work-red px-4 py-2 text-sm font-medium disabled:opacity-60">{ending ? "Ending…" : "End Meeting for All"}</button><button type="button" onClick={leave} className="w-full rounded-lg bg-neutral-800 px-4 py-2 text-sm font-medium hover:bg-neutral-700">Leave Meeting</button></div><div className="absolute bottom-3 right-4 flex items-center gap-5"><label className="flex items-center gap-2 text-xs"><input type="checkbox" className="accent-blue-500" />Give feedback</label><button type="button" onClick={() => setConfirmEnd(false)} className="rounded-lg bg-neutral-900 px-4 py-2 text-sm">Cancel</button></div></div>}
    </div>
  );
}
