"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { normaliseCodeInput } from "@/lib/format";
import type { Meeting } from "@/lib/types";

function JoinForm() {
  const searchParams = useSearchParams();
  const { user, loading } = useAuth();
  const router = useRouter();
  const [codeInput, setCodeInput] = useState(searchParams.get("code") ?? "");
  const [displayName, setDisplayName] = useState("");
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [noAudio, setNoAudio] = useState(false);
  const [noVideo, setNoVideo] = useState(false);

  useEffect(() => {
    if (user && !displayName) setDisplayName(user.name);
    // Only prefill once the session loads; the user can still edit it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    const code = normaliseCodeInput(searchParams.get("code") ?? "");
    if (code.length !== 11 || loading) return;
    api
      .getMeeting(code)
      .then(setMeeting)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : "Meeting not found."),
      );
  }, [searchParams, loading]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const code = normaliseCodeInput(codeInput);
    if (code.length !== 11) {
      setError("Enter a valid 11-digit meeting ID or paste an invite link.");
      return;
    }
    if (!displayName.trim()) {
      setError("Enter your display name.");
      return;
    }
    setSubmitting(true);
    try {
      await api.joinMeeting(code, displayName.trim());
      sessionStorage.setItem("displayName", displayName.trim());
      sessionStorage.setItem("joinMuted", String(noAudio));
      sessionStorage.setItem("joinVideoOff", String(noVideo));
      router.push(`/meeting/${code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not join the meeting.");
      setSubmitting(false);
    }
  }

  const inputClass =
    "w-full rounded-[10px] border border-[#c9c9d4] px-3.5 py-3 text-[15px] font-normal outline-none transition placeholder:text-[#9a9aad] focus:border-[#0b5cff] focus:ring-[3px] focus:ring-blue-100";

  return (
    <main className="flex min-h-screen flex-col bg-white">
      <header className="flex items-center justify-between px-6 py-5 sm:px-10">
        <Link href="/" className="text-[34px] font-black lowercase leading-none tracking-[-0.045em] text-[#0b5cff]">
          zoom
        </Link>
        <p className="text-sm text-[#747487]">
          <Link href="/login" className="font-semibold text-[#0b5cff] hover:underline">Sign In</Link>
          {"  ·  "}
          <Link href="/dashboard" className="font-semibold text-[#0b5cff] hover:underline">Host a Meeting</Link>
        </p>
      </header>
      <div className="flex flex-1 items-start justify-center px-4 pb-16 pt-8 sm:pt-14">
      <div className="w-full max-w-[420px]">
        <h1 className="text-center text-[32px] font-semibold tracking-tight text-[#232333]">Join Meeting</h1>
        {meeting && (
          <p className="mt-2 text-sm text-zoom-grey">
            {meeting.title} · Hosted by {meeting.host_name}
          </p>
        )}
        <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Meeting ID or invite link
            <input value={codeInput} onChange={(e) => setCodeInput(e.target.value)} placeholder="Meeting ID or invite link" className={inputClass} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Your name
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Your name" className={inputClass} />
          </label>
          <label className="flex items-center gap-2.5 text-sm text-[#44445a]">
            <input type="checkbox" checked={noAudio} onChange={(e) => setNoAudio(e.target.checked)} className="h-4 w-4 accent-[#0b5cff]" />
            Don&apos;t connect to audio
          </label>
          <label className="flex items-center gap-2.5 text-sm text-[#44445a]">
            <input type="checkbox" checked={noVideo} onChange={(e) => setNoVideo(e.target.checked)} className="h-4 w-4 accent-[#0b5cff]" />
            Turn off my video
          </label>
          {error && <p className="rounded-[10px] bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</p>}
          <button
            type="submit"
            disabled={submitting || loading}
            className="mt-1 h-12 rounded-[10px] bg-[#0b5cff] text-base font-semibold text-white transition hover:bg-[#0a4fe0] disabled:opacity-60"
          >
            {submitting ? "Joining…" : "Join"}
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-[#747487]">
          If you are the meeting host, sign in to start the meeting.
        </p>
      </div>
      </div>
    </main>
  );
}

export default function JoinPage() {
  return (
    <Suspense fallback={<p className="p-8 text-center text-zoom-grey">Loading…</p>}>
      <JoinForm />
    </Suspense>
  );
}
