"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "@/components/LocalLink";
import { useSearchParams } from "next/navigation";
import Navbar from "@/components/Navbar";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatDateTime, invitePwdFromInput, normaliseCodeInput, parseMeetingTime } from "@/lib/format";
import type { InviteMeeting } from "@/lib/types";

const inputClass = "h-10 w-full rounded-xl border border-[#b9bac8] px-4 outline-none transition placeholder:text-[#747487] focus:border-zoom-blue";
const buttonClass = "h-10 rounded-xl bg-zoom-blue font-semibold text-white hover:bg-blue-700 disabled:bg-[#ededf2] disabled:text-[#747487]";

type Step = "code" | "name" | "passcode";

function JoinForm() {
  const searchParams = useSearchParams();
  const { user, loading } = useAuth();
  const [codeInput, setCodeInput] = useState(searchParams.get("code") ?? "");
  // The invite link's pwd token: link joiners are never asked for the passcode.
  const [pwd, setPwd] = useState(searchParams.get("pwd") ?? "");
  const [displayName, setDisplayName] = useState("");
  const [passcode, setPasscode] = useState("");
  const [meeting, setMeeting] = useState<InviteMeeting | null>(null);
  const [step, setStep] = useState<Step>("code");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const autoLookup = useRef(false);

  const lookUp = useCallback(async (raw: string) => {
    setError("");
    const code = normaliseCodeInput(raw);
    if (code.length !== 11) {
      setError("Enter a valid 11-digit meeting ID or paste an invite link.");
      return;
    }
    // Always re-derive the token from this input so a token from a
    // previous code never carries over to a different meeting.
    setPwd(invitePwdFromInput(raw));
    setSubmitting(true);
    try {
      const found = await api.getInviteMeeting(code);
      if (found.status === "ended") {
        setError("This meeting has ended.");
        return;
      }
      if (found.status === "scheduled" && parseMeetingTime(found.start_time).getTime() > Date.now()) {
        setError(`This meeting hasn't started yet. It starts ${formatDateTime(found.start_time)}.`);
        return;
      }
      setCodeInput(code);
      setMeeting(found);
      setStep("name");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not find this meeting.");
    } finally {
      setSubmitting(false);
    }
  }, []);

  // Scrub the invite token from the address bar once read, so it
  // does not linger in history, screenshots or shared links.
  useEffect(() => {
    if (searchParams.get("pwd")) {
      const url = new URL(window.location.href);
      url.searchParams.delete("pwd");
      window.history.replaceState(window.history.state, "", url.toString());
    }
  }, [searchParams]);

  // Opening an invite link goes straight to the name step, as in Zoom.
  // Pass the token through lookUp as part of the input: lookUp derives
  // the pwd from its argument, so a bare code would clear the token
  // the link arrived with.
  useEffect(() => {
    const code = searchParams.get("code");
    if (code && !autoLookup.current) {
      autoLookup.current = true;
      const linkPwd = searchParams.get("pwd");
      void lookUp(linkPwd ? `/j/${code}?pwd=${encodeURIComponent(linkPwd)}` : code);
    }
  }, [searchParams, lookUp]);

  useEffect(() => {
    if (user && !user.is_demo && !displayName) setDisplayName(user.name);
  }, [user, displayName]);

  async function join(code: string, secret: { passcode?: string; pwd?: string }) {
    setSubmitting(true);
    setError("");
    try {
      await api.joinFromInvite(code, displayName.trim(), secret);
      sessionStorage.setItem(`meeting-entry:${code}`, JSON.stringify({ name: displayName.trim(), muted, videoOff, ...secret }));
      window.location.assign(`/meeting/${code}`);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Could not join the meeting.";
      if (err instanceof ApiError && err.status === 403 && /passcode/i.test(message)) {
        // No passcode yet (joined by ID) or a wrong one: ask for it.
        setStep("passcode");
        setError(secret.passcode ? "Incorrect meeting passcode. Please try again." : "");
      } else {
        setError(message);
      }
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (step === "code" || !meeting) {
      await lookUp(codeInput);
      return;
    }
    if (!displayName.trim()) {
      setError("Enter your display name.");
      return;
    }
    if (step === "name") {
      if (meeting.has_passcode && !pwd) {
        setError("");
        setStep("passcode");
        return;
      }
      await join(meeting.meeting_code, { pwd });
      return;
    }
    if (!passcode.trim()) {
      setError("Enter the meeting passcode.");
      return;
    }
    await join(meeting.meeting_code, { passcode: passcode.trim() });
  }

  function reset() {
    setMeeting(null);
    setStep("code");
    setPwd("");
    setPasscode("");
    setError("");
  }

  return (
    <div className="flex min-h-dvh flex-col bg-white text-[#232333]">
      {user ? <Navbar compact /> : <header className="flex h-16 items-center justify-between gap-3 border-b border-[#ededf2] px-4 sm:pl-11 sm:pr-6">
        <Link href="/" aria-label="Zoom home"><Image src="/zoom-reference/logo-zoom@2x.png" alt="Zoom" width={110} height={32} className="h-auto w-20 sm:w-[110px]" priority /></Link>
        <nav aria-label="Account" className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold sm:text-base">
          <Link href="/support" className="rounded-full border border-zoom-blue px-3 py-2 text-zoom-blue sm:px-5">Support</Link>
          <Link href="/signup" className="rounded-full bg-zoom-blue px-3 py-2 text-white sm:px-5">Sign Up Free</Link>
        </nav>
      </header>}
      <main className="mx-auto w-full max-w-[392px] flex-1 px-4 pb-12 pt-16 sm:pt-[118px]">
        <h1 className="text-center text-2xl font-semibold tracking-tight">{step === "passcode" ? "Enter meeting passcode" : "Join Meeting"}</h1>
        <form method="post" onSubmit={handleSubmit} className="mt-11 flex flex-col gap-4 text-[15px]">
          {meeting && step !== "code" && (
            <div>
              <p className="break-words font-semibold">{meeting.title}</p>
              <p className="text-sm text-zoom-grey">Hosted by {meeting.host_name} · Meeting ID {meeting.formatted_code}</p>
            </div>
          )}
          {step === "code" && (
            <>
              <label className="flex flex-col gap-2">
                Meeting ID or Personal Link Name
                <input autoFocus value={codeInput} onChange={(event) => { setCodeInput(event.target.value); setError(""); }} required maxLength={2048} placeholder="Enter Meeting ID or Personal Link Name" className={inputClass} />
              </label>
              <p className="leading-snug text-zoom-grey">Enter the ID or paste the invitation link from your host.</p>
            </>
          )}
          {step === "name" && (
            <>
              <label className="flex flex-col gap-2">
                Your name
                <input autoFocus required maxLength={120} autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Enter your name" className={inputClass} />
              </label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={muted} onChange={(event) => setMuted(event.target.checked)} className="accent-zoom-blue" /> Start muted</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={videoOff} onChange={(event) => setVideoOff(event.target.checked)} className="accent-zoom-blue" /> Turn off my video</label>
            </>
          )}
          {step === "passcode" && (
            <label className="flex flex-col gap-2">
              Meeting Passcode
              <input autoFocus required type="password" maxLength={16} autoComplete="off" value={passcode} onChange={(event) => { setPasscode(event.target.value); setError(""); }} placeholder="Enter meeting passcode" className={inputClass} />
            </label>
          )}
          {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={loading || submitting || (step === "code" ? !codeInput.trim() : step === "name" ? !displayName.trim() : !passcode.trim())} className={buttonClass}>
            {submitting ? "Please wait…" : "Join"}
          </button>
          {step === "passcode" && <button type="button" onClick={() => { setStep("name"); setError(""); }} className="self-center text-zoom-blue hover:underline">Back</button>}
          {step !== "code" && <button type="button" onClick={reset} className="self-center text-zoom-blue hover:underline">Use a different meeting ID</button>}
        </form>
        {step === "code" && <p className="mt-[70px] text-center text-[15px]"><Link href="/support" className="text-zoom-blue hover:underline">Join a meeting from an H.323/SIP room system</Link></p>}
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
