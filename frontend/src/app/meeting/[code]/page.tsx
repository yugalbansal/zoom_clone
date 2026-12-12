"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import Toolbar from "@/components/meeting/Toolbar";
import SidePanel from "@/components/meeting/SidePanel";
import VideoTile from "@/components/meeting/VideoTile";
import CopyInviteButton from "@/components/CopyInviteButton";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { normaliseCodeInput } from "@/lib/format";
import { useWebRtc } from "@/lib/use-webrtc";
import type { ChatMessage, Meeting, RoomParticipant } from "@/lib/types";

type PanelKind = "participants" | "chat" | null;

export default function MeetingRoomPage({ params }: { params: { code: string } }) {
  const code = normaliseCodeInput(params.code);
  const { user, loading } = useAuth();
  const router = useRouter();

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [panel, setPanel] = useState<PanelKind>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [muted, setMuted] = useState(() => typeof window !== "undefined" && sessionStorage.getItem("joinMuted") === "true");
  const [videoOff, setVideoOff] = useState(() => typeof window !== "undefined" && sessionStorage.getItem("joinVideoOff") === "true");
  const [sharing, setSharing] = useState(false);
  const [displayName, setDisplayName] = useState("");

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
    videoOff,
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
      streamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      setError(message);
    }, []),
    onError: useCallback((message: string) => setNotice(message), []),
  });

  // Join (or rejoin after refresh) once the session is known. The backend
  // de-duplicates active participant rows for the same account.
  useEffect(() => {
    if (loading || !user) return;
    const name = sessionStorage.getItem("displayName") || user.name;
    setDisplayName(name);
    api
      .joinMeeting(code, name)
      .then(setMeeting)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : "Could not join this meeting."),
      );
  }, [loading, user, code]);

  // Local camera. Denied permission is a normal state, not a crash: the
  // tile falls back to an avatar, we explain, and the user can still hear
  // and see everyone else.
  useEffect(() => {
    let cancelled = false;
    async function startCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        // Honour the join page options: start muted / camera-off.
        if (sessionStorage.getItem("joinMuted") === "true") {
          stream.getAudioTracks().forEach((track) => (track.enabled = false));
        }
        if (sessionStorage.getItem("joinVideoOff") === "true") {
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
      streamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function toggleMute() {
    applyMute(!muted);
  }

  function toggleVideo() {
    const next = !videoOff;
    streamRef.current?.getVideoTracks().forEach((track) => (track.enabled = !next));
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
      screenStreamRef.current = stream;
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
    try {
      await api.leaveMeeting(code);
    } catch {
      // Leaving locally matters more than recording it; never trap the user.
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    router.push("/dashboard");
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
    <div className="flex h-screen flex-col bg-black text-white">
      <header className="flex flex-wrap items-center gap-3 bg-black px-4 py-2.5">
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
        <CopyInviteButton meetingCode={code} />
      </header>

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
        <main className="flex flex-1 items-center justify-center overflow-y-auto bg-black p-3">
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
        onToggleMute={toggleMute}
        onToggleVideo={toggleVideo}
        onToggleParticipants={() =>
          setPanel((current) => (current === "participants" ? null : "participants"))
        }
        onToggleChat={() => setPanel((current) => (current === "chat" ? null : "chat"))}
        onToggleShare={toggleShare}
        onLeave={leave}
      />
    </div>
  );
}
