"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const { login, signup } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const isSignup = mode === "signup";

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (isSignup) await signup(name.trim(), email.trim(), password);
      else await login(email.trim(), password);
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
      setSubmitting(false);
    }
  }

  const inputClass =
    "rounded-lg border border-zoom-border px-3 py-2.5 font-normal outline-none focus:border-zoom-blue focus:ring-2 focus:ring-blue-100";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-white px-4 py-12">
      <Link href="/" className="text-4xl font-bold lowercase tracking-tight text-zoom-blue">
        zoom
      </Link>
      <h1 className="mt-6 text-2xl font-semibold">
        {isSignup ? "Create your account" : "Sign in"}
      </h1>
      <form onSubmit={handleSubmit} className="mt-8 flex w-full max-w-sm flex-col gap-4">
        {isSignup && (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} required className={inputClass} />
          </label>
        )}
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={isSignup ? 8 : undefined}
            className={inputClass}
          />
        </label>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-zoom-blue py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {submitting ? "Please wait…" : isSignup ? "Create account" : "Sign in"}
        </button>
      </form>
      <p className="mt-6 text-sm text-zoom-grey">
        {isSignup ? (
          <>Already have an account? <Link href="/login" className="font-medium text-zoom-blue hover:underline">Sign in</Link></>
        ) : (
          <>New here? <Link href="/signup" className="font-medium text-zoom-blue hover:underline">Create an account</Link></>
        )}
      </p>
      <p className="mt-2 text-sm text-zoom-grey">
        Demo login: demo@zoomclone.app / Demo@1234
      </p>
    </main>
  );
}
