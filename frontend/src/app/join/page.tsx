"use client";

import { Suspense, useState } from "react";
import Image from "next/image";
import Link from "@/components/LocalLink";
import { useSearchParams } from "next/navigation";
import Navbar from "@/components/Navbar";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { normaliseCodeInput } from "@/lib/format";
import type { Meeting } from "@/lib/types";

const inputClass = "h-10 w-full rounded-xl border border-[#b9bac8] px-4 outline-none transition placeholder:text-[#747487] focus:border-zoom-blue";
const buttonClass = "h-10 rounded-xl bg-zoom-blue font-semibold text-white hover:bg-blue-700 disabled:bg-[#ededf2] disabled:text-[#747487]";

function JoinForm() {
  const searchParams = useSearchParams();
  const { user, loading } = useAuth();
  const [codeInput, setCodeInput] = useState(searchParams.get("code") ?? "");
  const [displayName, setDisplayName] = useState("");
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const code = normaliseCodeInput(codeInput);
    if (code.length !== 11) {
      setError("Enter a valid 11-digit meeting ID or paste an invite link.");
      return;
    }
    setSubmitting(true);
    try {
      if (!meeting) {
        const found = await api.getMeeting(code);
        if (found.status === "ended") {
          setError("This meeting has ended.");
          return;
        }
        setMeeting(found);
        setDisplayName(user?.is_demo ? "" : user?.name ?? "");
        return;
      }
      if (!displayName.trim()) {
        setError("Enter your display name.");
        return;
      }
      await api.joinFromInvite(code, displayName.trim());
      sessionStorage.setItem(`meeting-entry:${code}`, JSON.stringify({ name: displayName.trim(), muted, videoOff }));
      window.location.assign(`/meeting/${code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not join the meeting.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-white text-[#232333]">
      {user && !user.is_demo ? <Navbar compact /> : <header className="flex h-16 items-center justify-between gap-3 border-b border-[#ededf2] px-4 sm:pl-11 sm:pr-6">
        <Link href="/" aria-label="Zoom home"><Image src="/zoom-reference/logo-zoom@2x.png" alt="Zoom" width={110} height={32} className="h-auto w-20 sm:w-[110px]" priority /></Link>
        <nav aria-label="Account" className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold sm:text-base">
          <Link href="/support" className="rounded-full border border-zoom-blue px-3 py-2 text-zoom-blue sm:px-5">Support</Link>
          <Link href="/signup" className="rounded-full bg-zoom-blue px-3 py-2 text-white sm:px-5">Sign Up Free</Link>
        </nav>
      </header>}
      <main className="mx-auto w-full max-w-[392px] flex-1 px-4 pb-12 pt-16 sm:pt-[118px]">
        <h1 className="text-center text-2xl font-semibold tracking-tight">Join Meeting</h1>
        <form method="post" onSubmit={handleSubmit} className="mt-11 flex flex-col gap-4 text-[15px]">
          {meeting ? (
            <>
              <div>
                <p className="break-words font-semibold">{meeting.title}</p>
                <p className="text-sm text-zoom-grey">Hosted by {meeting.host_name}</p>
              </div>
              <label className="flex flex-col gap-2">
                Your name
                <input autoFocus required maxLength={120} autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Enter your name" className={inputClass} />
              </label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={muted} onChange={(event) => setMuted(event.target.checked)} className="accent-zoom-blue" /> Start muted</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={videoOff} onChange={(event) => setVideoOff(event.target.checked)} className="accent-zoom-blue" /> Turn off my video</label>
            </>
          ) : (
            <>
              <label className="flex flex-col gap-2">
                Meeting ID or Personal Link Name
                <input autoFocus value={codeInput} onChange={(event) => { setCodeInput(event.target.value); setError(""); }} required maxLength={2048} placeholder="Enter Meeting ID or Personal Link Name" className={inputClass} />
              </label>
              {(!user || user.is_demo) && <p className="leading-snug text-zoom-grey">Enter the ID or paste the invitation from your host.</p>}
            </>
          )}
          {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={loading || submitting || (meeting ? !displayName.trim() : !codeInput.trim())} className={buttonClass}>
            {submitting ? "Please wait…" : "Join"}
          </button>
          {meeting && <button type="button" onClick={() => { setMeeting(null); setError(""); }} className="self-center text-zoom-blue hover:underline">Use a different meeting ID</button>}
        </form>
        {!meeting && <p className="mt-[70px] text-center text-[15px]"><Link href="/support" className="text-zoom-blue hover:underline">Join a meeting from an H.323/SIP room system</Link></p>}
      </main>
      <footer className="px-4 pb-9 text-center text-sm text-zoom-grey">Zoom interface reproduction for an assessment <Link href="/support#privacy" className="ml-2 hover:underline">Privacy &amp; Legal Policies</Link></footer>
    </div>
  );
}

export default function JoinPage() {
  return (
    <Suspense fallback={<p className="p-8 text-center text-zoom-grey">Loading…</p>}>
      <JoinForm />
    </Suspense>
  );
}
