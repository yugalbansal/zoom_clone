"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarPlus,
  MessageCircle,
  MonitorUp,
  Plus,
  ShieldCheck,
  Star,
  Video,
  X,
} from "lucide-react";
import LandingHeader from "@/components/landing/LandingHeader";
import ProductCards from "@/components/landing/ProductCards";

/**
 * Marketing landing page cloned from the live zoom.com homepage
 * structure (checked 2026-12-12): header, announcement bar, gradient
 * hero, product-card carousel, platform tabs, logo row, ratings,
 * customer stories, what's new, plans and a dense footer.
 * Original implementation; imagery is generated photography and
 * CSS panels, longer copy is paraphrased in the same placement.
 * The actual app lives at /dashboard.
 */

const SERIF = { fontFamily: "Georgia, 'Times New Roman', serif" } as const;

const PLATFORM_TABS = [
  {
    label: "Collaboration",
    title: "Meet, chat and create together",
    text: "Video meetings, team chat, whiteboards and docs in one workspace, so conversations turn into finished work without switching apps.",
  },
  {
    label: "Customer support",
    title: "Support customers on every channel",
    text: "Voice, video and chat support with AI assistance that helps agents resolve questions faster and keeps customers informed.",
  },
  {
    label: "Marketing",
    title: "Turn events into pipeline",
    text: "Webinars and virtual events that capture registrations, engage audiences live, and follow up automatically afterwards.",
  },
  {
    label: "Sales",
    title: "Sell with every conversation",
    text: "Record, summarise and analyse sales calls so reps spend less time on notes and more time with customers.",
  },
  {
    label: "Employee engagement",
    title: "Keep every employee connected",
    text: "Company news, recognition and community spaces that bring hybrid and frontline teams into the same conversation.",
  },
];

const LOGOS = [
  "The New York Times",
  "Walmart",
  "Werner",
  "Moffitt",
  "ExxonMobil",
  "Capital One",
];

const RATINGS = [
  { score: "4.5/5", detail: "out of 7k reviews", source: "Gartner Peer Insights" },
  { score: "4.6/5", detail: "out of 63.9k reviews", source: "G2" },
  { score: "8.6/10", detail: "out of 6k reviews", source: "TrustRadius" },
];

const STORIES = [
  {
    company: "Major League Baseball",
    title: "Expanding the employee and fan experience",
    quote:
      "A technology-first approach keeps staff and fans connected, wherever the game takes them.",
    person: "Chief Revenue Officer",
    tone: "from-[#0a1440] to-[#0b5cff]",
  },
  {
    company: "TheShareCo",
    title: "Advancing mental wellness with video",
    quote:
      "Flexible video layouts made support feel personal, even on a small phone screen.",
    person: "Founder and CEO",
    tone: "from-teal-700 to-emerald-500",
  },
  {
    company: "Cricut",
    title: "Call abandonment cut by 90%",
    quote:
      "Everything moved into one clean platform instead of a dozen open tabs.",
    person: "Member Care QA Specialist",
    tone: "from-violet-800 to-fuchsia-600",
  },
  {
    company: "Capital One",
    title: "A connected, collaborative workforce",
    quote:
      "People-centred tools help teams do their best work and stay close to customers.",
    person: "VP, Tech Talent Acquisition",
    tone: "from-[#123a7a] to-sky-500",
  },
];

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

const FOOTER_COLUMNS = [
  {
    title: "About",
    links: ["Company", "Careers", "Investors", "Press", "Sustainability"],
  },
  {
    title: "Products",
    links: ["Meetings", "Phone", "Webinars", "Rooms", "Contact Center"],
  },
  {
    title: "Solutions",
    links: ["Education", "Healthcare", "Government", "Financial services", "Retail"],
  },
  {
    title: "Resources",
    links: ["Blog", "Customer stories", "Events", "Developers", "Community"],
  },
  {
    title: "Support",
    links: ["Help centre", "Join a meeting", "Dashboard", "Find your plan", "Contact sales"],
  },
];

function footerHref(label: string): string {
  if (label === "Meetings" || label === "Dashboard") return "/dashboard";
  if (label === "Join a meeting") return "/join";
  if (label === "Find your plan" || label === "Contact sales") return "#plans";
  if (label === "Customer stories") return "#stories";
  return "#products";
}

export default function LandingPage() {
  const [announcementOpen, setAnnouncementOpen] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(0);

  return (
    <div className="min-h-screen bg-[#05082e] font-sans text-white">
      <LandingHeader />

      {announcementOpen && (
        <div className="bg-[#05082e] px-5 pt-3">
          <div className="relative flex flex-wrap items-center justify-center gap-x-6 gap-y-3 rounded-[14px] bg-[#222a52] px-8 py-3.5 pr-14 text-center">
            <p className="text-[16px] font-medium">
              AI note taking that&apos;s secure, personalized, and under your control
            </p>
            <Link
              href="#features"
              className="flex h-10 items-center rounded-lg bg-gradient-to-r from-[#2f6bff] via-[#7b4dff] to-[#e94b9b] px-5 text-[15px] font-semibold text-white hover:opacity-90"
            >
              Explore My Notes
            </Link>
            <button
              type="button"
              aria-label="Dismiss announcement"
              onClick={() => setAnnouncementOpen(false)}
              className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full p-1.5 hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      <main>
        {/* Hero — gradient, serif headline and buttons matched to zoom.com */}
        <section className="relative overflow-hidden bg-[linear-gradient(180deg,#05082e_0%,#0d1660_30%,#1c2f9e_58%,#3550c8_80%,#5b6fe0_100%)]">
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-10 h-[480px] w-[900px] -translate-x-1/2 rounded-full bg-[#2f6bff]/25 blur-3xl"
          />
          <div className="relative mx-auto max-w-6xl px-4 pt-[52px] text-center sm:px-6">
            <h1
              className="text-[44px] font-medium leading-[1.12] tracking-[-0.01em] sm:text-6xl lg:text-[68px]"
              style={SERIF}
            >
              Find out what&apos;s possible
              <br />
              when work connects
            </h1>
            <p className="mx-auto mt-7 max-w-3xl text-[17px] leading-relaxed text-[#dbe4ff] sm:text-[19px] xl:whitespace-nowrap">
              Bridge the gap between talking and doing with the AI-first work
              platform built for you.
            </p>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-3.5">
              <Link
                href="#products"
                className="flex h-[54px] items-center rounded-[12px] bg-[#05082e] px-8 text-base font-semibold text-white ring-1 ring-white/20 hover:bg-[#10164d]"
              >
                Explore products
              </Link>
              <Link
                href="#plans"
                className="flex h-[54px] items-center rounded-[12px] bg-white px-8 text-base font-semibold text-[#05082e] hover:bg-blue-50"
              >
                Find your plan
              </Link>
            </div>
          </div>
          <div className="relative">
            <ProductCards />
          </div>
        </section>

        {/* One platform tabs, as on the live homepage */}
        <section className="bg-white text-[#232333]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <h2 className="text-center text-4xl leading-tight sm:text-5xl" style={SERIF}>
              One platform.
              <br />
              Endless ways to work together.
            </h2>
            <div className="mt-10 flex flex-wrap justify-center gap-2" role="tablist" aria-label="Platform areas">
              {PLATFORM_TABS.map((tab, index) => (
                <button
                  key={tab.label}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === index}
                  onClick={() => setActiveTab(index)}
                  className={`rounded-full px-5 py-2.5 text-[15px] font-semibold transition ${
                    activeTab === index
                      ? "bg-[#05082e] text-white"
                      : "bg-[#f0f0f5] text-[#44445a] hover:bg-[#e4e4ee]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="mt-10 grid items-center gap-10 rounded-[28px] bg-[#f7f7fa] p-8 sm:p-12 lg:grid-cols-2">
              <div>
                <h3 className="text-3xl font-semibold leading-tight">
                  {PLATFORM_TABS[activeTab].title}
                </h3>
                <p className="mt-4 text-[17px] leading-relaxed text-[#5c5c72]">
                  {PLATFORM_TABS[activeTab].text}
                </p>
                <Link
                  href="/dashboard"
                  className="mt-6 inline-flex items-center gap-2 font-semibold text-[#0b5cff] hover:underline"
                >
                  Try it in the app <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
              {/* Mock workspace panel, original CSS only */}
              <div className="overflow-hidden rounded-2xl bg-[#11164d] shadow-2xl">
                <div className="flex items-center gap-1.5 px-4 py-3">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                  <span className="ml-3 text-xs font-medium text-blue-200">
                    {PLATFORM_TABS[activeTab].label}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 px-4 pb-4">
                  {["from-blue-500 to-indigo-700", "from-violet-500 to-purple-800", "from-sky-400 to-blue-700", "from-indigo-500 to-blue-900", "from-cyan-500 to-sky-700", "from-purple-500 to-violet-800"].map(
                    (tone) => (
                      <span key={tone} className={`flex aspect-video items-end rounded-lg bg-gradient-to-br p-2 ${tone}`}>
                        <span className="h-2 w-1/2 rounded-full bg-white/70" />
                      </span>
                    ),
                  )}
                </div>
                <div className="flex items-center justify-center gap-3 bg-[#0a0f2e] py-3 text-white">
                  <Video className="h-5 w-5" />
                  <MessageCircle className="h-5 w-5" />
                  <MonitorUp className="h-5 w-5" />
                  <span className="rounded-md bg-[#e02828] px-3 py-1 text-xs font-semibold">Leave</span>
                </div>
              </div>
            </div>

            {/* Logo row + ratings */}
            <div className="mt-16 flex flex-wrap items-center justify-center gap-x-12 gap-y-5 text-[#8a8a9e]">
              {LOGOS.map((logo) => (
                <span key={logo} className="text-lg font-bold tracking-tight" style={logo.includes("Times") ? SERIF : undefined}>
                  {logo}
                </span>
              ))}
            </div>
            <div className="mt-14 grid gap-8 text-center sm:grid-cols-3">
              {RATINGS.map((rating) => (
                <div key={rating.source}>
                  <p className="flex items-center justify-center gap-1 text-[#f5a623]">
                    {Array.from({ length: 5 }).map((_, index) => (
                      <Star key={index} className="h-5 w-5 fill-current" />
                    ))}
                  </p>
                  <p className="mt-2 text-3xl font-bold">{rating.score}</p>
                  <p className="text-sm text-[#747487]">{rating.detail}</p>
                  <p className="mt-1 font-semibold">{rating.source}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Customer stories */}
        <section id="stories" className="bg-[#f7f7fa] text-[#232333]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <p className="text-sm font-semibold uppercase tracking-widest text-[#0b5cff]">
              Customer stories
            </p>
            <h2 className="mt-3 max-w-2xl text-4xl leading-tight sm:text-5xl" style={SERIF}>
              Teams everywhere connect here
            </h2>
            <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {STORIES.map((story) => (
                <article key={story.company} className="flex flex-col overflow-hidden rounded-[22px] bg-white shadow-sm">
                  <div className={`flex h-36 items-end bg-gradient-to-br p-5 ${story.tone}`}>
                    <p className="text-lg font-bold text-white">{story.company}</p>
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <h3 className="font-semibold leading-snug">{story.title}</h3>
                    <p className="mt-2 flex-1 text-sm leading-relaxed text-[#5c5c72]">
                      &ldquo;{story.quote}&rdquo;
                    </p>
                    <p className="mt-4 text-sm font-semibold">{story.person}</p>
                    <Link href="#stories" className="mt-2 text-sm font-semibold text-[#0b5cff] hover:underline">
                      Read more
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Features, wired to the real app */}
        <section id="features" className="bg-white text-[#232333]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <p className="text-center text-sm font-semibold uppercase tracking-widest text-[#0b5cff]">
              AI-first work platform
            </p>
            <h2 className="mt-3 text-center text-4xl leading-tight sm:text-5xl" style={SERIF}>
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

        {/* What's new */}
        <section className="bg-[#05082e]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <p className="text-sm font-semibold uppercase tracking-widest text-sky-300">
              What&apos;s new
            </p>
            <h2 className="mt-3 text-4xl leading-tight sm:text-5xl" style={SERIF}>
              Making news, making impact
            </h2>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {[
                ["AI note taking", "Notes, summaries and action items captured automatically from every meeting."],
                ["Real video, built in", "Peer-to-peer video, screen sharing and host controls, right in the browser."],
                ["One link to join", "Share an invite link or meeting ID and guests are in within seconds."],
              ].map(([title, text]) => (
                <article key={title} className="rounded-[22px] bg-white/[0.06] p-6 ring-1 ring-white/10">
                  <h3 className="text-lg font-semibold">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-blue-100/85">{text}</p>
                  <Link href="/dashboard" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-sky-300 hover:underline">
                    Learn more <ArrowRight className="h-4 w-4" />
                  </Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Plans */}
        <section id="plans" className="bg-[#f7f7fa] text-[#232333]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <h2 className="text-center text-4xl leading-tight sm:text-5xl" style={SERIF}>
              Find your plan
            </h2>
            <div className="mt-12 grid gap-5 md:grid-cols-3">
              {PLANS.map((plan, index) => (
                <div
                  key={plan.name}
                  className={`rounded-3xl p-7 shadow-sm ${
                    index === 1 ? "bg-[#05082e] text-white ring-4 ring-[#0b5cff]/30" : "bg-white"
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
                    className={`mt-7 block rounded-[10px] px-5 py-3 text-center text-sm font-semibold ${
                      index === 1
                        ? "bg-[#0b5cff] text-white hover:bg-[#0a4fe0]"
                        : "bg-[#05082e] text-white hover:bg-[#10164d]"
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

      <footer id="support" className="bg-[#05082e] text-blue-100">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-8 border-b border-white/10 pb-10">
            <div>
              <p className="text-[34px] font-black lowercase leading-none tracking-[-0.045em] text-white">
                zoom
              </p>
              <p className="mt-3 max-w-xs text-sm leading-relaxed">
                One platform to connect — meetings, phone, chat and more.
              </p>
            </div>
            <div className="text-sm">
              <p className="font-semibold text-white">Get in touch</p>
              <p className="mt-2">+1.888.799.9666</p>
              <Link
                href="/signup"
                className="mt-4 inline-flex h-11 items-center rounded-[10px] bg-[#0b5cff] px-5 font-semibold text-white hover:bg-[#0a4fe0]"
              >
                Sign Up Free
              </Link>
            </div>
          </div>
          <div className="grid gap-10 pt-10 sm:grid-cols-2 lg:grid-cols-5">
            {FOOTER_COLUMNS.map((column) => (
              <nav key={column.title} aria-label={column.title}>
                <h3 className="font-semibold text-white">{column.title}</h3>
                <ul className="mt-3 space-y-2 text-sm">
                  {column.links.map((label) => (
                    <li key={label}>
                      <Link href={footerHref(label)} className="hover:text-white hover:underline">
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-blue-200/70 sm:px-6">
            <span>Unofficial Zoom clone built for an educational assignment. Not affiliated with or endorsed by Zoom Video Communications, Inc. This is not the real Zoom website.</span>
            <span className="flex gap-5">
              <Link href="#support" className="hover:text-white">Privacy</Link>
              <Link href="#support" className="hover:text-white">Terms</Link>
              <Link href="#support" className="hover:text-white">Accessibility</Link>
              <span>English (US)</span>
            </span>
          </div>
        </div>
      </footer>

      {/* Chat button, bottom-right like the reference */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3">
        {chatOpen && (
          <div className="w-72 rounded-3xl bg-white p-5 text-[#232333] shadow-2xl">
            <p className="font-semibold">How can I assist you?</p>
            <p className="mt-1 text-sm text-[#747487]">
              Start a meeting, join one, or head to your dashboard.
            </p>
            <div className="mt-4 flex flex-col gap-2 text-sm font-semibold">
              <Link href="/dashboard" className="rounded-[10px] bg-[#0b5cff] px-4 py-2.5 text-center text-white hover:bg-[#0a4fe0]">
                Open dashboard
              </Link>
              <Link href="/join" className="rounded-[10px] border border-[#e6e6eb] px-4 py-2.5 text-center hover:bg-[#f7f7fa]">
                Join a meeting
              </Link>
            </div>
          </div>
        )}
        <button
          type="button"
          aria-label={chatOpen ? "Close chat" : "Open chat"}
          onClick={() => setChatOpen((open) => !open)}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0b5cff] text-white shadow-2xl hover:bg-[#0a4fe0]"
        >
          {chatOpen ? <X className="h-6 w-6" /> : <MessageCircle className="h-7 w-7 fill-white" />}
        </button>
      </div>
    </div>
  );
}
