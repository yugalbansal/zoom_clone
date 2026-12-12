"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import Link from "@/components/LocalLink";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Bell, CalendarDays, ChevronDown, Contact, Ellipsis, Home, MessageSquare, Search, Settings } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

const items = [
  { label: "Home", href: "/wc/home", Icon: Home },
  { label: "Chat", href: "/chat", Icon: MessageSquare },
  { label: "Calendar", href: "/calendar", Icon: CalendarDays },
  { label: "Contacts", href: "/contacts", Icon: Contact },
];

export default function WorkplaceShell({ active, children }: { active: string; children: ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => { if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`); }, [loading, user, pathname, router]);
  const [moreOpen, setMoreOpen] = useState(false);
  const initials = user?.name.trim().split(/\s+/).slice(0, 2).map(p => p[0]).join("").toUpperCase() ?? "DU";
  return <div className="flex h-dvh min-h-[600px] flex-col overflow-hidden bg-zoom-work-bg text-zoom-work-ink">
    <header className="z-20 flex h-16 shrink-0 items-center gap-3 border-b border-zoom-work-line bg-white px-4 lg:px-5">
      <Link href="/" aria-label="Zoom home" className="flex shrink-0 items-center gap-3 border-r border-zoom-work-line pr-3"><Image src="/zoom-reference/logo-zoom@2x.png" alt="Zoom" width={88} height={27} className="h-auto w-[86px]"/><span className="hidden text-[23px] font-semibold sm:block">Workplace</span></Link>
      <button className="hidden items-center gap-1 px-2 text-sm text-zoom-work-muted md:flex">Discover products<ChevronDown size={15}/></button><Link href="https://zoom.us/pricing" className="hidden px-2 text-sm text-zoom-work-muted xl:block">Pricing</Link>
      <div className="ml-auto flex h-9 w-full max-w-[290px] items-center gap-2 rounded-lg bg-zoom-work-field px-3 text-sm text-zoom-work-muted"><Search size={17}/><input aria-label="Search" placeholder="Search (Ctrl+K)" className="w-full bg-transparent outline-none"/></div>
      <div className="hidden items-center gap-2 md:flex"><Link href="/profile" className="whitespace-nowrap px-2 text-sm text-zoom-work-muted">Admin Center</Link><Link href="/test" className="rounded-xl bg-zoom-work-field px-4 py-2 text-sm text-zoom-link-blue">Download</Link><Link href="/profile" className="rounded-xl bg-zoom-link-blue px-4 py-2 text-sm text-white">Upgrade</Link></div>
      <button aria-label="Notifications" className="hidden rounded-full p-2 text-slate-600 hover:bg-slate-100 sm:block"><Bell size={18}/></button><span className="grid size-9 shrink-0 place-items-center rounded-full bg-blue-100 text-xs font-semibold text-blue-800">{initials}</span>
    </header>
    <div className="flex min-h-0 flex-1 gap-1.5 p-1.5">
      <aside className="flex w-[74px] shrink-0 flex-col items-center gap-1 rounded-l-xl bg-zoom-work-rail py-2">{items.map(({ label, href, Icon }) => <Link key={label} href={href} aria-current={label === active ? "page" : undefined} className={`flex h-[58px] w-[64px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] ${label === active ? "bg-white text-slate-800" : "text-zoom-work-muted hover:bg-white/70"}`}><Icon size={19} strokeWidth={1.8}/>{label}</Link>)}<div className="relative mt-0.5 w-full"><button onClick={() => setMoreOpen(v => !v)} className={`mx-auto flex h-[58px] w-[64px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] ${moreOpen ? "bg-white" : "text-zoom-work-muted hover:bg-white/70"}`}><Ellipsis size={20}/>More</button>{moreOpen && <div className="absolute left-[68px] top-0 z-30 grid w-[220px] grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-3 shadow-xl">{["Scheduler", "Hub", "Canvas", "Paper", "Sheets", "Slides", "Whiteboards", "Clips", "Tasks", "Notes"].map(name => <Link key={name} href="" onClick={() => setMoreOpen(false)} className="rounded-lg px-1 py-3 text-center text-[11px] hover:bg-blue-50">{name}</Link>)}</div>}</div><Link href="/dashboard?settings=1" className="mt-auto flex h-[58px] w-[64px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] text-zoom-work-muted hover:bg-white/70"><Settings size={19}/>Settings</Link></aside>
      <main className="min-h-0 flex-1 overflow-hidden rounded-xl bg-white">{children}</main>
    </div>
  </div>;
}
