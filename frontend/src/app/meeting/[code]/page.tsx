"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, NotebookPen, Settings, ShieldCheck, Sparkles, X } from "lucide-react";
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

type PanelKind = "participants" | "chat" | null;
type QuickPanel = "security" | "notes" | "ai" | "host" | "more" | "reactions" | null;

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
  const [waitingRoom, setWaitingRoom] = useState(false);
  const [locked, setLocked] = useState(false);
  const [useTranscript, setUseTranscript] = useState(true);
  const [autoNotes, setAutoNotes] = useState(false);
  const [aiQuestions, setAiQuestions] = useState(true);
  const [aiSummary, setAiSummary] = useState(true);
  const [handRaised, setHandRaised] = useState(false);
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
      router.replace("/dashboard");
    }, [router]),
    onError: useCallback((message: string) => setNotice(message), []),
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
        const stream = await navigator.mediaDevices.getUserMedia({
          video: !entryRef.current.videoOff,
          audio: true,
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
    router.push("/dashboard");
  }

  async function endForEveryone() {
    setEnding(true);
    try {
      await api.endMeeting(code);
      roomClosed.current = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      setConfirmEnd(false);
      router.replace("/dashboard");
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
    isSelf: true,
  };
  const allParticipants: RoomParticipant[] = [
    selfParticipant,
    ...room.peers.map((peer) => ({ ...peer, isSelf: false })),
  ];

  return (
    <div className="flex h-dvh flex-col bg-slate-950 text-white">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-800 bg-slate-950 px-4 py-3">
        <span className="flex items-center gap-1.5 text-sm text-green-400">
          <ShieldCheck className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold">{meeting?.title ?? "Meeting"}</h1>
          <p className="text-xs text-white/60">
            Meeting ID: {meeting?.formatted_code ?? code}
            {meeting ? ` · Host: ${meeting.host_name}` : ""}
            {meeting && !room.connected ? " · Connecting…" : ""}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Meeting security" onClick={() => setQuickPanel(quickPanel === "security" ? null : "security")} className="rounded-full p-2 text-green-400 hover:bg-white/10"><ShieldCheck className="h-5 w-5" /></button>
          <button type="button" aria-label="My Notes" onClick={() => setQuickPanel(quickPanel === "notes" ? null : "notes")} className="rounded-full p-2 hover:bg-white/10"><NotebookPen className="h-5 w-5" /></button>
          <button type="button" aria-label="Zoom AI" onClick={() => setQuickPanel(quickPanel === "ai" ? null : "ai")} className="rounded-full p-2 hover:bg-white/10"><Sparkles className="h-5 w-5" /></button>
          <button type="button" aria-label="Meeting layout" onClick={() => setQuickPanel(quickPanel === "more" ? null : "more")} className="rounded-full p-2 hover:bg-white/10"><span className="text-sm">▦</span></button>
          <CopyInviteButton meetingCode={code} />
        </div>
      </header>

      {quickPanel && <aside className="absolute right-4 top-[72px] z-20 w-[min(360px,calc(100vw-2rem))] rounded-xl border border-white/10 bg-zoom-meeting-panel p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{quickPanel === "security" ? "Enhanced encryption is on" : quickPanel === "notes" ? "My Notes" : quickPanel === "ai" ? "Start Zoom AI" : quickPanel === "host" ? "Host tools" : quickPanel === "reactions" ? "Reactions" : "More"}</h2><button type="button" aria-label="Close" onClick={() => setQuickPanel(null)} className="rounded p-1 text-white/70 hover:bg-white/10"><X className="h-4 w-4" /></button></div>
        {quickPanel === "security" && <><p className="text-sm leading-5 text-white/60">You are connected to this meeting with enhanced encryption.</p><div className="my-4 flex justify-between border-b border-white/10 pb-3 text-sm"><span className="text-white/60">Encryption</span><span>Enabled</span></div><button onClick={() => setQuickPanel("host")} className="block py-2 text-sm text-blue-300">Security settings</button></>}
        {quickPanel === "notes" && <><p className="mb-3 text-xs leading-5 text-white/60">Take notes or use meeting transcript to create a personal summary for you.</p><label className="mb-1 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Use meeting transcript<input type="checkbox" checked={useTranscript} onChange={e => setUseTranscript(e.target.checked)} className="accent-blue-500" /></label><label className="mb-4 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Auto-start note for future meetings<input type="checkbox" checked={autoNotes} onChange={e => setAutoNotes(e.target.checked)} className="accent-blue-500" /></label><button onClick={() => { setNotice("Notes are ready for this meeting."); setQuickPanel(null); }} className="w-full rounded-full border border-blue-400 px-4 py-2.5 text-sm">Start taking notes</button></>}
        {quickPanel === "ai" && <><p className="mb-3 text-xs text-white/60">Choose what Zoom AI should prepare during this meeting.</p><label className="mb-1 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Meeting questions<input type="checkbox" checked={aiQuestions} onChange={e => setAiQuestions(e.target.checked)} className="accent-blue-500" /></label><label className="mb-4 flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.06] px-3 py-3 text-sm">Meeting summary<input type="checkbox" checked={aiSummary} onChange={e => setAiSummary(e.target.checked)} className="accent-blue-500" /></label><button onClick={() => { setNotice("Zoom AI is enabled for this meeting."); setQuickPanel(null); }} className="w-full rounded-full border border-blue-400 px-4 py-2.5 text-sm">Start Zoom AI</button></>}
        {quickPanel === "reactions" && <div className="grid grid-cols-6 gap-2">{["👏", "👍", "❤️", "😂", "🎉", "☝️"].map(reaction => <button key={reaction} type="button" onClick={() => { setNotice(`You reacted ${reaction}`); setQuickPanel(null); }} className="rounded-lg bg-white/[0.06] p-2 text-xl hover:bg-white/15">{reaction}</button>)}</div>}
        {(quickPanel === "host" || quickPanel === "more") && <div className="space-y-1 text-sm">{quickPanel === "host" ? <><p className="mb-2 text-xs text-white/55">Meeting controls</p><button onClick={() => setWaitingRoom(!waitingRoom)} className="flex w-full items-center justify-between rounded px-2 py-2 hover:bg-white/10">Waiting room <span>{waitingRoom ? "On" : "Off"}</span></button><button onClick={() => setLocked(!locked)} className="flex w-full items-center justify-between rounded px-2 py-2 hover:bg-white/10">Lock meeting <span>{locked ? "On" : "Off"}</span></button><button onClick={() => setPanel("participants")} className="flex w-full items-center justify-between rounded px-2 py-2 hover:bg-white/10">Participant permissions<ChevronRight className="h-4 w-4" /></button><button onClick={() => setPanel("participants")} className="flex w-full items-center justify-between rounded px-2 py-2 hover:bg-white/10">Mute all participants<ChevronRight className="h-4 w-4" /></button><button onClick={() => setQuickPanel("security")} className="flex w-full items-center justify-between rounded px-2 py-2 hover:bg-white/10">Security settings<Settings className="h-4 w-4" /></button></> : <><button onClick={() => setQuickPanel("notes")} className="flex w-full items-center justify-between rounded px-2 py-2 hover:bg-white/10">My Notes<ChevronRight className="h-4 w-4" /></button><button onClick={() => setQuickPanel("ai")} className="flex w-full items-center justify-between rounded px-2 py-2 hover:bg-white/10">Zoom AI<ChevronRight className="h-4 w-4" /></button><button onClick={() => setPanel("participants")} className="flex w-full items-center justify-between rounded px-2 py-2 hover:bg-white/10">Settings<ChevronRight className="h-4 w-4" /></button></>}</div>}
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

      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <main className="flex flex-1 items-center justify-center overflow-y-auto bg-slate-950 p-3">
          <div
            className={`grid w-full max-w-5xl gap-3 ${
              room.peers.length === 0 ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2"
            }`}
          >
            {sharing && screenStream ? (
              <VideoTile
                stream={screenStream}
                name={`${displayName || "You"} is sharing`}
                muted={muted}
                videoOff={false}
              />
            ) : (
              <VideoTile
                stream={localStream}
                name={displayName || user?.name || "You"}
                muted={muted}
                videoOff={videoOff}
                isLocal
              />
            )}
            {room.peers.map((peer) => (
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

        {panel && (
          <SidePanel
            kind={panel}
            participants={allParticipants}
            messages={messages}
            onSendMessage={room.sendChat}
            isHost={room.selfRole === "host"}
            onMuteAll={room.muteAll}
            onRemoveParticipant={room.removeParticipant}
            onClose={() => setPanel(null)}
          />
        )}
      </div>

      <Toolbar
        muted={muted}
        videoOff={videoOff}
        sharing={sharing}
        participantCount={allParticipants.length}
        isHost={room.selfRole === "host"}
        onToggleMute={toggleMute}
        onToggleVideo={toggleVideo}
        onToggleParticipants={() =>
          setPanel((current) => (current === "participants" ? null : "participants"))
        }
        onToggleChat={() => setPanel((current) => (current === "chat" ? null : "chat"))}
        onToggleShare={toggleShare}
        onLeave={leave}
        onRequestEnd={() => setConfirmEnd(true)}
        handRaised={handRaised}
        onRaiseHand={() => setHandRaised(value => !value)}
        onReactions={() => setQuickPanel(quickPanel === "reactions" ? null : "reactions")}
        onHostTools={() => setQuickPanel(quickPanel === "host" ? null : "host")}
        onMore={() => setQuickPanel(quickPanel === "more" ? null : "more")}
      />
      {confirmEnd && <div className="absolute inset-0 z-30 bg-black/30" onClick={() => setConfirmEnd(false)}><div role="dialog" aria-modal="true" aria-labelledby="end-meeting-heading" onClick={e => e.stopPropagation()} className="absolute bottom-[4.6rem] right-3 w-[250px] rounded-xl bg-neutral-900 p-3 shadow-xl"><h2 id="end-meeting-heading" className="sr-only">End meeting</h2><button type="button" disabled={ending} onClick={endForEveryone} className="mb-2 w-full rounded-lg bg-zoom-work-red px-4 py-2 text-sm font-medium disabled:opacity-60">{ending ? "Ending…" : "End Meeting for All"}</button><button type="button" onClick={leave} className="w-full rounded-lg bg-neutral-800 px-4 py-2 text-sm font-medium hover:bg-neutral-700">Leave Meeting</button></div><div className="absolute bottom-3 right-4 flex items-center gap-5"><label className="flex items-center gap-2 text-xs"><input type="checkbox" className="accent-blue-500" />Give feedback</label><button type="button" onClick={() => setConfirmEnd(false)} className="rounded-lg bg-neutral-900 px-4 py-2 text-sm">Cancel</button></div></div>}
    </div>
  );
}
