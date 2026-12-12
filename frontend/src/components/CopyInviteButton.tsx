"use client";

import { useEffect, useState } from "react";
import { Check, Link2 } from "lucide-react";
import { inviteLink } from "@/lib/format";

export default function CopyInviteButton({ meetingCode, pwd = "" }: { meetingCode: string; pwd?: string }) {
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState("");

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  async function copy() {
    const url = inviteLink(meetingCode, pwd);
    try {
      await navigator.clipboard.writeText(url);
      setManualLink("");
      setCopied(true);
    } catch {
      setManualLink(url);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={copy}
        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-zoom-border px-3 py-1.5 text-sm font-medium hover:bg-zoom-light"
      >
        {copied ? <Check className="h-4 w-4 text-green-600" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />}
        <span aria-live="polite">{copied ? "Copied" : "Copy invite"}</span>
      </button>
      {manualLink && <input aria-label="Invite link" readOnly value={manualLink} onFocus={(event) => event.target.select()} className="absolute left-0 top-full z-10 mt-1 w-48 rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900 shadow md:left-auto md:right-0" />}
    </div>
  );
}
