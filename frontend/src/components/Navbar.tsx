"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronDown, Search, Settings } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export default function Navbar() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  async function handleLogout() {
    setMenuOpen(false);
    await logout();
    router.push("/");
  }

  return (
    <header className="sticky top-0 z-40 border-b border-zoom-border bg-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
        <Link href="/dashboard" className="text-3xl font-bold lowercase tracking-tight text-zoom-blue">
          zoom
        </Link>
        <nav className="hidden items-center gap-5 text-sm font-medium text-zoom-dark md:flex">
          <Link href="/dashboard" className="hover:text-zoom-blue">Home</Link>
          <span className="cursor-default text-zoom-grey" title="Placeholder">Meetings</span>
          <span className="cursor-default text-zoom-grey" title="Placeholder">Chat</span>
          <span className="cursor-default text-zoom-grey" title="Placeholder">Contacts</span>
        </nav>
        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            aria-label="Search"
            className="rounded-full p-2 text-zoom-grey hover:bg-zoom-light"
          >
            <Search className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Settings"
            title="Settings (placeholder)"
            className="rounded-full p-2 text-zoom-grey hover:bg-zoom-light"
          >
            <Settings className="h-5 w-5" />
          </button>
          {user && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                className="flex items-center gap-1 rounded-full py-1 pl-1 pr-2 hover:bg-zoom-light"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-zoom-blue text-sm font-semibold text-white">
                  {initials(user.name)}
                </span>
                <ChevronDown className="h-4 w-4 text-zoom-grey" />
              </button>
              {menuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-xl border border-zoom-border bg-white p-4 shadow-lg">
                  <p className="font-semibold">{user.name}</p>
                  <p className="truncate text-sm text-zoom-grey">{user.email}</p>
                  {user.is_demo && (
                    <p className="mt-2 rounded-md bg-zoom-light px-2 py-1 text-xs text-zoom-grey">
                      Demo account — sign in to use your own meetings.
                    </p>
                  )}
                  <div className="mt-3 flex flex-col gap-1 border-t border-zoom-border pt-3 text-sm">
                    <Link href="/login" onClick={() => setMenuOpen(false)} className="rounded-md px-2 py-1.5 hover:bg-zoom-light">
                      Sign in
                    </Link>
                    <Link href="/signup" onClick={() => setMenuOpen(false)} className="rounded-md px-2 py-1.5 hover:bg-zoom-light">
                      Create account
                    </Link>
                    {!user.is_demo && (
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="rounded-md px-2 py-1.5 text-left hover:bg-zoom-light"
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
