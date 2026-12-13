"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UserPlus, Captions, Grid2X2, Presentation, VideoOff, Users, Heart, Hand, MonitorUp, Shield, MessageSquare, Info, LayoutGrid, NotebookPen, Settings, ShieldCheck, Sparkles, X, Check, Turtle, Rabbit, Coffee } from "lucide-react";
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
import { useRoom } from "@/lib/use-room";
import { useCaptions } from "@/lib/use-captions";
import { useActiveSpeaker } from "@/lib/use-active-speaker";
import { summarise } from "@/lib/summary";
import type { CaptionLine, ChatMessage, Meeting, RoomParticipant, WhiteboardStroke } from "@/lib/types";

type Entry = { name?: string; muted?: boolean; videoOff?: boolean; shareOnly?: boolean; passcode?: string; pwd?: string };

type PanelKind = "host" | "participants" | "chat" | "breakout" | "notes" | null;
type QuickPanel = "info" | "security" | "notes" | "ai" | "client" | "more" | "reactions" | "view" | null;

/** A short two-note chime, like Zoom's waiting-room alert. */
type ExitKind = "left" | "host-ended" | "removed" | "ended-by-you" | "idle" | "host-disconnected" | "single" | "max-duration";

/** Capture size by device class: phones and data-saver start small. */
function cameraConstraints(settings?: import("@/lib/settings").UserSettings | null): MediaTrackConstraints {
  const deviceId = settings?.camera_id ? { deviceId: { exact: settings.camera_id } } : {};
  if (settings?.data_saver) return { ...deviceId, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15, max: 15 } };
  const smallScreen = typeof window !== "undefined" && window.innerWidth < 768;
  if (smallScreen) return { ...deviceId, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 24 } };
  return { ...deviceId, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
}

const EXIT_COPY: Record<ExitKind, { heading: string; body: string }> = {
  left: { heading: "You left the meeting", body: "You can rejoin while the meeting is still running, or head back home." },
  "host-ended": { heading: "The host ended the meeting", body: "The host ended this meeting for everyone." },
  removed: { heading: "You were removed from the meeting", body: "The host removed you from this meeting." },
  "ended-by-you": { heading: "You ended the meeting", body: "You ended this meeting for everyone." },
  idle: { heading: "This meeting ended", body: "The meeting ended because it was inactive." },
  "host-disconnected": { heading: "This meeting ended", body: "The meeting ended because the host disconnected." },
  single: { heading: "This meeting ended", body: "The meeting ended because only one person remained." },
  "max-duration": { heading: "This meeting ended", body: "The meeting reached its maximum duration." },
};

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
  // Post-meeting screen: leaving, being removed, or the meeting ending
  // lands here with an explanation instead of an instant redirect home.
  const [exitState, setExitState] = useState<{ kind: ExitKind; message?: string } | null>(null);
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
  const [layout, setLayout] = useState<"Speaker View" | "Gallery View" | "Multi-speaker View">("Speaker View");
  const [hideSelf, setHideSelf] = useState(false);
  const [hideNonVideo, setHideNonVideo] = useState(false);
  const [error, setError] = useState("");
  // Notices are toasts: they fade on their own after a few seconds
  // instead of sitting on screen until dismissed. The timestamp lets
  // a fresh notice restart the clock.
  const [noticeState, setNoticeState] = useState<{ text: string; at: number }>({ text: "", at: 0 });
  const notice = noticeState.text;
  const setNotice = useCallback((text: string) => setNoticeState({ text, at: Date.now() }), []);
  useEffect(() => {
    if (!noticeState.text) return;
    const at = noticeState.at;
    const timer = setTimeout(() => {
      setNoticeState(current => (current.at === at ? { text: "", at: 0 } : current));
    }, 7000);
    return () => clearTimeout(timer);
  }, [noticeState]);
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
    }), 10000);
  }, []);
  // Floating reaction stream (bottom-right, over video and share alike).
  // Every reaction gets its own floating item, so a burst of reactions
  // stacks instead of overwriting the previous one.
  const [reactionDisplay, setReactionDisplay] = useState<"full" | "compact" | "hidden">(() => {
    try { return (localStorage.getItem("zoomclone-reaction-display") as "full" | "compact" | "hidden") || "full"; } catch { return "full"; }
  });
  const [handChime, setHandChime] = useState(() => {
    try { return localStorage.getItem("zoomclone-hand-chime") !== "off"; } catch { return true; }
  });
  // Account settings (Settings page) drive the room defaults.
  const [userSettings, setUserSettings] = useState<import("@/lib/settings").UserSettings | null>(null);
  const settingsRef = useRef<import("@/lib/settings").UserSettings | null>(null);
  settingsRef.current = userSettings;
  const [stageBlurred, setStageBlurred] = useState(false);
  const [whiteboardPending, setWhiteboardPending] = useState(false);
  const [aiRequestFrom, setAiRequestFrom] = useState<string | null>(null);
  const [catchUpDismissed, setCatchUpDismissed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    api.getSettings().then(result => {
      if (cancelled) return;
      const loaded = result.settings;
      setUserSettings(loaded);
      setReactionDisplay(loaded.reactions_display);
      setHandChime(loaded.hand_chime);
      setHideNonVideo(loaded.hide_non_video_default);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  // Blur the stage while the tab is hidden (Settings > General).
  useEffect(() => {
    if (!userSettings?.blur_when_hidden) return;
    const onVisibility = () => setStageBlurred(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [userSettings?.blur_when_hidden]);
  const [streamItems, setStreamItems] = useState<{ id: number; emoji: string; name: string; offset: number }[]>([]);
  // Join/leave toasts (Zoom-style, top of the stage, auto-expire).
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const toastCounter = useRef(0);
  const pushToast = useCallback((text: string) => {
    const id = ++toastCounter.current;
    setToasts(current => [...current.slice(-2), { id, text }]);
    setTimeout(() => setToasts(current => current.filter(item => item.id !== id)), 4000);
  }, []);
  const streamCounter = useRef(0);
  const reactionDisplayRef = useRef(reactionDisplay);
  reactionDisplayRef.current = reactionDisplay;
  const pushReactionStream = useCallback((emoji: string, name: string, bySelf: boolean) => {
    const mode = reactionDisplayRef.current;
    if (mode === "hidden" && !bySelf) return;
    const id = ++streamCounter.current;
    const offset = (id % 5) * 14;
    setStreamItems(current => [...current.slice(-24), { id, emoji, name, offset }]);
    setTimeout(() => setStreamItems(current => current.filter(item => item.id !== id)), mode === "compact" ? 1700 : 4300);
  }, []);
  const [handAlert, setHandAlert] = useState<{ peerId: string; name: string } | null>(null);
  // Breakout invitation: "Later" hides the prompt but the join
  // affordance stays until the assignment is accepted or withdrawn.
  const [breakoutInviteDismissed, setBreakoutInviteDismissed] = useState(false);
  const [closingSeconds, setClosingSeconds] = useState<number | null>(null);
  // Idle-policy countdowns from the server (epoch ms deadlines).
  const [idleEndsAt, setIdleEndsAt] = useState<number | null>(null);
  const [singleEndsAt, setSingleEndsAt] = useState<number | null>(null);
  const [maxEndsAt, setMaxEndsAt] = useState<number | null>(null);
  const [countdownNow, setCountdownNow] = useState(Date.now());
  const [askUnmuteFrom, setAskUnmuteFrom] = useState<string | null>(null);
  const isHostRef = useRef(false);
  const handChimeRef = useRef(handChime);
  handChimeRef.current = handChime;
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
  const room = useRoom({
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
      setExitState({ kind: "removed", message });
    }, []),
    onMeetingEnded: useCallback((reason: string) => {
      roomClosed.current = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      const kinds: Record<string, ExitKind> = {
        "host-ended": "host-ended",
        "host-disconnected": "host-disconnected",
        idle: "idle",
        single: "single",
        "max-duration": "max-duration",
      };
      setExitState({ kind: kinds[reason] ?? "host-ended" });
    }, []),
    onLocked: useCallback(() => setError("This meeting is locked. Ask the host to unlock it, then try again."), []),
    onError: useCallback((message: string, code?: string) => {
      // The waiting screen already says this; a banner repeating it
      // used to linger after the host admitted the participant.
      if (code === "waiting") return;
      setNotice(message);
    }, [setNotice]),
    onReactionShown: showReaction,
    onReaction: useCallback((name: string, emoji: string) => pushReactionStream(emoji, name, false), [pushReactionStream]),
    onHandRaised: useCallback((peerId: string, raised: boolean, name: string) => {
      if (!isHostRef.current) return;
      if (raised) {
        setHandAlert({ peerId, name });
        if (handChimeRef.current) playChime();
      } else {
        setHandAlert(current => (current?.peerId === peerId ? null : current));
      }
    }, []),
    onHandLowered: useCallback(() => setNotice("The host lowered your hand."), []),
    onFeedbackCleared: useCallback(() => {
      setReactions({});
      setHandAlert(null);
      setNotice("The host cleared all feedback.");
    }, []),
    onAskUnmute: useCallback((fromName: string) => setAskUnmuteFrom(fromName), []),
    // Anything noticed while waiting is stale once admitted.
    onAdmitted: useCallback(() => setNotice(""), [setNotice]),
    onIdleWarning: useCallback((_seconds: number, endsAt: number) => setIdleEndsAt(endsAt), []),
    onIdleCancelled: useCallback(() => setIdleEndsAt(null), []),
    onSingleWarning: useCallback((endsAt: number) => setSingleEndsAt(endsAt), []),
    onSingleCancelled: useCallback(() => setSingleEndsAt(null), []),
    onMaxWarning: useCallback((endsAt: number) => setMaxEndsAt(endsAt), []),
    onPeerWaiting: useCallback((name: string) => {
      setWaitingAlert(name);
      if (settingsRef.current?.waiting_chime !== false) playChime();
    }, []),
    onPeerJoined: useCallback((name: string) => pushToast(`${name} joined the meeting`), [pushToast]),
    onPeerLeft: useCallback((name: string, removed: boolean) => pushToast(removed ? `${name} was removed from the meeting` : `${name} left the meeting`), [pushToast]),
    onAiRequested: useCallback((name: string) => setAiRequestFrom(name), []),
    onAiRequestSent: useCallback(() => setNotice("AI summary requested. The host can start it from the AI panel."), [setNotice]),
    onWhiteboardShare: useCallback((enabled: boolean, byName: string, bySelf: boolean) => {
      if (!enabled) {
        setWhiteboardOpen(false);
        setWhiteboardPending(false);
      } else if (bySelf || settingsRef.current?.whiteboard_auto_open) {
        setWhiteboardOpen(true);
        setWhiteboardPending(false);
      } else {
        // Settings: shared whiteboards open only when the viewer asks.
        setWhiteboardPending(true);
      }
      if (!bySelf && byName) setNotice(enabled ? `${byName} started sharing a whiteboard.` : `${byName} stopped sharing the whiteboard.`);
    }, []),
    onCaption: useCallback((peerId: string, name: string, text: string, final: boolean) => addCaption(peerId, name, text, final), [addCaption]),
    onWhiteboardStroke: useCallback((stroke: WhiteboardStroke) => setStrokes(current => [...current, stroke]), []),
    onWhiteboardReset: useCallback((next: WhiteboardStroke[]) => setStrokes(next), []),
    onShareStopped: useCallback((message: string) => { stopShareRef.current(); setNotice(message); }, [setNotice]),
    onForceMute: useCallback((message: string) => { applyMute(true); setNotice(message); }, [applyMute, setNotice]),
    onForceVideoOff: useCallback((message: string) => {
      streamRef.current?.getVideoTracks().forEach(track => (track.enabled = false));
      setVideoOff(true);
      setNotice(message);
    }, [setNotice]),
    onAskStartVideo: useCallback((fromName: string) => setNotice(`${fromName} is asking you to start your video.`), [setNotice]),
    onRenamed: useCallback((name: string) => setDisplayName(name), []),
    onBreakoutMessage: useCallback((fromName: string, text: string) => setNotice(`Message from ${fromName}: ${text}`), [setNotice]),
    onBreakoutMoved: useCallback((_group: number, roomName: string) => { setNotice(`You joined ${roomName}.`); setCaptionLines([]); setMessages([]); }, [setNotice]),
    onPasscodeRotated: useCallback((passcode: string, numericPasscode: string, invitePwd: string) => {
      setMeeting(current => current ? { ...current, passcode, numeric_passcode: numericPasscode, invite_pwd: invitePwd, has_passcode: true } : current);
      setNotice("The meeting passcode was changed because a participant was removed. Share the new invite from Meeting information.");
    }, [setNotice]),
  });

  useEffect(() => {
    if (userSettings) room.setDataSaver(userSettings.data_saver);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userSettings?.data_saver]);

  // Hand state lives in the room hook (the server restores it across
  // reconnects), so the toolbar, More menu and Reactions panel all
  // read the same toggle.
  const handRaised = room.selfHandRaised;
  const toggleHand = useCallback(() => {
    room.raiseHand(!room.selfHandRaised);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.selfHandRaised, room.raiseHand]);

  // Zoom keyboard shortcuts: Alt+A mute, Alt+V video, Alt+Y hand,
  // Alt+H chat, Alt+S share.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      const key = event.key.toLowerCase();
      if (key === "y") {
        event.preventDefault();
        toggleHand();
      } else if (key === "a") {
        event.preventDefault();
        toggleMuteRef.current();
      } else if (key === "v") {
        event.preventDefault();
        toggleVideoRef.current();
      } else if (key === "h") {
        event.preventDefault();
        setPanel(current => (current === "chat" ? null : "chat"));
      } else if (key === "s") {
        event.preventDefault();
        shareRef.current();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggleHand]);

  // The host's raised-hand popup dismisses itself.
  useEffect(() => {
    if (!handAlert) return;
    const timer = setTimeout(() => setHandAlert(null), 10000);
    return () => clearTimeout(timer);
  }, [handAlert]);

  // A new breakout assignment re-shows the invitation prompt.
  useEffect(() => { setBreakoutInviteDismissed(false); }, [room.selfAssignedGroup]);

  // Breakout closing countdown (the server returns everyone at zero).
  const breakoutClosingEndsAt = room.breakoutClosingEndsAt;
  useEffect(() => {
    if (!breakoutClosingEndsAt) {
      setClosingSeconds(null);
      return;
    }
    const tick = () => setClosingSeconds(Math.max(0, Math.ceil((breakoutClosingEndsAt - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [breakoutClosingEndsAt]);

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
  isHostRef.current = isHost;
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
  }, [captionsOn, isHost, permissions.captions, setNotice]);

  // Settings: captions on by default once connected.
  const captionsDefaultApplied = useRef(false);
  useEffect(() => {
    if (captionsDefaultApplied.current || !userSettings || !room.connected) return;
    captionsDefaultApplied.current = true;
    if (userSettings.captions_default && captions.supported && (isHost || permissions.captions)) {
      setCaptionsOn(true);
    }
  }, [userSettings, room.connected, captions.supported, isHost, permissions.captions]);

  // Settings: soft join/leave sounds.
  const peerCountRef = useRef<number | null>(null);
  useEffect(() => {
    const count = room.peers.length;
    if (peerCountRef.current !== null && count !== peerCountRef.current && settingsRef.current?.join_leave_sounds) {
      playChime();
    }
    peerCountRef.current = count;
  }, [room.peers.length]);

  // Settings: AI summary auto-starts when the first caption arrives.
  useEffect(() => {
    if (userSettings?.ai_summary_auto_start && transcript.length > 0 && !aiStarted) {
      setAiStarted(true);
    }
  }, [userSettings?.ai_summary_auto_start, transcript.length, aiStarted]);

  // "Stop Incoming Video": stop rendering every remote camera locally.
  useEffect(() => {
    Object.values(room.remoteStreams).forEach(stream => stream.getVideoTracks().forEach(track => (track.enabled = !stopIncoming)));
  }, [room.remoteStreams, stopIncoming]);

  // The SFU was unreachable and the session fell back to direct
  // peer-to-peer media; say so once, plainly.
  useEffect(() => {
    if (room.directMode) {
      setNotice("Connected via direct mode — the media server is unreachable, so this call runs peer-to-peer. It works best with a few participants.");
    }
  }, [room.directMode, setNotice]);

  useEffect(() => {
    Object.entries(room.linkStates).forEach(([peerId, state]) => {
      if (state !== "failed" || failedNoticeRef.current.has(peerId)) return;
      failedNoticeRef.current.add(peerId);
      const peer = room.peers.find(item => item.peerId === peerId);
      setNotice(`Couldn't connect audio and video with ${peer?.displayName ?? "a participant"}. ${room.relayAvailable ? "Their network is blocking the call; ask them to try another network." : "This server has no TURN relay configured, which some networks need."}`);
    });
  }, [room.linkStates, room.peers, room.relayAvailable, setNotice]);

  const activeSpeaker = useActiveSpeaker({ ...room.remoteStreams, [room.selfPeerId ?? "self"]: muted ? null : localStream });

  // Feed the activity heartbeat: speaking counts as meeting activity.
  const setSpeaking = room.setSpeaking;
  useEffect(() => {
    setSpeaking(activeSpeaker === (room.selfPeerId ?? "self") && !muted);
  }, [activeSpeaker, muted, room.selfPeerId, setSpeaking]);
  const setActiveSpeaker = room.setActiveSpeaker;
  useEffect(() => {
    setActiveSpeaker(activeSpeaker);
  }, [activeSpeaker, setActiveSpeaker]);

  // One ticker drives every countdown banner.
  useEffect(() => {
    if (!idleEndsAt && !singleEndsAt && !maxEndsAt) return;
    const timer = setInterval(() => setCountdownNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [idleEndsAt, singleEndsAt, maxEndsAt]);
  const secondsLeft = (endsAt: number | null) => endsAt === null ? null : Math.max(0, Math.ceil((endsAt - countdownNow) / 1000));

  // After speaking with your hand up, Zoom counts down to lower it.
  // Speaking for a couple of seconds arms the countdown when you stop;
  // "Keep raised" cancels it for this raise.
  const [autoLowerIn, setAutoLowerIn] = useState<number | null>(null);
  const speakingSinceRef = useRef<number | null>(null);
  const autoLowerDoneRef = useRef(false);
  useEffect(() => {
    if (!handRaised || settingsRef.current?.auto_lower_hand === false) {
      speakingSinceRef.current = null;
      autoLowerDoneRef.current = false;
      setAutoLowerIn(null);
      return;
    }
    const speaking = activeSpeaker === (room.selfPeerId ?? "self") && !muted;
    if (speaking) {
      speakingSinceRef.current ??= Date.now();
      return;
    }
    if (speakingSinceRef.current && Date.now() - speakingSinceRef.current >= 2000 && !autoLowerDoneRef.current) {
      setAutoLowerIn(5);
    }
    speakingSinceRef.current = null;
  }, [activeSpeaker, handRaised, muted, room.selfPeerId]);
  const raiseHand = room.raiseHand;
  useEffect(() => {
    if (autoLowerIn === null) return;
    if (autoLowerIn <= 0) {
      setAutoLowerIn(null);
      raiseHand(false);
      setNotice("Your hand was lowered.");
      return;
    }
    const timer = setTimeout(() => setAutoLowerIn(value => (value === null ? null : value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [autoLowerIn, raiseHand, setNotice]);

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
    setMuted(Boolean(entryRef.current.muted ?? settingsRef.current?.join_muted));
    setVideoOff(Boolean(entryRef.current.videoOff ?? settingsRef.current?.join_video_off));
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
        const joinMuted = Boolean(entryRef.current.muted ?? settingsRef.current?.join_muted);
        const joinVideoOff = Boolean(entryRef.current.videoOff ?? settingsRef.current?.join_video_off);
        const wantsVideo = !shareOnly && !joinVideoOff;
        const audioConstraints: MediaTrackConstraints | boolean = settingsRef.current?.mic_id
          ? { deviceId: { exact: settingsRef.current.mic_id } }
          : true;
        // The microphone is always opened (just disabled while muted), so
        // "Unmute" works instantly without a second permission prompt.
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: wantsVideo ? cameraConstraints(settingsRef.current) : false, audio: audioConstraints });
          stream.getVideoTracks().forEach(track => { track.contentHint = "motion"; });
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
        // Honour the join page options (or Settings join defaults):
        // start muted / camera-off.
        if (joinMuted) {
          stream.getAudioTracks().forEach((track) => (track.enabled = false));
        }
        if (joinVideoOff) {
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
    // A host Ask to Unmute overrides the unmute-self permission once
    // (the server grants the same one-time allowance).
    if (muted && !isHost && !permissions.unmute_self && !askUnmuteFrom) {
      setNotice("The host has disabled unmuting for participants.");
      return;
    }
    if (muted) setAskUnmuteFrom(null);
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
        const camera = await navigator.mediaDevices.getUserMedia({ video: cameraConstraints(settingsRef.current) });
        camera.getVideoTracks().forEach(track => { track.contentHint = "motion"; });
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

  const toggleMuteRef = useRef(() => void toggleMute());
  toggleMuteRef.current = () => void toggleMute();
  const toggleVideoRef = useRef(() => void toggleVideo());
  toggleVideoRef.current = () => void toggleVideo();
  const shareRef = useRef(() => void toggleShare());
  shareRef.current = () => void toggleShare();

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
      // Screen text stays readable at 15fps; the cap keeps a share
      // from starving everyone's camera on weak uplinks.
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 15 } } });
      stream.getVideoTracks().forEach(track => { track.contentHint = "detail"; });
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
    // Land on the exit screen; Rejoin there restores the entry.
    setExitState({ kind: "left" });
  }

  function rejoin() {
    if (entryRef.current) {
      sessionStorage.setItem(`meeting-entry:${code}`, JSON.stringify(entryRef.current));
    }
    window.location.assign(`/meeting/${code}`);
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
      setExitState({ kind: "ended-by-you" });
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Could not end the meeting.");
    } finally {
      setEnding(false);
    }
  }

  if (exitState) {
    return (
      <ExitScreen
        kind={exitState.kind}
        message={exitState.message}
        meetingTitle={meeting?.type === "instant" ? `${meeting.host_name}'s Zoom Meeting` : meeting?.title ?? "Meeting"}
        code={code}
        giveFeedback={giveFeedback && room.roomPolicies.feedbackEnabled}
        onRejoin={exitState.kind === "left" ? rejoin : undefined}
        onHome={() => router.push("/wc/home")}
      />
    );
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
    handOrder: room.selfHandOrder,
    feedback: room.selfFeedback,
    reaction: reactions[room.selfPeerId ?? "self"] ?? null,
    admission: room.selfAdmission,
    group: room.selfGroup,
    assignedGroup: room.selfAssignedGroup,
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
    : <VideoTile key={selfTileId} stream={localStream} name={displayName || user?.name || "You"} muted={muted} videoOff={videoOff} isLocal mirrored={userSettings?.mirror_video !== false} fill={fill} speaking={activeSpeaker === selfTileId && !muted} handRaised={handRaised} feedback={room.selfFeedback} quality={room.selfLinkQuality} status={room.selfVideoPausedWeak ? "Video paused to keep audio clear" : undefined} reaction={reactions[selfTileId]} />;
  const peerTile = (peer: (typeof roomPeers)[number], fill: boolean) => (
    <VideoTile
      key={peer.peerId}
      stream={peer.sharing ? (room.remoteShareStreams[peer.peerId] ?? room.remoteStreams[peer.peerId] ?? null) : room.remoteStreams[peer.peerId] ?? null}
      attachVideo={room.attachVideo ? (element) => room.attachVideo!(peer.peerId, peer.sharing ? "screen" : "camera", element) : undefined}
      attachKey={`${peer.peerId}:${peer.sharing ? "screen" : "camera"}:${room.trackVersion[peer.peerId] ?? 0}`}
      name={peer.sharing ? `${peer.displayName} is sharing` : peer.displayName}
      muted={peer.muted}
      videoOff={peer.videoOff && !peer.sharing || stopIncoming}
      contain={peer.sharing}
      fill={fill}
      speaking={activeSpeaker === peer.peerId}
      handRaised={peer.handRaised}
      feedback={peer.feedback}
      quality={room.linkQuality[peer.peerId]}
      leaving={peer.leaving}
      reaction={reactions[peer.peerId]}
      status={room.linkStates[peer.peerId] === "failed" ? "Can't connect audio and video" : room.peerPausedByReceiver[peer.peerId] ? "Video paused — weak connection" : room.linkStates[peer.peerId] === "connecting" && room.connected ? "Connecting audio and video…" : undefined}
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
    if (!isHost && !permissions.whiteboard_share) {
      setNotice("Only the host can share a whiteboard.");
      return;
    }
    setWhiteboardOpen(true);
    room.shareWhiteboard(true);
  }
  let stage: React.ReactNode;
  if (whiteboardOpen) {
    stage = <div className="flex h-full w-full gap-2 p-2"><div className="flex min-w-0 flex-1 flex-col gap-2">{isHost ? <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-lg bg-zoom-room-panel px-3 py-2 text-sm text-white"><span className="font-semibold">Whiteboard</span><label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={permissions.whiteboard} onChange={event => room.updatePermissions({ whiteboard: event.target.checked })} className="accent-zoom-room-blue" />Allow participants to draw</label><label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={permissions.whiteboard_share} onChange={event => room.updatePermissions({ whiteboard_share: event.target.checked })} className="accent-zoom-room-blue" />Allow participants to open whiteboard</label></div> : !permissions.whiteboard && <p className="rounded-lg bg-zoom-room-panel px-3 py-2 text-sm text-white/70">You can view this whiteboard. Drawing is off — the host can turn on “Allow participants to draw”.</p>}<div className="min-h-0 flex-1"><Whiteboard strokes={strokes} canDraw={isHost || permissions.whiteboard} canClear={isHost || (whiteboardMine && permissions.whiteboard)} onStroke={stroke => { setStrokes(current => [...current, stroke]); room.sendStroke(stroke); }} onClear={() => { setStrokes([]); room.clearWhiteboard(); }} onClose={closeWhiteboard} /></div></div><div className="hidden w-48 shrink-0 flex-col gap-2 overflow-y-auto lg:flex">{!hideSelf && <div className="h-28 shrink-0">{selfTile(true)}</div>}{roomPeers.map(peer => <div key={peer.peerId} className="h-28 shrink-0">{peerTile(peer, true)}</div>)}</div></div>;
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

  // Breakout rooms are out of scope for this assessment clone: the
  // entry stays visible but dimmed and non-interactive.
  const breakoutsAvailable = false;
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
      onSelect: () => undefined,
      disabled: !breakoutsAvailable,
      title: "Not included in this assessment clone",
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

  // Host settings decide who may see the AI summary / questions.
  const summaryAudienceAllows =
    room.roomPolicies.aiSummaryShare === "everyone" ||
    (room.roomPolicies.aiSummaryShare === "hosts" && isHost) ||
    (room.roomPolicies.aiSummaryShare === "host_only" && Boolean(meeting?.is_host));
  const showSummary = aiSummary && (isHost || permissions.ai_summary) && summaryAudienceAllows;
  const showQuestions =
    aiQuestions &&
    (isHost || permissions.ai_questions) &&
    (room.roomPolicies.aiQuestionsWho === "everyone" || isHost);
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
        {quickPanel === "client" && <><p>Join from Zoom Workplace app for best media quality.</p><button className="mt-3 float-right rounded-full bg-zoom-room-blue px-3 text-xs leading-5" onClick={() => { setQuickPanel(null); setNotice("You're in the browser meeting. Audio, video, sharing, chat, captions and whiteboard all work here."); }}>Switch ↗</button></>}
        {quickPanel === "info" && meeting && <MeetingInfo meeting={meeting} title={meetingTitle} participantId={room.selfPeerId} isHost={isHost} />}
        {quickPanel === "view" && <div className="space-y-1 text-sm">{(["Speaker View", "Gallery View", "Multi-speaker View"] as const).map(option => <button key={option} type="button" onClick={() => { setLayout(option); setQuickPanel(null); }} className="flex w-full items-center rounded px-2 py-2 text-left hover:bg-white/10"><span className="w-5">{layout === option ? "✓" : ""}</span>{option}</button>)}<div className="my-2 border-t border-white/15"/><button type="button" onClick={() => setSortMenu(v => !v)}>Sort Gallery By ›</button>{sortMenu && ["Join order", "Display name", "Host first"].map(order => <button key={order} onClick={() => { setGalleryOrder(order); setSortMenu(false); }}>{galleryOrder === order ? "✓ " : ""}{order}</button>)}<button onClick={() => { setGalleryOrder("Host first"); setSortMenu(false); }}>Follow Host’s Video Order</button><div className="border-t border-white/15"/><button type="button" onClick={() => setHideSelf(value => !value)} className="block w-full rounded px-2 py-2 text-left hover:bg-white/10">{hideSelf ? "Show Self View" : "Hide Self View"}</button><button type="button" onClick={() => setHideNonVideo(value => !value)} className="block w-full rounded px-2 py-2 text-left hover:bg-white/10">{hideNonVideo ? "Show Non-video Participants" : "Hide Non-video Participants"}</button><label className="flex cursor-pointer items-center justify-between rounded px-2 py-2 hover:bg-white/10">Data Saver<span className="text-xs text-white/55">lower quality, speaker video only</span><input type="checkbox" checked={room.dataSaver} onChange={event => room.setDataSaver(event.target.checked)} className="accent-blue-500" /></label><div className="my-2 border-t border-white/15"/><button type="button" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => setNotice("Fullscreen is unavailable in this browser.")); setQuickPanel(null); }} className="block w-full rounded px-2 py-2 text-left hover:bg-white/10">Fullscreen</button></div>}
        {quickPanel === "security" && <><p className="text-sm leading-5 text-white/60">Audio and video are encrypted in transit (WebRTC DTLS-SRTP). Chat, captions, whiteboard and signaling pass through this app server, so this is not end-to-end encryption.</p><div className="my-4 space-y-2 border-b border-white/10 pb-3 text-sm"><div className="flex justify-between"><span className="text-white/60">Media encryption</span><span>DTLS-SRTP</span></div><div className="flex justify-between"><span className="text-white/60">End-to-end encryption</span><span>Not available</span></div><div className="flex justify-between"><span className="text-white/60">Waiting room</span><span>{room.waitingRoom ? "On" : "Off"}</span></div><div className="flex justify-between"><span className="text-white/60">Meeting lock</span><span>{room.locked ? "Locked" : "Unlocked"}</span></div></div>{isHost ? <button onClick={() => { setQuickPanel(null); setPanel("host"); }} className="block py-2 text-sm text-blue-300">Security settings</button> : <p className="text-xs text-white/50">Only the host can change security settings.</p>}</>}
        {quickPanel === "notes" && <><p className="mb-3 text-xs leading-5 text-white/60">Take notes or use meeting transcript to create a personal summary for you.</p><label className="mb-1 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Use meeting transcript<input type="checkbox" checked={useTranscript} onChange={e => setUseTranscript(e.target.checked)} className="accent-blue-500" /></label><label className="mb-4 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm"><span>Auto-start note for<br/> future meetings</span><input type="checkbox" checked={autoNotes} onChange={e => setAutoNotes(e.target.checked)} className="accent-blue-500" /></label>{!isHost && !permissions.notes ? <p className="text-center text-xs text-white/60">The host has turned off My Notes for participants.</p> : <button onClick={() => { setQuickPanel(null); setPanel("notes"); if (useTranscript && !captionsOn && (isHost || permissions.captions) && captions.supported) setCaptionsOn(true); }} className="w-full rounded-full border border-blue-400 px-4 py-2.5 text-sm">Start taking notes</button>}</>}
        {quickPanel === "ai" && <><label className="mb-1 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Meeting questions<input type="checkbox" checked={aiQuestions} onChange={e => setAiQuestions(e.target.checked)} className="accent-blue-500" /></label><label className="mb-4 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Meeting summary<input type="checkbox" checked={aiSummary} onChange={e => setAiSummary(e.target.checked)} className="accent-blue-500" /></label>{aiStarted ? aiSummaryView : <div className="space-y-2"><button onClick={() => { setAiStarted(true); if (!captionsOn && (isHost || permissions.captions) && captions.supported) setCaptionsOn(true); }} className="w-full rounded-full border border-blue-400 px-4 py-2.5 text-sm">Start Zoom AI</button>{!isHost && room.roomPolicies.aiParticipantsCanRequest && <button onClick={() => room.requestAi()} className="w-full rounded-full border border-white/25 px-4 py-2.5 text-sm">Request AI summary from host</button>}</div>}</>}
        {quickPanel === "reactions" && <div>
          {room.roomPolicies.reactionsEnabled ? (
            <div className="grid grid-cols-6 gap-2">{([["👏", "Clap"], ["👍", "Like"], ["❤️", "Love"], ["😂", "Laugh"], ["😮", "Wow"], ["🎉", "Celebrate"]] as const).filter(([reaction]) => room.roomPolicies.reactionsAllowed.length === 0 || room.roomPolicies.reactionsAllowed.includes(reaction)).map(([reaction, label]) => <button key={reaction} type="button" aria-label={`React ${label}`} title={label} onClick={() => { room.sendReaction(reaction); showReaction(selfTileId, reaction); pushReactionStream(reaction, displayName || "You", true); setQuickPanel(null); }} className="flex flex-col items-center gap-0.5 rounded-lg bg-white/[0.06] p-2 hover:bg-white/15"><span className="text-2xl leading-none">{reaction}</span><span className="text-[10px] text-white/70">{label}</span></button>)}</div>
          ) : (
            <p className="text-sm text-white/60">Reactions are turned off for this meeting.</p>
          )}
          <div className="mt-3 grid grid-cols-5 gap-2">{([["yes", "Yes", Check], ["no", "No", X], ["slow", "Slow down", Turtle], ["speed", "Speed up", Rabbit], ["away", "I'm away", Coffee]] as const).map(([kind, label, Icon]) => <button key={kind} type="button" aria-pressed={room.selfFeedback === kind} onClick={() => room.sendFeedback(room.selfFeedback === kind ? null : kind)} className={`flex flex-col items-center gap-1 rounded-lg p-2 text-[11px] hover:bg-white/15 ${room.selfFeedback === kind ? "bg-zoom-room-blue text-white" : "bg-white/[0.06]"}`}><Icon size={16} aria-hidden />{label}</button>)}</div>
          <button type="button" onClick={() => { toggleHand(); setQuickPanel(null); }} className={`mt-3 flex w-full items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${handRaised ? "bg-amber-400 text-black" : "bg-white/[0.08] hover:bg-white/15"}`}><Hand size={16} aria-hidden />{handRaised ? "Lower hand" : "Raise hand"}</button>
          <div className="mt-4 border-t border-white/10 pt-3 text-xs text-white/60">
            <p className="mb-2">Reaction display</p>
            <div className="flex gap-1">{(["full", "compact", "hidden"] as const).map(mode => <button key={mode} type="button" aria-pressed={reactionDisplay === mode} onClick={() => { setReactionDisplay(mode); try { localStorage.setItem("zoomclone-reaction-display", mode); } catch { /* storage unavailable */ } }} className={`flex-1 rounded-full px-2 py-1.5 capitalize ${reactionDisplay === mode ? "bg-zoom-room-blue text-white" : "bg-white/[0.06] hover:bg-white/15"}`}>{mode}</button>)}</div>
            <label className="mt-3 flex cursor-pointer items-center justify-between">Play a sound when a hand is raised<input type="checkbox" checked={handChime} onChange={event => { setHandChime(event.target.checked); try { localStorage.setItem("zoomclone-hand-chime", event.target.checked ? "on" : "off"); } catch { /* storage unavailable */ } }} className="accent-blue-500" /></label>
          </div>
        </div>}
        {quickPanel === "more" && <div className="space-y-1 text-sm"><div className={styles.compactActions}>{[...(room.selfRole === "host" ? ["Host tools"] : []), handRaised ? "Lower hand" : "Raise hand", "Participants", "Share", "Chat", "React"].map(label => <button key={label} onClick={() => { setQuickPanel(null); if (label === "Participants") setPanel("participants"); if (label === "Chat") setPanel("chat"); if (label === "Host tools") setPanel("host"); if (label === "React") setQuickPanel("reactions"); if (label === "Raise hand" || label === "Lower hand") toggleHand(); if (label === "Share") void toggleShare(); }}>{label === "Participants" ? <Users/> : label === "Chat" ? <MessageSquare/> : label === "React" ? <Heart/> : label === "Share" ? <MonitorUp/> : label === "Raise hand" || label === "Lower hand" ? <Hand/> : <Shield/>}{label}</button>)}</div><div className="grid grid-cols-3 gap-1 text-center text-xs">{moreActions.map(({label, icon: Icon, onSelect, disabled, title}) => <button key={label} type="button" onClick={() => { setQuickPanel(null); onSelect(); }} disabled={disabled} title={title} className="flex min-h-[62px] flex-col items-center justify-center gap-1 rounded p-1 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"><Icon size={16} strokeWidth={1.7} aria-hidden /><span>{label}</span></button>)}</div><div className="mt-2 border-t border-white/15 pt-2 text-center text-xs text-white/65">Reset to default <button type="button" onClick={() => { setLayout("Speaker View"); setHideSelf(false); setHideNonVideo(false); setStopIncoming(false); setGalleryOrder("Join order"); setQuickPanel(null); setNotice("View settings were reset to default."); }} className="ml-2 text-[#2d8cff]">Reset</button></div></div>}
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

      {isHost && handAlert && (
        <div role="alert" className="absolute right-4 top-14 z-40 w-[300px] rounded-xl border border-white/10 bg-zoom-room-panel p-3 text-sm text-white shadow-2xl">
          <p className="mb-3">{handAlert.name} raised their hand.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => { room.askUnmute(handAlert.peerId); setHandAlert(null); }} className="rounded-full bg-zoom-room-blue px-3 py-1.5 text-xs font-semibold">Ask to unmute</button>
            <button type="button" onClick={() => { setHandAlert(null); setPanel("participants"); }} className="rounded-full bg-zoom-room-panel-button px-3 py-1.5 text-xs hover:bg-zoom-room-panel-hover">View participants</button>
            <button type="button" aria-label="Dismiss" onClick={() => setHandAlert(null)} className="rounded-full bg-zoom-room-panel-button px-3 py-1.5 text-xs hover:bg-zoom-room-panel-hover">Dismiss</button>
          </div>
        </div>
      )}
      {room.selfAssignedGroup !== null && room.selfAssignedGroup > 0 && room.selfGroup !== room.selfAssignedGroup && !breakoutInviteDismissed && (
        <div role="alertdialog" aria-label="Breakout room invitation" className="absolute left-1/2 top-14 z-40 w-[min(340px,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border border-white/10 bg-zoom-room-panel p-4 text-center text-sm text-white shadow-2xl">
          <p className="mb-3">You have been invited to join {room.breakoutRooms[room.selfAssignedGroup - 1] ?? `Room ${room.selfAssignedGroup}`}.</p>
          <div className="flex justify-center gap-2">
            <button type="button" onClick={() => room.joinBreakout(room.selfAssignedGroup!)} className="rounded-full bg-zoom-room-blue px-4 py-1.5 font-semibold">Join</button>
            <button type="button" onClick={() => setBreakoutInviteDismissed(true)} className="rounded-full bg-zoom-room-panel-button px-4 py-1.5 hover:bg-zoom-room-panel-hover">Later</button>
          </div>
        </div>
      )}
      {room.selfAssignedGroup !== null && room.selfAssignedGroup > 0 && room.selfGroup !== room.selfAssignedGroup && breakoutInviteDismissed && (
        <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[0.07] px-3 py-2 text-sm">
          <span>You have been invited to join {room.breakoutRooms[room.selfAssignedGroup - 1] ?? `Room ${room.selfAssignedGroup}`}.</span>
          <button type="button" onClick={() => room.joinBreakout(room.selfAssignedGroup!)} className="rounded-lg bg-zoom-room-blue px-3 py-1.5 font-semibold">Join</button>
        </div>
      )}
      {closingSeconds !== null && room.breakoutRooms.length > 0 && (
        <div role="status" className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/15 px-3 py-2 text-sm text-amber-100">
          <span>Breakout rooms close in {closingSeconds}s. You will return to the main session.</span>
          {room.selfGroup !== 0 && <button type="button" onClick={() => room.joinBreakout(0)} className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold">Leave Room</button>}
        </div>
      )}
      {idleEndsAt !== null && (
        <div role="alertdialog" aria-label="Meeting inactive" className="absolute left-1/2 top-14 z-40 w-[min(360px,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border border-white/10 bg-zoom-room-panel p-4 text-center text-sm text-white shadow-2xl">
          <p className="mb-1 font-semibold">This meeting has been inactive.</p>
          <p className="mb-3 text-white/70">It will end in {secondsLeft(idleEndsAt)}s unless someone extends it.</p>
          <div className="flex justify-center gap-2">
            <button type="button" onClick={() => { room.extendIdle(); setIdleEndsAt(null); }} className="rounded-full bg-zoom-room-blue px-4 py-1.5 font-semibold">Extend meeting</button>
            {room.selfOwner
              ? <button type="button" onClick={() => { setIdleEndsAt(null); void endForEveryone(); }} className="rounded-full bg-zoom-room-end px-4 py-1.5 font-semibold">End now</button>
              : <button type="button" onClick={() => { setIdleEndsAt(null); void leave(); }} className="rounded-full bg-zoom-room-panel-button px-4 py-1.5 hover:bg-zoom-room-panel-hover">Leave meeting</button>}
          </div>
        </div>
      )}
      {singleEndsAt !== null && (
        <div role="status" className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/15 px-3 py-2 text-sm text-amber-100">
          <span>Only one person remains. This meeting will end in {secondsLeft(singleEndsAt)}s.</span>
          {isHost && <button type="button" onClick={() => { room.extendIdle(); setSingleEndsAt(null); }} className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold">Extend meeting</button>}
        </div>
      )}
      {maxEndsAt !== null && (
        <div role="status" className="mx-4 mb-3 rounded-lg bg-amber-500/15 px-3 py-2 text-sm text-amber-100">
          This meeting will end in {secondsLeft(maxEndsAt)}s because it reached its maximum duration.
        </div>
      )}
      {askUnmuteFrom && (
        <div role="alert" className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zoom-blue/20 px-3 py-2 text-sm text-blue-100">
          <span>{askUnmuteFrom} would like you to unmute.</span>
          <span className="flex gap-2">
            <button type="button" onClick={() => { setAskUnmuteFrom(null); if (muted) void toggleMute(); }} className="rounded-lg bg-zoom-blue px-3 py-1.5 font-semibold text-white">Unmute</button>
            <button type="button" onClick={() => setAskUnmuteFrom(null)} className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold">Stay muted</button>
          </span>
        </div>
      )}
      {autoLowerIn !== null && (
        <div role="status" className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/15 px-3 py-2 text-sm text-amber-100">
          <span>Your hand will be lowered in {autoLowerIn}s.</span>
          <button type="button" onClick={() => { autoLowerDoneRef.current = true; setAutoLowerIn(null); }} className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold">Keep raised</button>
        </div>
      )}
      {whiteboardPending && !whiteboardOpen && (
        <div role="status" className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zoom-room-panel px-3 py-2 text-sm">
          <span>A whiteboard is being shared.</span>
          <span className="flex gap-2">
            <button type="button" onClick={() => { setWhiteboardOpen(true); setWhiteboardPending(false); }} className="rounded-lg bg-zoom-room-blue px-3 py-1.5 font-semibold">View whiteboard</button>
            <button type="button" onClick={() => setWhiteboardPending(false)} className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold">Dismiss</button>
          </span>
        </div>
      )}
      {isHost && aiRequestFrom && (
        <div role="status" className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zoom-room-panel px-3 py-2 text-sm">
          <span>{aiRequestFrom} asked to start the AI summary.</span>
          <span className="flex gap-2">
            <button type="button" onClick={() => { setAiStarted(true); if (!captionsOn && captions.supported) setCaptionsOn(true); setAiRequestFrom(null); setQuickPanel("ai"); }} className="rounded-lg bg-zoom-room-blue px-3 py-1.5 font-semibold">Start AI summary</button>
            <button type="button" onClick={() => setAiRequestFrom(null)} className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold">Dismiss</button>
          </span>
        </div>
      )}
      {userSettings?.catch_up_prompt && !catchUpDismissed && meeting?.last_started_at && Date.now() - new Date(meeting.last_started_at).getTime() > 120000 && !aiStarted && (
        <div role="status" className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zoom-room-panel px-3 py-2 text-sm">
          <span>This meeting is already in progress. Catch up with the AI summary?</span>
          <span className="flex gap-2">
            <button type="button" onClick={() => { setAiStarted(true); setQuickPanel("ai"); setCatchUpDismissed(true); }} className="rounded-lg bg-zoom-room-blue px-3 py-1.5 font-semibold">Catch up</button>
            <button type="button" onClick={() => setCatchUpDismissed(true)} className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold">Dismiss</button>
          </span>
        </div>
      )}
      {stageBlurred && (
        <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center bg-black/70 backdrop-blur-xl">
          <p className="text-sm text-white/80">Meeting hidden while this tab is in the background.</p>
        </div>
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
          {toasts.length > 0 && <div aria-live="polite" className="pointer-events-none absolute left-1/2 top-3 z-30 flex -translate-x-1/2 flex-col items-center gap-1.5">{toasts.map(toast => <p key={toast.id} className="animate-[reaction-pop_0.25s_ease-out] whitespace-nowrap rounded-full bg-black/75 px-4 py-1.5 text-sm font-medium text-white shadow-lg">{toast.text}</p>)}</div>}
          {hiddenAudioPeers.map(peer => <div key={peer.peerId} className="hidden" aria-hidden>{peerTile(peer, true)}</div>)}
          {captionLines.length > 0 && <div aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex flex-col items-center gap-1 px-4">{captionLines.map(line => <p key={line.id} className="max-w-3xl rounded bg-black/75 px-3 py-1 text-center text-sm leading-6 sm:text-base"><span className="font-semibold text-white/70">{line.speaker}: </span>{line.text}</p>)}</div>}
          {streamItems.length > 0 && <div aria-hidden className="pointer-events-none absolute bottom-4 right-3 z-20 flex flex-col-reverse items-end">{streamItems.map(item => <span key={item.id} style={{ marginRight: item.offset }} className={`flex items-center gap-1.5 ${reactionDisplay === "compact" ? "animate-[reaction-compact_1.7s_ease-out_forwards]" : "animate-[reaction-float_4.3s_ease-out_forwards]"}`}><span className="text-[clamp(30px,4.5vw,44px)] leading-none drop-shadow-lg">{item.emoji}</span><span className="max-w-[120px] truncate rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white">{item.name}</span></span>)}</div>}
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
        onRaiseHand={toggleHand}
        handCount={allParticipants.filter(participant => participant.handRaised).length}
        selfQuality={room.selfLinkQuality}
        onReactions={() => setQuickPanel(quickPanel === "reactions" ? null : "reactions")}
        onHostTools={() => { setQuickPanel(null); setPanel(current => current === "host" ? null : "host"); }}
        onMore={() => setQuickPanel(quickPanel === "more" ? null : "more")}
      />}
      </div>
        <HostTools open={panel === "host" && isHost} onClose={() => setPanel(null)} onMuteAll={muteEveryone} waitingRoom={room.waitingRoom} locked={room.locked} chatEnabled={room.chatEnabled} permissions={permissions} onToggleWaitingRoom={room.setWaitingRoom} onToggleLocked={room.setMeetingLocked} onToggleChat={room.setChatPermission} onPermissions={room.updatePermissions} onBreakoutRooms={() => setPanel("breakout")} />
        {panel === "breakout" && (room.roomPolicies.breakoutEnabled ? <BreakoutRooms isHost={isHost} participants={allParticipants} rooms={room.breakoutRooms} selfGroup={room.selfGroup} options={room.breakoutOptions} selfAssignedGroup={room.selfAssignedGroup} closingEndsAt={room.breakoutClosingEndsAt} defaultOptions={userSettings ? { auto_move: userSettings.breakout_auto_move_default, allow_return: userSettings.breakout_allow_return_default, allow_choose: userSettings.breakout_allow_choose_default, auto_return: true } : undefined} onAssign={room.assignBreakout} onOpen={room.openBreakouts} onClose={room.closeBreakouts} onBroadcast={text => { room.broadcastToBreakouts(text); setNotice("Message sent to all rooms."); }} onJoin={room.joinBreakout} onDismiss={() => setPanel(null)} /> : <div className="p-5 text-sm text-white/70">Breakout rooms are turned off in the host&apos;s settings. <button type="button" onClick={() => setPanel(null)} className="ml-2 font-semibold text-white underline">Close</button></div>)}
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
            enterToSend={userSettings?.enter_to_send !== false}
            chatWithHostOnly={room.roomPolicies.chatWith === "host_only"}
            onMuteAll={muteEveryone}
            onRemoveParticipant={removePerson}
            onAdmitParticipant={room.admitParticipant}
            onClose={() => setPanel(null)}
            onInvite={() => setInviteOpen(true)}
            onMore={() => { if (isHost) setPanel("host"); }}
            meetingTitle={room.selfGroup > 0 ? room.breakoutRooms[room.selfGroup - 1] ?? "Breakout Room" : meetingTitle}
            onMuteParticipant={room.muteParticipant}
            reactions={reactions}
            onLowerHand={room.lowerHand}
            onAskUnmute={room.askUnmute}
            onClearFeedback={room.clearFeedback}
            onToggleSelfHand={toggleHand}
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
      {confirmEnd && <div className="absolute inset-0 z-30 bg-black/30" onClick={() => setConfirmEnd(false)}><div role="dialog" aria-modal="true" aria-labelledby="end-meeting-heading" onClick={e => e.stopPropagation()} className="absolute bottom-[4.6rem] right-3 w-[250px] rounded-xl bg-neutral-900 p-3 shadow-xl"><h2 id="end-meeting-heading" className="sr-only">End meeting</h2><button type="button" disabled={ending} onClick={endForEveryone} className="mb-2 w-full rounded-lg bg-zoom-work-red px-4 py-2 text-sm font-medium disabled:opacity-60">{ending ? "Ending…" : "End Meeting for All"}</button><button type="button" onClick={leave} className="w-full rounded-lg bg-neutral-800 px-4 py-2 text-sm font-medium hover:bg-neutral-700">Leave Meeting</button></div><div className="absolute bottom-3 right-4 flex items-center gap-5">{room.roomPolicies.feedbackEnabled && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={giveFeedback} onChange={event => setGiveFeedback(event.target.checked)} className="accent-blue-500" />Give feedback</label>}<button type="button" onClick={() => setConfirmEnd(false)} className="rounded-lg bg-neutral-900 px-4 py-2 text-sm">Cancel</button></div></div>}
    </div>
  );
}

function ExitScreen({ kind, message, meetingTitle, code, giveFeedback, onRejoin, onHome }: {
  kind: ExitKind;
  message?: string;
  meetingTitle: string;
  code: string;
  giveFeedback: boolean;
  onRejoin?: () => void;
  onHome: () => void;
}) {
  const copy = EXIT_COPY[kind];
  const [rating, setRating] = useState<"good" | "bad" | null>(null);
  const [comment, setComment] = useState("");
  const [feedbackState, setFeedbackState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function submitFeedback() {
    if (!rating) return;
    setFeedbackState("sending");
    try {
      await api.sendFeedback(code, rating, comment.trim());
      setFeedbackState("sent");
    } catch {
      setFeedbackState("error");
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-zoom-room px-4 py-8 text-white">
      <section className="w-full max-w-md rounded-2xl bg-zoom-room-panel p-6 text-center shadow-2xl sm:p-8" aria-labelledby="exit-heading">
        <p className="text-sm text-white/60">{meetingTitle || "Meeting"}</p>
        <h1 id="exit-heading" className="mt-2 text-2xl font-semibold">{copy.heading}</h1>
        <p className="mt-2 text-sm text-white/70">{kind === "removed" && message ? message : copy.body}</p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          {onRejoin && <button type="button" onClick={onRejoin} className="rounded-full bg-zoom-blue px-6 py-2.5 text-sm font-semibold hover:bg-zoom-blue-hover">Rejoin meeting</button>}
          <button type="button" onClick={onHome} className="rounded-full bg-white/10 px-6 py-2.5 text-sm font-semibold hover:bg-white/20">Back to home</button>
        </div>
        {giveFeedback && feedbackState !== "sent" && (
          <div className="mt-8 border-t border-white/10 pt-5 text-left">
            <p className="text-sm font-semibold">How was the meeting?</p>
            <div className="mt-3 flex gap-2">
              <button type="button" aria-pressed={rating === "good"} onClick={() => setRating("good")} className={`rounded-full px-4 py-1.5 text-sm ${rating === "good" ? "bg-zoom-blue" : "bg-white/10 hover:bg-white/20"}`}>Good</button>
              <button type="button" aria-pressed={rating === "bad"} onClick={() => setRating("bad")} className={`rounded-full px-4 py-1.5 text-sm ${rating === "bad" ? "bg-zoom-blue" : "bg-white/10 hover:bg-white/20"}`}>Bad</button>
            </div>
            <textarea value={comment} onChange={event => setComment(event.target.value)} rows={2} maxLength={500} placeholder="Anything to add? (optional)" className="mt-3 w-full rounded-lg border border-white/15 bg-transparent p-2 text-sm outline-none focus:border-zoom-blue" />
            <button type="button" disabled={!rating || feedbackState === "sending"} onClick={() => void submitFeedback()} className="mt-3 rounded-full bg-zoom-blue px-5 py-2 text-sm font-semibold disabled:opacity-50">{feedbackState === "sending" ? "Sending…" : "Send feedback"}</button>
            {feedbackState === "error" && <p role="alert" className="mt-2 text-sm text-red-300">Feedback could not be sent. You can still head home.</p>}
          </div>
        )}
        {feedbackState === "sent" && <p role="status" className="mt-8 border-t border-white/10 pt-5 text-sm text-white/70">Thanks for your feedback.</p>}
      </section>
    </main>
  );
}
