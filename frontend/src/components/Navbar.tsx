"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronDown, Search, Settings } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

/**
 * Zoom web portal top bar: wordmark, search, Schedule / Join / Host
 * actions and the profile menu. Action callbacks are supplied by the
 * dashboard, which owns the modals and instant-meeting creation.
 */

interface NavbarProps {
  onSchedule?: () => void;
  onJoin?: () => void;
  onHost?: () => void;
}

function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export default function Navbar({ onSchedule, onJoin, onHost }: NavbarProps) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");

  async function handleLogout() {
    setMenuOpen(false);
    await logout();
    router.push("/");
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#e6e6eb] bg-white">
      <div className="flex h-16 items-center gap-4 px-4 sm:px-6">
        <Link
          href="/dashboard"
          className="shrink-0 text-[32px] font-black lowercase leading-none tracking-[-0.045em] text-[#0b5cff]"
        >
          zoom
        </Link>

        <form
          className="ml-4 hidden lg:block"
          onSubmit={(event) => {
            event.preventDefault();
            document
              .getElementById("upcoming")
              ?.scrollIntoView({ behavior: "smooth" });
          }}
        >
          <label className="flex w-72 items-center gap-2 rounded-full bg-[#f0f0f5] px-4 py-2 text-sm text-[#747487] focus-within:ring-2 focus-within:ring-blue-200">
            <Search className="h-4 w-4 shrink-0" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
              aria-label="Search meetings"
              className="w-full bg-transparent text-[#232333] outline-none placeholder:text-[#747487]"
            />
          </label>
        </form>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2.5">
          <button
            type="button"
            onClick={onSchedule}
            className="hidden rounded-full px-3.5 py-2 text-sm font-semibold text-[#0b5cff] hover:bg-blue-50 md:block"
          >
            Schedule a Meeting
          </button>
          <button
            type="button"
            onClick={onJoin}
            className="hidden rounded-full border border-[#0b5cff] px-4 py-[7px] text-sm font-semibold text-[#0b5cff] hover:bg-blue-50 sm:block"
          >
            Join
          </button>
          <button
            type="button"
            onClick={onHost}
            className="rounded-full bg-[#0b5cff] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0a4fe0]"
          >
            Host a Meeting
          </button>
          <button
            type="button"
            aria-label="Settings"
            title="Settings (placeholder)"
            className="hidden rounded-full p-2 text-[#747487] hover:bg-[#f7f7fa] sm:block"
          >
            <Settings className="h-5 w-5" />
          </button>
          {user && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                className="flex items-center gap-1 rounded-full py-1 pl-1 pr-1.5 hover:bg-[#f7f7fa]"
                aria-label="Profile menu"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#0b5cff] text-sm font-semibold text-white">
                  {initials(user.name)}
                </span>
                <ChevronDown className="h-4 w-4 text-[#747487]" />
              </button>
              {menuOpen && (
                <div className="absolute right-0 mt-2 w-72 overflow-hidden rounded-xl border border-[#e6e6eb] bg-white shadow-xl">
                  <div className="flex items-center gap-3 px-4 py-3.5">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#0b5cff] font-semibold text-white">
                      {initials(user.name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{user.name}</span>
                      <span className="block truncate text-sm text-[#747487]">{user.email}</span>
                    </span>
                  </div>
                  {user.is_demo && (
                    <p className="mx-4 mb-3 rounded-md bg-[#f7f7fa] px-2.5 py-1.5 text-xs text-[#747487]">
                      Demo account — sign in to use your own meetings.
                    </p>
                  )}
                  <div className="flex flex-col border-t border-[#e6e6eb] py-1.5 text-sm">
                    {[
                      ["Profile", "/dashboard"],
                      ["Settings", "/dashboard"],
                      ["Sign in", "/login"],
                      ["Create account", "/signup"],
                    ].map(([label, href]) => (
                      <Link
                        key={label}
                        href={href}
                        onClick={() => setMenuOpen(false)}
                        className="px-4 py-2 hover:bg-[#f7f7fa]"
                      >
                        {label}
                      </Link>
                    ))}
                    {!user.is_demo && (
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="px-4 py-2 text-left hover:bg-[#f7f7fa]"
                      >
                        Sign out
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
