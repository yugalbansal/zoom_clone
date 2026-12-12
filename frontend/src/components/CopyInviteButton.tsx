"use client";

import { useState } from "react";
import { Check, Link2 } from "lucide-react";
import { inviteLink } from "@/lib/format";

export default function CopyInviteButton({ meetingCode }: { meetingCode: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(inviteLink(meetingCode));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1.5 rounded-lg border border-zoom-border px-3 py-1.5 text-sm font-medium hover:bg-zoom-light"
    >
      {copied ? <Check className="h-4 w-4 text-green-600" /> : <Link2 className="h-4 w-4" />}
      {copied ? "Copied" : "Copy invite"}
    </button>
  );
}
