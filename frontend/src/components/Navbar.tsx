"use client";

import Link from "@/components/LocalLink";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronDown, ChevronRight, Contact, CreditCard, Download, FileText, Home, LayoutGrid, MessageSquare, PanelTop, Phone, Search, Settings, UserRound, Video } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

export type HostMode = "video-off" | "video-on" | "screen-share";
type PortalMenu = "host" | "web-app" | "profile";

const hostOptions: { label: string; mode: HostMode }[] = [
  { label: "With Video Off", mode: "video-off" },
  { label: "With Video On", mode: "video-on" },
  { label: "Screen Share Only", mode: "screen-share" },
];

const webAppLinks: { label: string; href?: string; icon: typeof Home; badge?: string }[] = [
  { label: "Home", href: "/wc/home", icon: Home },
  { label: "Chat", href: "/chat", icon: MessageSquare },
  { label: "Phone", icon: Phone },
  { label: "Meetings", href: "/meetings", icon: Video },
  { label: "Hub", icon: LayoutGrid, badge: "NEW" },
  { label: "Canvas", icon: FileText },
  { label: "Contacts", href: "/contacts", icon: Contact },
  { label: "Whiteboards", href: "/whiteboards", icon: PanelTop },
];

const row = "flex min-h-9 w-full items-center gap-2 whitespace-nowrap rounded-md px-3 text-left text-sm font-normal hover:bg-blue-50 focus-visible:bg-blue-50 disabled:opacity-50";
const panel = "absolute right-0 top-full mt-2 rounded-lg border border-zoom-border bg-white py-1 text-zoom-dark shadow-lg";

export default function Navbar({ onSettings, onSchedule, onHost, compact = false }: {
  onSettings?: () => void;
  onSchedule?: () => void;
  onHost?: (mode: HostMode) => void;
  compact?: boolean;
}) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState<PortalMenu | null>(null);
  const [error, setError] = useState("");
  const [getAppOpen, setGetAppOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<Event | null>(null);

  useEffect(() => {
    const capture = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    window.addEventListener("beforeinstallprompt", capture);
    return () => window.removeEventListener("beforeinstallprompt", capture);
  }, []);
  const menus = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const initials = user?.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();

  useEffect(() => {
    if (!open) return;
    function handlePointer(event: PointerEvent) {
      if (event.target instanceof Node && !menus.current?.contains(event.target)) setOpen(null);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(null);
      trigger.current?.focus();
    }
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  function toggle(menu: PortalMenu, button: HTMLButtonElement) {
    trigger.current = button;
    setOpen(previous => previous === menu ? null : menu);
    setError("");
  }

  function host(mode: HostMode) {
    setOpen(null);
    if (onHost) onHost(mode);
    else router.push(`/dashboard?host=${mode}`);
  }

  async function handleLogout() {
    try {
      await logout();
      setOpen(null);
      router.push("/");
    } catch {
      setError("Could not sign out. Try again.");
    }
  }

  async function handleAddAccount() {
    // One account at a time in this clone: sign out, then sign in
    // with the other account.
    try {
      await logout();
      setOpen(null);
      router.push("/login");
    } catch {
      setError("Could not sign out. Try again.");
    }
  }

  const avatar = <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-blue-100 text-xs font-bold text-blue-800" aria-hidden>{initials}</span>;

  return (
    <header className="sticky top-0 z-40 bg-white">
      {!compact && <nav aria-label="Support and sales" className="zoom-portal-utility hidden min-h-10 items-center justify-end gap-5 px-6 text-sm text-white md:flex">
        <Link href="/dashboard" className="inline-flex items-center gap-1.5"><Search size={18} aria-hidden /> Search</Link>
        <Link href="/support">Support</Link>
        <Link href="/support">Contact Sales</Link><Link href="/support">Request a Demo</Link>
      </nav>}
      <div className="flex h-16 items-center gap-4 border-b border-zoom-border px-4 sm:px-6">
        <Link href="/" aria-label="Zoom home" className="shrink-0">
          <Image src="/zoom-reference/logo-zoom@2x.png" alt="Zoom" width={108} height={32} className="h-auto w-[86px] sm:w-[108px]" />
        </Link>
        {!compact && <nav aria-label="Products" className="zoom-portal-navigation ml-4 hidden items-center gap-9 text-base lg:flex">
          <Link href="/#products">Products</Link><Link href="/#products">Solutions</Link><Link href="/support">Resources</Link><Link href="/support">Plans &amp; Pricing</Link>
        </nav>}
        <div ref={menus} className="zoom-portal-navigation ml-auto flex items-center gap-3 text-sm font-semibold sm:gap-6 sm:text-base">
          {compact && <Link href="/support" className="hidden sm:block">Support</Link>}
          {onSchedule ? <button type="button" onClick={() => { setOpen(null); onSchedule(); }} className="hidden sm:block">Schedule</button> : <Link href="/meeting/schedule" className="hidden sm:block">Schedule</Link>}
          <Link href="/join" className="hidden min-[360px]:block" onClick={() => setOpen(null)}>Join</Link>
          <div className="relative">
            <button type="button" aria-expanded={open === "host"} aria-controls="portal-host-menu" onClick={event => toggle("host", event.currentTarget)} className="flex items-center gap-1 hover:text-zoom-blue">
              Host <ChevronDown size={13} className={open === "host" ? "rotate-180" : ""} aria-hidden />
            </button>
            {open === "host" && <div id="portal-host-menu" className={`${panel} w-[168px]`}>
              {hostOptions.map(({ label, mode }) => <button key={mode} type="button" disabled={!user} onClick={() => host(mode)} className={`${row} px-5`}>{label}</button>)}
            </div>}
          </div>
          <div className="relative">
            <button type="button" aria-expanded={open === "web-app"} aria-controls="portal-web-app-menu" onClick={event => toggle("web-app", event.currentTarget)} className={`flex items-center gap-1 whitespace-nowrap hover:text-zoom-blue ${open === "web-app" ? "text-zoom-blue underline underline-offset-4" : ""}`}>
              Web App <ChevronDown size={13} className={open === "web-app" ? "rotate-180" : ""} aria-hidden />
            </button>
            {open === "web-app" && <nav id="portal-web-app-menu" aria-label="Web App" className={`${panel} w-40`}>
              {webAppLinks.map(({ label, href, icon: Icon, badge }) => href
                ? <Link key={label} href={href} onClick={() => setOpen(null)} className={row}><Icon size={15} aria-hidden />{label}{badge && <span className="ml-auto rounded-full border border-blue-200 bg-blue-50 px-1.5 text-[10px] font-semibold text-blue-800">{badge}</span>}</Link>
                : <span key={label} aria-disabled="true" title="Not included in this assessment clone" className={`${row} cursor-not-allowed opacity-50`}><Icon size={15} aria-hidden />{label}{badge && <span className="ml-auto rounded-full border border-blue-200 bg-blue-50 px-1.5 text-[10px] font-semibold text-blue-800">{badge}</span>}</span>)}
            </nav>}
          </div>
          {user && <div className="relative">
            <button type="button" aria-label="Profile menu" aria-expanded={open === "profile"} aria-controls="portal-profile-menu" onClick={event => toggle("profile", event.currentTarget)} className="block rounded-xl">{avatar}</button>
            {open === "profile" && <div id="portal-profile-menu" className={`${panel} w-[268px] max-w-[calc(100vw-24px)] p-3 text-sm font-normal`}>
              <div className="mx-2 flex items-center gap-2 border-b border-zoom-border pb-3 pt-2">
                {avatar}<div className="min-w-0"><p className="truncate">{user.name}</p><p className="mt-0.5 truncate text-xs text-zoom-grey">{user.is_demo ? "Demo workspace" : user.email}</p></div>
              </div>
              <div className="mx-2 border-b border-zoom-border py-2">
                <Link href="/profile" onClick={() => setOpen(null)} className={`${row} px-0`}><UserRound size={15} aria-hidden /> Profile</Link>
                {onSettings ? <button type="button" onClick={() => { setOpen(null); onSettings(); }} className={`${row} px-0`}><Settings size={15} aria-hidden /> Settings</button> : <Link href="/settings" onClick={() => setOpen(null)} className={`${row} px-0`}><Settings size={15} aria-hidden /> Settings</Link>}
                <Link href="/profile#plan" onClick={() => setOpen(null)} className={`${row} px-0`}><CreditCard size={15} aria-hidden /> Plans and billing</Link>
                <Link href="/support" onClick={() => setOpen(null)} className={`${row} px-0`}><BookOpen size={15} aria-hidden /> Help <ChevronRight size={15} className="ml-auto" aria-hidden /></Link>
              </div>
              <div className="px-2 py-2">
                <button type="button" onClick={handleAddAccount} className={`${row} px-0`}>Add account</button>
                <button type="button" onClick={handleLogout} className={`${row} px-0`}>Sign out</button>
                {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
              </div>
              <div className="rounded-xl border border-blue-200 bg-slate-50 p-4">
                <p className="font-semibold">Get more from Zoom</p><p className="mt-1 text-xs">Upgrade to Zoom Workplace Pro for unlimited meetings and more</p>
                <Link href="/profile#plan" onClick={() => setOpen(null)} className="zoom-portal-blue mt-2 inline-block rounded-full px-3 py-1 text-xs text-white hover:brightness-95">Upgrade now</Link>
              </div>
              <button type="button" onClick={() => { setOpen(null); setGetAppOpen(true); }} className="flex w-full items-center justify-center gap-1 pb-2 pt-3 text-zoom-blue hover:underline"><Download size={14} aria-hidden /> Get the app</button>
              <Link href="/test" onClick={() => setOpen(null)} className="flex items-center justify-center gap-1 pb-2 text-zoom-blue hover:underline">Test audio and video</Link>
            </div>}
          </div>}
        </div>
      </div>
      {getAppOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Get the app">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 text-zoom-dark">
            <div className="flex items-start justify-between gap-4">
              <h2 className="text-lg font-semibold">Get the app</h2>
              <button type="button" aria-label="Close" onClick={() => setGetAppOpen(false)} className="rounded-full p-1 hover:bg-zoom-light">✕</button>
            </div>
            <p className="mt-2 text-sm text-zoom-grey">This clone runs in your browser — no download needed. Install it like an app for a home-screen icon and a full-screen window.</p>
            {installPrompt ? (
              <button
                type="button"
                className="mt-4 w-full rounded-full bg-zoom-blue px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0a4fe0]"
                onClick={() => {
                  const promptEvent = installPrompt as unknown as { prompt: () => Promise<void> };
                  void promptEvent.prompt();
                  setInstallPrompt(null);
                }}
              >
                Install this app
              </button>
            ) : (
              <div className="mt-4 space-y-3 text-sm">
                <p><strong>Android (Chrome):</strong> tap the ⋮ menu, then “Add to Home screen”.</p>
                <p><strong>iPhone / iPad (Safari):</strong> tap Share, then “Add to Home Screen”.</p>
                <p><strong>Desktop (Chrome / Edge):</strong> click the install icon in the address bar, or the browser menu’s “Install app”.</p>
              </div>
            )}
            <Link href="/test" onClick={() => setGetAppOpen(false)} className="mt-5 block text-center text-sm font-semibold text-zoom-blue hover:underline">
              Test audio and video
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
