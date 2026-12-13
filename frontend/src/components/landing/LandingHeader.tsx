"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import Image from "next/image";
import Link from "@/components/LocalLink";
import { AppWindow, CalendarDays, CalendarClock, ChevronDown, Download, Globe2, Grip, Mail, MessagesSquare, Monitor, Phone, PlaySquare, Plus, Search, Video, Presentation } from "lucide-react";

const productLinks = [
  { label: "Meetings", href: "/dashboard" },
  { label: "Zoom Workplace", href: "" },
  { label: "Phone", href: "" },
  { label: "Webinars", href: "" },
];

const meetLinks = [
  { label: "New Meeting", href: "/dashboard?host=1" },
  { label: "Join", href: "/join" },
  { label: "Schedule", href: "/dashboard?schedule=1" },
];

function Menu({ label, icon, links }: { label: string; icon?: string; links: { label: string; href: string }[] }) {
  return (
    <details className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-1 whitespace-nowrap rounded-md py-2 [&::-webkit-details-marker]:hidden">
        {icon && <Image src={icon} alt="" width={18} height={18} className="mr-1" />}
        {label}<ChevronDown size={13} aria-hidden />
      </summary>
      <div className="absolute right-0 top-full z-30 min-w-44 rounded-xl bg-white p-2 text-[#02052f] shadow-xl lg:left-0 lg:right-auto">
        {links.map((item) =>
          item.href ? (
            <Link key={item.label} href={item.href} className="block whitespace-nowrap rounded-lg px-3 py-2.5 hover:bg-blue-50">{item.label}</Link>
          ) : (
            <span key={item.label} aria-disabled="true" title="Not included in this assessment clone" className="block cursor-not-allowed whitespace-nowrap rounded-lg px-3 py-2.5 opacity-50">{item.label}</span>
          ),
        )}
      </div>
    </details>
  );
}

const apps = [
  ["Meetings", Video, "/meetings"], ["Chat", MessagesSquare, "/chat"], ["Phone", Phone, ""],
  ["Mail & Calendar", Mail, "/calendar"], ["Scheduler", CalendarClock, "/scheduler"], ["Whiteboard", Presentation, "/whiteboards"],
  ["Clips", PlaySquare, ""], ["Rooms", Monitor, ""], ["Zoom Marketplace", AppWindow, ""],
] as const;

export default function LandingHeader() {
  const { user, logout } = useAuth();
  // The demo account is a real signed-in session (the assignment's default
  // user), so it keeps the avatar and menu like any other account.
  const signedIn = Boolean(user);
  const initials = user?.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
  const [open, setOpen] = useState<"apps" | "account" | null>(null);
  const [logoutError, setLogoutError] = useState("");
  const menus = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!menus.current?.contains(event.target as Node)) setOpen(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { menus.current?.querySelector<HTMLButtonElement>(`[data-trigger="${open}"]`)?.focus(); setOpen(null); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return (
    <header className="relative z-20 bg-[#080e30] text-white">
      <nav aria-label="Main" className="mx-auto flex h-[78px] max-w-[1920px] items-center gap-4 px-4 text-[15px] sm:gap-7 sm:px-6">
        <Link href="/" className="shrink-0" aria-label="Zoom home">
          <Image src="/zoom-reference/logo-zoom-white@2x.png" alt="Zoom" width={114} height={34} className="h-auto w-[83px] sm:w-[114px]" priority />
        </Link>
        <div className="hidden items-center gap-7 xl:flex">
          <Menu label="Products" links={productLinks} />
          <Menu label="AI" icon="/zoom-reference/ai-companion-icon.svg" links={[
            { label: "ZoomMate", href: "" },
            { label: "My Notes", href: "" },
          ]} />
          <Menu label="Solutions" links={[
            { label: "Education", href: "" },
            { label: "Healthcare", href: "" },
          ]} />
          <Link href="/support">Pricing</Link>
        </div>
        <div className="ml-auto flex items-center gap-3 sm:gap-5 lg:gap-7">
          <Link href="/dashboard" aria-label="Search Zoom" className="hidden lg:block"><Search size={20} aria-hidden /></Link>
          <Link href="/" aria-label="Zoom English site" className="hidden xl:block"><Globe2 size={20} aria-hidden /></Link>
          <Menu label="Meet" links={meetLinks} />
          {!signedIn && <Link href="/login" className="whitespace-nowrap">Sign In</Link>}
          <Link href="/support" className="hidden lg:block">Support</Link>
          <Link href="/support" className="hidden whitespace-nowrap rounded-xl bg-[#e5eefc] px-5 py-3 font-medium text-[#02052f] lg:block">Contact Sales</Link>
          <Link href={signedIn ? "#news" : "/signup"} className="hidden whitespace-nowrap rounded-xl bg-[#0b5cff] px-5 py-3 font-semibold text-white hover:bg-blue-700 sm:block">{signedIn ? "What’s New" : "Sign Up Free"}</Link>
          <div ref={menus} className="flex items-center gap-3">
            <div className="sm:relative">
              <button type="button" data-trigger="apps" aria-label="Open Zoom Workplace apps" aria-expanded={open === "apps"} onClick={() => setOpen(open === "apps" ? null : "apps")} className="grid size-9 place-items-center rounded-lg hover:bg-white/15 aria-expanded:bg-white/15"><Grip size={19}/></button>
              {open === "apps" && <section aria-label="Zoom Workplace apps" className="absolute right-2 top-full mt-0 w-[min(400px,calc(100vw-16px))] overflow-y-auto rounded-xl bg-white text-[#02052f] shadow-xl sm:right-0 sm:mt-5 max-h-[calc(100dvh-84px)]">
                <div className="flex justify-between px-5 pt-5"><strong className="text-lg">Zoom Workplace</strong><Link href="/wc/home" className="self-center text-xs">View All</Link></div>
                <div className="grid grid-cols-3 px-2">{apps.map(([label, Icon, href]) => href ? <Link key={label} href={href} className="flex h-[89px] flex-col items-center justify-center gap-2 rounded-xl text-center text-xs hover:bg-blue-50"><Icon size={23} className="text-zoom-blue"/>{label}</Link> : <span key={label} aria-disabled="true" title="Not included in this assessment clone" className="flex h-[89px] cursor-not-allowed flex-col items-center justify-center gap-2 rounded-xl text-center text-xs opacity-50"><Icon size={23} className="text-zoom-blue"/>{label}</span>)}</div>
                <div className="border-t bg-slate-50 p-5">
                  <div className="grid grid-cols-3 text-center text-xs">
                    <details><summary className="flex cursor-pointer list-none flex-col items-center gap-2"><span className="grid size-10 place-items-center rounded-xl bg-orange-500 text-white"><Video size={20}/></span>New Meeting ⌄</summary><div className="mt-2 grid gap-2">{[["With Video On", "video-on"], ["With Video Off", "video-off"], ["Screen Share Only", "screen-share"]].map(([label, mode]) => <Link key={mode} href={`/dashboard?host=${mode}`}>{label}</Link>)}</div></details>
                    <Link href="/join" className="flex flex-col items-center gap-2"><span className="grid size-10 place-items-center rounded-xl bg-zoom-blue text-white"><Plus/></span>Join</Link>
                    <Link href="/meeting/schedule" className="flex flex-col items-center gap-2"><span className="grid size-10 place-items-center rounded-xl bg-zoom-blue text-white"><CalendarDays size={20}/></span>Schedule</Link>
                  </div>
                  <Link href="/support" className="mt-8 block rounded-xl bg-zoom-blue py-3 text-center font-semibold text-white">Contact sales</Link>
                </div>
              </section>}
            </div>
            {signedIn && <div className="sm:relative">
              <button data-trigger="account" aria-label="Account menu" aria-expanded={open === "account"} onClick={() => setOpen(open === "account" ? null : "account")} className="grid size-10 place-items-center rounded-full bg-blue-700 font-medium">{initials}</button>
              {open === "account" && <section aria-label="Account" className="absolute right-2 top-full w-[min(280px,95vw)] rounded-3xl bg-white p-3 text-[#02052f] shadow-xl sm:right-0 sm:mt-5">
                <Link href="/dashboard" className="flex items-center gap-3 rounded-xl bg-blue-50 p-3 font-semibold"><span className="grid size-10 place-items-center rounded-full bg-zoom-blue text-sm text-white">{initials}</span>{user?.name}</Link>
                <div className="my-5 flex flex-col divide-y font-semibold">{[["Settings", "/settings"], ["Profile", "/profile"], ["Web App", "/wc/home"]].map(([label, href]) => <Link key={label} href={href} className="px-3 py-2 hover:bg-blue-50">{label}</Link>)}<button className="px-3 py-2 text-left hover:bg-blue-50" onClick={async () => { try { await logout(); setOpen(null); } catch { setLogoutError("Could not sign out. Try again."); } }}>Sign Out</button></div>
                {logoutError && <p role="alert">{logoutError}</p>}
                <div className="mt-12 flex items-center gap-4 rounded-xl bg-blue-50 px-4 py-3"><Download size={22}/><span><small>Install on desktop</small><strong className="block">Download center</strong></span></div>
              </section>}
            </div>}
          </div>
        </div>
      </nav>
    </header>
  );
}
