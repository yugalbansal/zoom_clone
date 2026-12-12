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
      router.push(`/meeting/${code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not join the meeting.");
      setSubmitting(false);
    }
  }

  const inputClass =
    "rounded-lg border border-zoom-border px-3 py-2.5 font-normal outline-none focus:border-zoom-blue focus:ring-2 focus:ring-blue-100";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zoom-light px-4 py-12">
      <Link href="/" className="text-4xl font-bold lowercase tracking-tight text-zoom-blue">
        zoom
      </Link>
      <div className="mt-8 w-full max-w-sm rounded-2xl bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold">Join Meeting</h1>
        {meeting && (
          <p className="mt-2 text-sm text-zoom-grey">
            {meeting.title} · Hosted by {meeting.host_name}
          </p>
        )}
        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Meeting ID or invite link
            <input value={codeInput} onChange={(e) => setCodeInput(e.target.value)} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Your name
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputClass} />
          </label>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button
            type="submit"
            disabled={submitting || loading}
            className="rounded-lg bg-zoom-blue py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {submitting ? "Joining…" : "Join"}
          </button>
        </form>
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
