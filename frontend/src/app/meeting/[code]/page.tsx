"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import Toolbar from "@/components/meeting/Toolbar";
import SidePanel, { type ChatMessage } from "@/components/meeting/SidePanel";
import VideoTile from "@/components/meeting/VideoTile";
import CopyInviteButton from "@/components/CopyInviteButton";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { normaliseCodeInput } from "@/lib/format";
import type { Meeting, Participant } from "@/lib/types";

type PanelKind = "participants" | "chat" | null;

export default function MeetingRoomPage({ params }: { params: { code: string } }) {
  const code = normaliseCodeInput(params.code);
  const { user, loading } = useAuth();
  const router = useRouter();

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [panel, setPanel] = useState<PanelKind>(null);
  const [error, setError] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [displayName, setDisplayName] = useState("");

  const streamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);

  const refreshParticipants = useCallback(async () => {
    try {
      setParticipants(await api.participants(code));
    } catch {
      // A failed refresh should not tear down the room; the next poll retries.
    }
  }, [code]);

  // Join (or rejoin after refresh) once the session is known. The backend
  // de-duplicates active participant rows for the same account.
  useEffect(() => {
    if (loading || !user) return;
    const name = sessionStorage.getItem("displayName") || user.name;
    setDisplayName(name);
    api
      .joinMeeting(code, name)
      .then((joined) => {
        setMeeting(joined);
        refreshParticipants();
      })
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : "Could not join this meeting."),
      );
  }, [loading, user, code, refreshParticipants]);

  // Local camera preview. Denied permission is a normal state, not a crash:
  // the tile falls back to an avatar and we explain what happened.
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
        streamRef.current = stream;
        setLocalStream(stream);
      } catch {
        if (!cancelled) {
          setCameraError(
            "Camera or microphone access was denied. You can still stay in the meeting; allow access in your browser settings to turn video on.",
          );
          setVideoOff(true);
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

  useEffect(() => {
    const timer = window.setInterval(refreshParticipants, 5000);
    return () => window.clearInterval(timer);
  }, [refreshParticipants]);

  function toggleMute() {
    const next = !muted;
    streamRef.current?.getAudioTracks().forEach((track) => (track.enabled = !next));
    setMuted(next);
  }

  function toggleVideo() {
    const next = !videoOff;
    streamRef.current?.getVideoTracks().forEach((track) => (track.enabled = !next));
    setVideoOff(next);
  }

  async function toggleShare() {
    if (sharing) {
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      screenStreamRef.current = null;
      setScreenStream(null);
      setSharing(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = stream;
      setScreenStream(stream);
      setSharing(true);
      stream.getVideoTracks()[0].addEventListener("ended", () => {
        setScreenStream(null);
        setSharing(false);
      });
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
    router.push("/");
  }

  if (error) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-zoom-dark px-4 text-center text-white">
        <h1 className="text-xl font-semibold">{error}</h1>
        <Link href="/" className="rounded-lg bg-zoom-blue px-5 py-2.5 font-semibold hover:bg-blue-700">
          Back to dashboard
        </Link>
      </main>
    );
  }

  const otherParticipants = participants.filter(
    (participant) => participant.display_name !== displayName,
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#12121c] text-white">
      <header className="flex flex-wrap items-center gap-3 px-4 py-3">
        <span className="flex items-center gap-1.5 text-sm text-green-400">
          <ShieldCheck className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold">{meeting?.title ?? "Meeting"}</h1>
          <p className="text-xs text-white/60">
            Meeting ID: {meeting?.formatted_code ?? code}
            {meeting ? ` · Host: ${meeting.host_name}` : ""}
          </p>
        </div>
        <CopyInviteButton meetingCode={code} />
      </header>

      {cameraError && (
        <p className="mx-4 mb-3 rounded-lg bg-amber-500/15 px-3 py-2 text-sm text-amber-200">
          {cameraError}
        </p>
      )}

      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <main className="flex flex-1 items-center justify-center overflow-y-auto p-4">
          <div
            className={`grid w-full max-w-5xl gap-3 ${
              otherParticipants.length === 0 ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2"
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
            {otherParticipants.map((participant) => (
              <VideoTile
                key={participant.id}
                stream={null}
                name={participant.display_name}
                muted={false}
                videoOff
              />
            ))}
          </div>
        </main>

        {panel && (
          <SidePanel
            kind={panel}
            participants={participants}
            messages={messages}
            onSendMessage={(text) =>
              setMessages((current) => [
                ...current,
                { id: Date.now(), sender: displayName || "You", text },
              ])
            }
            onClose={() => setPanel(null)}
          />
        )}
      </div>

      <Toolbar
        muted={muted}
        videoOff={videoOff}
        sharing={sharing}
        participantCount={participants.length}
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
