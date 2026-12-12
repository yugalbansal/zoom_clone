"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Modal from "./Modal";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { normaliseCodeInput } from "@/lib/format";

export default function JoinMeetingModal({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const router = useRouter();
  const [codeInput, setCodeInput] = useState("");
  const [displayName, setDisplayName] = useState(user?.name ?? "");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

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
      // Joining here validates the meeting exists before we navigate,
      // so the user sees the error in the modal, not on a blank room page.
      await api.joinMeeting(code, displayName.trim());
      sessionStorage.setItem(`meeting-entry:${code}`, JSON.stringify({ name: displayName.trim(), videoOff: true, muted: true }));
      router.push(`/meeting/${code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not join the meeting.");
      setSubmitting(false);
    }
  }

  return (
    <Modal title="Join Meeting" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Meeting ID or invite link
          <input
            value={codeInput}
            onChange={(event) => setCodeInput(event.target.value)}
            placeholder="123 4567 8901"
            autoFocus
            className="rounded-lg border border-zoom-border px-3 py-2.5 font-normal outline-none focus:border-zoom-blue focus:ring-2 focus:ring-blue-100"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Your name
          <input
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder="Display name"
            className="rounded-lg border border-zoom-border px-3 py-2.5 font-normal outline-none focus:border-zoom-blue focus:ring-2 focus:ring-blue-100"
          />
        </label>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-zoom-blue py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {submitting ? "Joining…" : "Join"}
        </button>
      </form>
    </Modal>
  );
}
