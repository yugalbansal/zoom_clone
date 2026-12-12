"use client";

import Image from "next/image";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import Link from "@/components/LocalLink";
import { useAuth } from "@/lib/auth-context";

export default function MeetingLaunchPage() {
  const { code: rawCode } = useParams<{ code: string }>();
  const code = Array.isArray(rawCode) ? rawCode[0] : rawCode;
  const router = useRouter();
  const { user } = useAuth();
  const [message, setMessage] = useState("");

  function joinInBrowser() {
    if (!sessionStorage.getItem(`meeting-entry:${code}`) && user) {
      sessionStorage.setItem(`meeting-entry:${code}`, JSON.stringify({ name: user.name }));
    }
    router.push(`/meeting/${code}`);
  }

  return (
    <div className="flex min-h-dvh flex-col bg-white text-zoom-dark">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-zoom-invite-rule px-5 sm:px-[6.7%]">
        <Link href="/dashboard" aria-label="Zoom home">
          <Image src="/zoom-reference/logo-zoom@2x.png" alt="Zoom" width={110} height={32} className="h-auto w-[88px] sm:w-[110px]" priority />
        </Link>
        <nav className="flex items-center gap-6 text-xs text-zoom-blue"><Link href="/support">Support</Link><button type="button" className="flex items-center gap-1">English <span aria-hidden>⌄</span></button></nav>
      </header>

      <main className="flex flex-1 flex-col items-center px-4 pt-[96px] text-center sm:pt-[100px]">
        <h1 className="text-2xl font-semibold">Join meeting</h1>
        <div className="mt-[68px] flex w-full max-w-[400px] flex-col gap-5">
          <button type="button" onClick={() => setMessage("The Zoom Workplace app cannot be opened from this local assessment. Join from your browser to continue.")} className="h-12 rounded-lg bg-zoom-schedule-action px-4 text-[15px] font-medium text-white hover:bg-zoom-schedule-action-hover">
            Join from Zoom Workplace app
          </button>
          <button type="button" onClick={joinInBrowser} className="h-12 rounded-lg border border-zoom-invite-outline bg-white px-4 text-[15px] font-medium hover:bg-zoom-invite-hover">
            Join from browser
          </button>
          {message && <div role="status" className="rounded-lg bg-blue-50 p-3 text-left text-sm text-zoom-room-avatar-muted">{message}<button type="button" onClick={joinInBrowser} className="ml-1 font-semibold text-zoom-blue underline">Join from browser</button></div>}
          <p className="text-sm">Don’t have the Zoom Workplace app installed? <button type="button" onClick={() => setMessage("This assessment runs in your browser. Choose ‘Join from browser’ to continue.")} className="text-zoom-blue">Download Now</button></p>
          <p className="pt-1 text-sm">By joining a meeting, you agree to our <Link href="/support#privacy" className="text-zoom-blue">Terms of Service</Link> and <Link href="/support#privacy" className="text-zoom-blue">Privacy Statement</Link></p>
        </div>
      </main>

      <footer className="px-4 pb-3 pt-8 text-center text-sm leading-6 text-zoom-invite-footer">
        <p>© 2026 Zoom Communications, Inc. All rights reserved.</p>
        <p>Trust Center | Acceptable Use Guidelines | Legal &amp; Compliance | Do Not Sell My Personal Information | Cookie Preferences</p>
      </footer>
    </div>
  );
}
