"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "@/components/LocalLink";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, KeyRound } from "lucide-react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

type Step = "birth-year" | "email" | "credentials";

const benefits = [
  "Up to 40 minutes and 100 participants per meeting",
  "Share AI Docs",
  "Three editable whiteboards",
  "Unlimited instant messaging",
  "Up to five two-minute video messages",
];
const providers = ["SSO", "Apple", "Google", "Facebook", "Microsoft"];
const terms = "/terms";
const privacy = "/privacy";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const { login, signup, loading } = useAuth();
  const router = useRouter();
  const isSignup = mode === "signup";
  const [step, setStep] = useState<Step>(isSignup ? "birth-year" : "email");
  const [birthYear, setBirthYear] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const birthStep = step === "birth-year";
  const validYear = /^\d{4}$/.test(birthYear) && Number(birthYear) >= 1900 && Number(birthYear) <= new Date().getFullYear() - 13;
  const title = birthStep ? "Get started with Zoom" : isSignup ? step === "email" ? "Sign up" : "Create your account" : "Sign in";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (step === "birth-year") {
      if (!validYear) {
        setError("Enter a valid four-digit birth year.");
        return;
      }
      setBirthYear("");
      setStep("email");
      return;
    }
    if (step === "email") {
      setEmail(email.trim());
      setStep("credentials");
      return;
    }
    if (submitting || loading) return;
    setSubmitting(true);
    try {
      if (isSignup) await signup(name.trim(), email, password);
      else await login(email, password);
      // Return to where the user was headed; only same-site paths are
      // honoured so the parameter cannot become an open redirect.
      const next = new URLSearchParams(window.location.search).get("next");
      router.push(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
      setSubmitting(false);
    }
  }

  function changeEmail() {
    setPassword("");
    setShowPassword(false);
    setError("");
    setStep("email");
  }

  return (
    <div className="min-h-dvh bg-white text-zoom-dark">
      <header className="flex h-16 items-center justify-between gap-4 border-b border-zoom-border bg-white px-5 text-sm sm:px-10 lg:pl-[54px]">
        <Link href="/" aria-label="Zoom home" className="shrink-0">
          <Image src="/zoom-reference/logo-zoom@2x.png" alt="Zoom" width={110} height={32} className="h-auto w-[85px] sm:w-[110px]" priority />
        </Link>
        <nav aria-label="Account" className="flex items-center gap-4 whitespace-nowrap sm:gap-6">
          <span><span className="hidden sm:inline">{isSignup ? "Already have an account? " : "New to Zoom? "}</span><Link href={isSignup ? "/login" : "/signup"} className="text-zoom-blue hover:underline">{isSignup ? "Sign In" : "Sign Up Free"}</Link></span>
          <Link href="/support" className="text-zoom-blue hover:underline">Support</Link>
          <details className="relative hidden text-zoom-blue sm:block">
            <summary className="flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden">English <ChevronDown size={14} aria-hidden /></summary>
            <div className="absolute right-0 top-full z-10 mt-2 grid min-w-36 gap-3 rounded-lg border border-zoom-border bg-white p-4 text-zoom-dark">
              <span aria-current="true" className="font-medium">English</span>
              <span className="text-zoom-grey" title="Only English is available in this clone">Español</span>
              <span className="text-zoom-grey" title="Only English is available in this clone">Français</span>
            </div>
          </details>
        </nav>
      </header>

      <main className="grid min-h-[calc(100dvh-4rem)] lg:grid-cols-[38.55%_minmax(0,1fr)]">
        <aside className="zoom-auth-side relative hidden lg:block" aria-label={isSignup ? "Zoom Basic plan" : "Zoomtopia"}>
          {isSignup ? (
            <div className={`px-8 ${birthStep ? "pt-6" : "pt-8"}`}>
              <Image src={`/zoom-reference/auth/${birthStep ? "signup-birth" : "signup-email"}.png`} width={346} height={258} alt="" className={`mx-auto w-full max-w-[346px] object-contain ${birthStep ? "h-[242px]" : "h-[258px]"}`} priority />
              <section className="zoom-auth-benefits mt-8 rounded-[20px] bg-white px-6 py-8">
                <h2 className="mb-6 text-2xl font-semibold tracking-tight">Create your free Basic account</h2>
                <ul className="space-y-4 text-sm leading-tight">
                  {benefits.map(benefit => <li key={benefit} className="flex items-center gap-3"><span className="zoom-auth-check grid size-[18px] shrink-0 place-items-center rounded-full text-white"><Check size={12} strokeWidth={2.5} aria-hidden /></span>{benefit}</li>)}
                </ul>
              </section>
            </div>
          ) : (
            <Link href="/support" aria-label="Watch Zoomtopia on demand" className="absolute right-[-78px] top-1/2 z-10 w-[430px] max-w-[calc(100%+46px)] -translate-y-1/2">
              <Image src="/zoom-reference/auth/signin-promo.png" alt="Watch the Zoomtopia 2026 product announcements on demand" width={1006} height={708} className="h-auto w-full" priority />
            </Link>
          )}
        </aside>

        <div className={`flex min-w-0 flex-col items-center px-5 pb-7 ${birthStep ? "justify-center py-12" : isSignup ? "pt-14" : "pt-10"}`}>
          <h1 className="text-center text-[34px] font-semibold leading-tight tracking-tight">{title}</h1>
          {birthStep && <p className="mt-10 text-center text-sm">Enter your birth year to get started. This information stays on this screen.</p>}
          <form method="post" onSubmit={handleSubmit} className={`flex w-full flex-col gap-4 ${isSignup ? "max-w-[346px]" : "max-w-[360px]"} ${birthStep ? "mt-7" : "mt-8"}`}>
            {step === "birth-year" && (
              <label className="zoom-auth-field">
                <span>Birth year</span>
                <input autoFocus autoComplete="off" inputMode="numeric" maxLength={4} pattern="[0-9]{4}" value={birthYear} required onChange={event => setBirthYear(event.target.value.replace(/[^0-9]/g, ""))} />
              </label>
            )}
            {step === "email" && (
              <label className="zoom-auth-field">
                <span>Email address</span>
                <input autoFocus type="email" value={email} autoComplete={isSignup ? "email" : "username"} maxLength={255} required onChange={event => setEmail(event.target.value)} />
              </label>
            )}
            {step === "credentials" && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 break-all">{email}</span>
                  <button type="button" onClick={changeEmail} className="text-zoom-blue hover:underline">Edit email</button>
                </div>
                {isSignup && <label className="zoom-auth-field"><span>Full name</span><input autoFocus autoComplete="name" maxLength={120} value={name} required onChange={event => setName(event.target.value)} /></label>}
                <label className="zoom-auth-field">
                  <span>Password</span>
                  <input autoFocus={!isSignup} type={showPassword ? "text" : "password"} autoComplete={isSignup ? "new-password" : "current-password"} maxLength={72} minLength={isSignup ? 8 : undefined} value={password} required onChange={event => setPassword(event.target.value)} className="pr-16" />
                  <button type="button" onClick={() => setShowPassword(show => !show)} className="absolute bottom-2.5 right-3 text-sm text-zoom-grey hover:text-zoom-blue">{showPassword ? "Hide" : "Show"}</button>
                </label>
              </>
            )}
            {error && <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={submitting || loading || (birthStep ? !validYear : isSignup && step === "email" && !email.trim())} className="zoom-auth-submit h-10 rounded-xl text-sm font-medium text-white">
              {submitting ? "Please wait…" : step === "credentials" ? isSignup ? "Create account" : "Sign in" : isSignup ? "Continue" : "Next"}
            </button>
            {isSignup && step === "email" && <p className="text-sm leading-snug text-zoom-grey">By continuing, you agree to <Link href={privacy} className="text-zoom-blue hover:underline">Zoom’s Privacy Statement</Link> and <Link href={terms} className="text-zoom-blue hover:underline">Terms of Service</Link>.</p>}
          </form>

          {step === "email" && (
            <div className={`w-full max-w-[376px] ${isSignup ? "mt-10" : "mt-7"}`}>
              <p className="flex items-center gap-3 whitespace-nowrap text-sm text-zoom-grey before:h-px before:flex-1 before:bg-zoom-border after:h-px after:flex-1 after:bg-zoom-border">{isSignup ? "Or sign up with" : "Or sign in with"}</p>
              <ul aria-label="Account providers" className="mt-6 grid grid-cols-5 gap-1">
                {providers.map(provider => <li key={provider} className="flex flex-col items-center gap-2 text-center text-xs text-zoom-grey sm:text-sm">
                  <button type="button" disabled title={`${provider} is unavailable in the assessment app`} aria-label={provider} className="grid size-12 place-items-center rounded-2xl border border-zoom-border bg-white">
                    {provider === "SSO" ? <KeyRound size={18} className="text-black" aria-hidden /> : <Image src={`/zoom-reference/auth/${provider.toLowerCase()}.svg`} alt="" width={18} height={18} />}
                  </button>
                  {provider}
                </li>)}
              </ul>
            </div>
          )}
          {!birthStep && (
            <div className="mt-10 w-full max-w-[360px] text-center text-sm leading-snug text-zoom-grey">
              {!isSignup && <><Link href="/support#account" className="text-zoom-blue hover:underline">Forgot email?</Link><nav aria-label="Help and legal" className="mb-4 mt-8 flex flex-wrap justify-center gap-4 text-zoom-blue"><Link href="/support">Help</Link><Link href={terms}>Terms</Link><Link href={privacy}>Privacy</Link></nav></>}
              <p>Assessment project · <Link href="/dashboard" className="text-zoom-blue hover:underline">Open demo</Link></p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
