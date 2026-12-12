"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

/**
 * Sign in / sign up modelled on the Zoom web portal sign-in page:
 * centred wordmark and card, email + password, blue primary button,
 * then SSO and social sign-in options below a divider. Social/SSO
 * are honest placeholders in this clone — email and the demo
 * account are the working paths.
 */

const SOCIAL = [
  { label: "SSO", mark: "SSO" },
  { label: "Apple", mark: "" },
  { label: "Google", mark: "G" },
  { label: "Facebook", mark: "f" },
  { label: "Microsoft", mark: "M" },
];

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const { login, signup } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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
    "w-full rounded-[10px] border border-[#c9c9d4] px-3.5 py-3 text-[15px] font-normal outline-none transition placeholder:text-[#9a9aad] focus:border-[#0b5cff] focus:ring-[3px] focus:ring-blue-100";

  return (
    <main className="flex min-h-screen flex-col bg-white">
      <header className="flex items-center justify-between px-6 py-5 sm:px-10">
        <Link
          href="/"
          className="text-[34px] font-black lowercase leading-none tracking-[-0.045em] text-[#0b5cff]"
        >
          zoom
        </Link>
        <p className="text-sm text-[#747487]">
          {isSignup ? "Already have an account?" : "New to Zoom?"}{" "}
          <Link
            href={isSignup ? "/login" : "/signup"}
            className="font-semibold text-[#0b5cff] hover:underline"
          >
            {isSignup ? "Sign In" : "Sign Up Free"}
          </Link>
        </p>
      </header>

      <div className="flex flex-1 items-start justify-center px-4 pb-16 pt-6 sm:pt-10">
        <div className="w-full max-w-[400px]">
          <h1 className="text-center text-[32px] font-semibold tracking-tight text-[#232333]">
            {isSignup ? "Create your account" : "Sign In"}
          </h1>

          <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4">
            {isSignup && (
              <label className="flex flex-col gap-1.5 text-sm font-medium text-[#232333]">
                Name
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder="Your name"
                  className={inputClass}
                />
              </label>
            )}
            <label className="flex flex-col gap-1.5 text-sm font-medium text-[#232333]">
              Email address
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="Email address"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-[#232333]">
              Password
              <span className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={isSignup ? 8 : undefined}
                  placeholder="Password"
                  className={`${inputClass} pr-16`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((show) => !show)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-sm font-medium text-[#747487] hover:text-[#0b5cff]"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </span>
            </label>

            {!isSignup && (
              <div className="flex items-center justify-between text-sm">
                <label className="flex items-center gap-2 text-[#44445a]">
                  <input type="checkbox" defaultChecked className="h-4 w-4 accent-[#0b5cff]" />
                  Keep me signed in
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setError("Password reset is not wired up in this clone — use the demo login below.")
                  }
                  className="font-medium text-[#0b5cff] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
            )}

            {error && (
              <p className="rounded-[10px] bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-1 h-12 rounded-[10px] bg-[#0b5cff] text-base font-semibold text-white transition hover:bg-[#0a4fe0] disabled:opacity-60"
            >
              {submitting ? "Please wait…" : isSignup ? "Create account" : "Sign In"}
            </button>
          </form>

          <div className="mt-7 flex items-center gap-3 text-sm text-[#747487]">
            <span className="h-px flex-1 bg-[#e6e6eb]" />
            or sign in with
            <span className="h-px flex-1 bg-[#e6e6eb]" />
          </div>
          <div className="mt-5 flex items-center justify-center gap-3">
            {SOCIAL.map((provider) => (
              <button
                key={provider.label}
                type="button"
                title={`${provider.label} sign-in is a placeholder in this clone`}
                aria-label={`Sign in with ${provider.label} (placeholder)`}
                onClick={() =>
                  setError(
                    `${provider.label} sign-in is a placeholder here — use email or the demo login.`,
                  )
                }
                className="flex h-12 w-12 items-center justify-center rounded-full border border-[#e6e6eb] text-[15px] font-bold text-[#44445a] transition hover:border-[#0b5cff] hover:text-[#0b5cff]"
              >
                {provider.mark || (
                  <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden>
                    <path d="M12.15 3.5c-.72.94-1.92 1.66-3.04 1.58-.13 1.16.44 2.4 1.13 3.18.74.83 1.95 1.44 3.02 1.4.1-1.1-.39-2.38-1.1-3.17-.7-.8-1.83-1.4-2.9-1.37.93-.08 2.06-.78 2.89-1.62Zm4.02 2.9c-1.62-.1-3 .96-3.78.96-.77 0-1.97-.93-3.25-.91-1.67.03-3.21.97-4.07 2.47-1.74 3.01-.44 7.47 1.25 9.92.83 1.2 1.81 2.54 3.1 2.49 1.25-.05 1.72-.8 3.23-.8s1.94.8 3.26.78c1.35-.02 2.2-1.22 3.02-2.42.95-1.39 1.34-2.74 1.37-2.81-.03-.01-2.62-1-2.65-3.99-.03-2.5 2.04-3.69 2.14-3.74-1.18-1.72-3-1.91-3.62-1.95Z" />
                  </svg>
                )}
              </button>
            ))}
          </div>

          <p className="mt-8 rounded-[10px] bg-[#f7f7fa] px-4 py-3 text-center text-sm text-[#747487]">
            Demo login: <span className="font-semibold text-[#232333]">demo@zoomclone.app</span> /{" "}
            <span className="font-semibold text-[#232333]">Demo@1234</span>
          </p>
        </div>
      </div>

      <footer className="border-t border-[#e6e6eb] px-6 py-4 text-center text-xs text-[#747487]">
        Unofficial Zoom clone built for an educational assignment. Not affiliated with or endorsed by Zoom Video Communications, Inc. This is not the real Zoom website.
      </footer>
    </main>
  );
}
