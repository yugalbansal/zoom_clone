"use client";

import {
  CalendarClock,
  CirclePlay,
  Home,
  MessageSquare,
  PenLine,
  Phone,
  Presentation,
  Settings,
  Users,
  Video,
} from "lucide-react";

/**
 * Zoom web portal left navigation. Home is the live page; the other
 * entries are honest placeholders that report through onPlaceholder
 * instead of linking to pages that do not exist yet.
 */

interface SidebarProps {
  onPlaceholder: (label: string) => void;
  onMeetings: () => void;
}

const ITEMS = [
  { label: "Home", icon: Home, active: true },
  { label: "Meetings", icon: Video, active: false },
  { label: "Webinars", icon: Presentation, active: false },
  { label: "Chat", icon: MessageSquare, active: false },
  { label: "Phone", icon: Phone, active: false },
  { label: "Contacts", icon: Users, active: false },
  { label: "Whiteboards", icon: PenLine, active: false },
  { label: "Recordings", icon: CirclePlay, active: false },
  { label: "Scheduler", icon: CalendarClock, active: false },
  { label: "Settings", icon: Settings, active: false },
];

export default function Sidebar({ onPlaceholder, onMeetings }: SidebarProps) {
  return (
    <>
      {/* Desktop portal sidebar */}
      <aside className="sticky top-16 hidden h-[calc(100vh-4rem)] w-[232px] shrink-0 overflow-y-auto border-r border-[#e6e6eb] bg-white px-3 py-4 lg:block">
        <nav aria-label="Portal" className="flex flex-col gap-0.5">
          {ITEMS.map((item) => (
            <button
              key={item.label}
              type="button"
              aria-current={item.active ? "page" : undefined}
              title={item.active ? undefined : `${item.label} is a placeholder in this clone`}
              onClick={() =>
                item.label === "Meetings" ? onMeetings() : !item.active && onPlaceholder(item.label)
              }
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[15px] ${
                item.active
                  ? "bg-blue-50 font-semibold text-[#0b5cff]"
                  : "font-medium text-[#44445a] hover:bg-[#f7f7fa]"
              }`}
            >
              <item.icon className="h-5 w-5 shrink-0" />
              {item.label}
            </button>
          ))}
        </nav>
        <div className="mt-8 rounded-2xl bg-[#f7f7fa] p-4">
          <p className="text-sm font-semibold text-[#232333]">Zoom Workplace</p>
          <p className="mt-1 text-[13px] leading-relaxed text-[#747487]">
            Meetings, chat, phone and more in one app.
          </p>
        </div>
      </aside>

      {/* Mobile: horizontal chip row instead of the sidebar */}
      <nav aria-label="Portal" className="flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:hidden">
        {ITEMS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() =>
              item.label === "Meetings" ? onMeetings() : !item.active && onPlaceholder(item.label)
            }
            className={`flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-sm ${
              item.active
                ? "bg-[#0b5cff] font-semibold text-white"
                : "bg-white font-medium text-[#44445a] ring-1 ring-[#e6e6eb]"
            }`}
          >
            <item.icon className="h-4 w-4" />
            {item.label}
          </button>
        ))}
      </nav>
    </>
  );
}
