"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CalendarPlus,
  MessageCircle,
  MonitorUp,
  Plus,
  ShieldCheck,
  Sparkles,
  Video,
  X,
} from "lucide-react";
import LandingHeader from "@/components/landing/LandingHeader";
import ProductCards from "@/components/landing/ProductCards";

/**
 * Marketing landing page modelled on the zoom.com homepage screenshot:
 * dark navy header, announcement bar, gradient hero with a serif headline,
 * and a product-card row. Original implementation with CSS/SVG only.
 * The actual app lives at /dashboard; every call to action leads there,
 * to auth, or to a section on this page.
 */

const FEATURES = [
  {
    icon: Video,
    title: "New Meeting",
    text: "Start an instant meeting with a shareable ID and invite link.",
    href: "/dashboard",
    cta: "Start now",
  },
  {
    icon: Plus,
    title: "Join Meeting",
    text: "Join by meeting ID or invite link, with a display name first.",
    href: "/join",
    cta: "Join a meeting",
  },
  {
    icon: CalendarPlus,
    title: "Schedule",
    text: "Plan ahead and see upcoming meetings on your dashboard.",
    href: "/dashboard",
    cta: "Schedule one",
  },
  {
    icon: MonitorUp,
    title: "Share and chat",
    text: "Real peer-to-peer video, screen sharing, live chat and host controls.",
    href: "/dashboard",
    cta: "Open dashboard",
  },
];

const PLANS = [
  {
    name: "Basic",
    price: "Free",
    blurb: "For personal meetings",
    points: ["Instant meetings", "Join by ID or link", "In-meeting chat"],
  },
  {
    name: "Pro",
    price: "For teams",
    blurb: "For growing teams",
    points: ["Scheduled meetings", "Host controls", "Screen sharing"],
  },
  {
    name: "Business",
    price: "For companies",
    blurb: "For larger organisations",
    points: ["Everything in Pro", "Admin controls", "Priority support"],
  },
];

export default function LandingPage() {
  const [announcementOpen, setAnnouncementOpen] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#0a0f2e] font-sans text-white">
      <LandingHeader />

      {announcementOpen && (
        <div className="px-4 pt-4 sm:px-6 lg:px-10">
          <div className="relative mx-auto flex max-w-[1280px] flex-wrap items-center justify-center gap-x-5 gap-y-3 rounded-2xl bg-[#232a4d] px-6 py-4 pr-12 text-center shadow-lg">
            <p className="flex items-center gap-2 text-[15px] font-medium sm:text-base">
              <Sparkles className="hidden h-5 w-5 text-sky-300 sm:block" />
              AI note taking that&apos;s secure, personalized, and under your control
            </p>
            <Link
              href="#features"
              className="rounded-full bg-gradient-to-r from-blue-500 via-violet-500 to-pink-500 px-5 py-2 text-sm font-semibold text-white hover:opacity-90"
            >
              Explore My Notes
            </Link>
            <button
              type="button"
              aria-label="Dismiss announcement"
              onClick={() => setAnnouncementOpen(false)}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden bg-gradient-to-b from-[#0a0f2e] via-[#101a5c] to-[#0b5cff]">
          <div
            aria-hidden
            className="pointer-events-none absolute -left-40 top-24 h-96 w-96 rounded-full bg-blue-500/30 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -right-32 top-64 h-96 w-96 rounded-full bg-violet-500/25 blur-3xl"
          />
          <div className="relative mx-auto max-w-5xl px-4 pb-4 pt-16 text-center sm:px-6 sm:pt-20">
            <h1
              className="text-[42px] font-normal leading-[1.08] tracking-tight sm:text-6xl lg:text-[76px]"
              style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
            >
              Find out what&apos;s possible
              <br />
              when work connects
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-blue-100 sm:text-lg">
              Bridge the gap between talking and doing with the AI-first work
              platform built for you.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="#products"
                className="rounded-full bg-[#0a0f2e] px-7 py-3.5 text-[15px] font-semibold text-white ring-1 ring-white/25 hover:bg-[#131a45]"
              >
                Explore products
              </Link>
              <Link
                href="#plans"
                className="rounded-full bg-white px-7 py-3.5 text-[15px] font-semibold text-[#0a0f2e] hover:bg-blue-50"
              >
                Find your plan
              </Link>
            </div>
          </div>
          <div className="relative pb-16">
            <ProductCards />
          </div>
        </section>

        {/* Features, wired to the real app */}
        <section id="features" className="bg-white text-[#232333]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <p className="text-center text-sm font-semibold uppercase tracking-widest text-[#0b5cff]">
              AI-first work platform
            </p>
            <h2
              className="mt-3 text-center text-4xl leading-tight sm:text-5xl"
              style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
            >
              Talking and doing, in one place
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-center text-[#747487]">
              Meetings with real video, live chat, screen sharing and host
              controls — try it straight from here, no login wall.
            </p>
            <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map((feature) => (
                <Link
                  key={feature.title}
                  href={feature.href}
                  className="group rounded-3xl border border-[#e6e6eb] bg-[#f7f7fa] p-6 transition hover:-translate-y-1 hover:shadow-lg"
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0b5cff] text-white">
                    <feature.icon className="h-6 w-6" />
                  </span>
                  <h3 className="mt-4 text-lg font-semibold">{feature.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#747487]">{feature.text}</p>
                  <span className="mt-4 block text-sm font-semibold text-[#0b5cff] group-hover:underline">
                    {feature.cta}
                  </span>
                </Link>
              ))}
            </div>
            <p className="mt-10 flex items-center justify-center gap-2 text-sm text-[#747487]">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Secure by design: encrypted peer-to-peer media, httpOnly session cookies.
            </p>
          </div>
        </section>

        {/* Plans */}
        <section id="plans" className="bg-[#f7f7fa] text-[#232333]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <h2
              className="text-center text-4xl leading-tight sm:text-5xl"
              style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
            >
              Find your plan
            </h2>
            <div className="mt-12 grid gap-5 md:grid-cols-3">
              {PLANS.map((plan, index) => (
                <div
                  key={plan.name}
                  className={`rounded-3xl p-7 shadow-sm ${
                    index === 1
                      ? "bg-[#0a0f2e] text-white ring-4 ring-[#0b5cff]/30"
                      : "bg-white"
                  }`}
                >
                  <h3 className="text-xl font-semibold">{plan.name}</h3>
                  <p className={`mt-1 text-sm ${index === 1 ? "text-blue-200" : "text-[#747487]"}`}>
                    {plan.blurb}
                  </p>
                  <p className="mt-5 text-3xl font-bold">{plan.price}</p>
                  <ul className="mt-5 space-y-2 text-sm">
                    {plan.points.map((point) => (
                      <li key={point} className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
                        {point}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href="/signup"
                    className={`mt-7 block rounded-full px-5 py-3 text-center text-sm font-semibold ${
                      index === 1
                        ? "bg-[#0b5cff] text-white hover:bg-blue-700"
                        : "bg-[#0a0f2e] text-white hover:bg-[#131a45]"
                    }`}
                  >
                    Sign Up Free
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer id="support" className="bg-[#0a0f2e] text-blue-100">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          <div>
            <p className="text-3xl font-bold lowercase tracking-tight text-white">zoom</p>
            <p className="mt-3 text-sm leading-relaxed">
              The AI-first work platform built for you.
            </p>
          </div>
          {[
            {
              title: "Products",
              links: [
                { label: "Meetings", href: "/dashboard" },
                { label: "Phone", href: "#products" },
                { label: "Webinars", href: "#products" },
                { label: "Rooms", href: "#products" },
              ],
            },
            {
              title: "Company",
              links: [
                { label: "Pricing", href: "#plans" },
                { label: "Features", href: "#features" },
                { label: "Sign in", href: "/login" },
                { label: "Sign up free", href: "/signup" },
              ],
            },
            {
              title: "Support",
              links: [
                { label: "Join a meeting", href: "/join" },
                { label: "Dashboard", href: "/dashboard" },
                { label: "Find your plan", href: "#plans" },
                { label: "Explore products", href: "#products" },
              ],
            },
          ].map((column) => (
            <nav key={column.title} aria-label={column.title}>
              <h3 className="font-semibold text-white">{column.title}</h3>
              <ul className="mt-3 space-y-2 text-sm">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <Link href={link.href} className="hover:text-white hover:underline">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="border-t border-white/10 px-4 py-5 text-center text-xs text-blue-200/70">
          Zoom clone built as a full-stack take-home. Landing visuals are original
          CSS/SVG placeholders.
        </div>
      </footer>

      {/* Chat button, bottom-right like the reference screenshot */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3">
        {chatOpen && (
          <div className="w-72 rounded-3xl bg-white p-5 text-[#232333] shadow-2xl">
            <p className="font-semibold">Need a hand?</p>
            <p className="mt-1 text-sm text-[#747487]">
              Start a meeting, join one, or head to your dashboard.
            </p>
            <div className="mt-4 flex flex-col gap-2 text-sm font-semibold">
              <Link href="/dashboard" className="rounded-full bg-[#0b5cff] px-4 py-2.5 text-center text-white hover:bg-blue-700">
                Open dashboard
              </Link>
              <Link href="/join" className="rounded-full border border-[#e6e6eb] px-4 py-2.5 text-center hover:bg-[#f7f7fa]">
                Join a meeting
              </Link>
            </div>
          </div>
        )}
        <button
          type="button"
          aria-label={chatOpen ? "Close chat" : "Open chat"}
          onClick={() => setChatOpen((open) => !open)}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0b5cff] text-white shadow-2xl hover:bg-blue-700"
        >
          {chatOpen ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
        </button>
      </div>
    </div>
  );
}
