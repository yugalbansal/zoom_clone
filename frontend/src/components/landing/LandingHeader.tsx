"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, Globe, Grip, Menu, Search, Sparkles, X } from "lucide-react";

/**
 * Marketing header modelled on the zoom.com homepage layout.
 * Built from scratch with CSS and a text wordmark; no Zoom assets.
 * Every control goes somewhere real in this app or on this page.
 */

interface NavItem {
  label: string;
  href: string;
  sparkle?: boolean;
  children?: { label: string; href: string }[];
}

const NAV_ITEMS: NavItem[] = [
  {
    label: "Products",
    href: "#products",
    children: [
      { label: "Meetings", href: "/dashboard" },
      { label: "Phone", href: "#products" },
      { label: "Webinars", href: "#products" },
      { label: "Rooms", href: "#products" },
    ],
  },
  {
    label: "AI",
    href: "#features",
    sparkle: true,
    children: [
      { label: "AI note taking", href: "#features" },
      { label: "Meeting summaries", href: "#features" },
    ],
  },
  {
    label: "Solutions",
    href: "#features",
    children: [
      { label: "For teams", href: "#features" },
      { label: "For education", href: "#features" },
      { label: "For healthcare", href: "#features" },
    ],
  },
  { label: "Pricing", href: "#plans" },
];

export default function LandingHeader() {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");

  function toggleMenu(label: string) {
    setOpenMenu((current) => (current === label ? null : label));
  }

  return (
    <header className="relative z-40 bg-[#05082e] text-white">
      <div className="flex h-[76px] items-center gap-3 px-5 lg:px-8">
        <Link
          href="/"
          className="shrink-0 text-[38px] font-black lowercase leading-none tracking-[-0.045em]"
          aria-label="Zoom home"
        >
          zoom
        </Link>

        <nav className="ml-7 hidden items-center gap-1.5 lg:flex" aria-label="Primary">
          {NAV_ITEMS.map((item) => (
            <div key={item.label} className="relative">
              {item.children ? (
                <button
                  type="button"
                  onClick={() => toggleMenu(item.label)}
                  aria-expanded={openMenu === item.label}
                  className="flex items-center gap-1 rounded-full px-3 py-2 text-[15px] font-medium hover:bg-white/10"
                >
                  {item.sparkle && <Sparkles className="h-[18px] w-[18px] text-violet-400" />}
                  {item.label}
                  <ChevronDown className="h-4 w-4 opacity-80" />
                </button>
              ) : (
                <Link
                  href={item.href}
                  className="flex items-center gap-1 rounded-full px-3 py-2 text-[15px] font-medium hover:bg-white/10"
                >
                  {item.label}
                </Link>
              )}
              {item.children && openMenu === item.label && (
                <div className="absolute left-0 top-full mt-2 w-56 rounded-2xl bg-white p-2 text-[#232333] shadow-xl">
                  {item.children.map((child) => (
                    <Link
                      key={child.label}
                      href={child.href}
                      onClick={() => setOpenMenu(null)}
                      className="block rounded-xl px-3 py-2 text-sm font-medium hover:bg-[#f7f7fa]"
                    >
                      {child.label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>

        <div className="ml-auto hidden items-center gap-1 md:flex">
          <button
            type="button"
            aria-label="Search"
            onClick={() => setSearchOpen((open) => !open)}
            className="rounded-full p-2.5 hover:bg-white/10"
          >
            <Search className="h-5 w-5" />
          </button>
          <Link
            href="#support"
            aria-label="Language and region"
            className="rounded-full p-2.5 hover:bg-white/10"
          >
            <Globe className="h-5 w-5" />
          </Link>

          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu("Meet")}
              aria-expanded={openMenu === "Meet"}
              className="flex items-center gap-1 rounded-full px-3 py-2 text-[15px] font-medium hover:bg-white/10"
            >
              Meet <ChevronDown className="h-4 w-4 opacity-80" />
            </button>
            {openMenu === "Meet" && (
              <div className="absolute right-0 top-full mt-2 w-52 rounded-2xl bg-white p-2 text-[#232333] shadow-xl">
                <Link href="/dashboard" className="block rounded-xl px-3 py-2 text-sm font-medium hover:bg-[#f7f7fa]">
                  Start a meeting
                </Link>
                <Link href="/join" className="block rounded-xl px-3 py-2 text-sm font-medium hover:bg-[#f7f7fa]">
                  Join a meeting
                </Link>
                <Link href="/dashboard" className="block rounded-xl px-3 py-2 text-sm font-medium hover:bg-[#f7f7fa]">
                  Schedule
                </Link>
              </div>
            )}
          </div>

          <Link href="/login" className="rounded-full px-3 py-2 text-[15px] font-medium hover:bg-white/10">
            Sign In
          </Link>
          <Link href="#support" className="hidden rounded-full px-3 py-2 text-[15px] font-medium hover:bg-white/10 xl:block">
            Support
          </Link>
          <Link
            href="#plans"
            className="ml-3 hidden h-12 items-center rounded-[10px] bg-white px-6 text-[15px] font-semibold text-[#0a0f2e] hover:bg-blue-50 lg:flex"
          >
            Contact Sales
          </Link>
          <Link
            href="/signup"
            className="ml-2.5 flex h-12 items-center rounded-[10px] bg-[#0b5cff] px-6 text-[15px] font-semibold text-white hover:bg-[#0a4fe0]"
          >
            Sign Up Free
          </Link>

          <div className="relative">
            <button
              type="button"
              aria-label="App launcher"
              onClick={() => toggleMenu("Apps")}
              className="rounded-full p-2.5 hover:bg-white/10"
            >
              <Grip className="h-5 w-5" />
            </button>
            {openMenu === "Apps" && (
              <div className="absolute right-0 top-full mt-2 w-52 rounded-2xl bg-white p-2 text-[#232333] shadow-xl">
                <Link href="/dashboard" className="block rounded-xl px-3 py-2 text-sm font-medium hover:bg-[#f7f7fa]">
                  Dashboard
                </Link>
                <Link href="/join" className="block rounded-xl px-3 py-2 text-sm font-medium hover:bg-[#f7f7fa]">
                  Join meeting
                </Link>
                <Link href="/login" className="block rounded-xl px-3 py-2 text-sm font-medium hover:bg-[#f7f7fa]">
                  Sign in
                </Link>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          onClick={() => setMobileOpen((open) => !open)}
          className="ml-auto rounded-full p-2.5 hover:bg-white/10 md:hidden"
        >
          {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {searchOpen && (
        <div className="border-t border-white/10 px-4 py-3 sm:px-6 lg:px-10">
          <form
            className="mx-auto flex max-w-2xl gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              // Search jumps to the product section; the query is kept
              // visible so the control never feels like a dead end.
              document.getElementById("products")?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search products"
              className="min-w-0 flex-1 rounded-full bg-white px-4 py-2.5 text-sm text-[#232333] outline-none"
            />
            <button type="submit" className="rounded-full bg-[#0b5cff] px-5 py-2.5 text-sm font-semibold">
              Search
            </button>
          </form>
        </div>
      )}

      {mobileOpen && (
        <nav className="border-t border-white/10 px-4 py-4 md:hidden" aria-label="Mobile">
          <div className="flex flex-col gap-1 text-[15px] font-medium">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-xl px-3 py-2.5 hover:bg-white/10"
              >
                {item.label}
              </Link>
            ))}
            <Link href="/dashboard" onClick={() => setMobileOpen(false)} className="rounded-xl px-3 py-2.5 hover:bg-white/10">
              Meet
            </Link>
            <Link href="/login" onClick={() => setMobileOpen(false)} className="rounded-xl px-3 py-2.5 hover:bg-white/10">
              Sign In
            </Link>
            <Link href="#support" onClick={() => setMobileOpen(false)} className="rounded-xl px-3 py-2.5 hover:bg-white/10">
              Support
            </Link>
            <Link
              href="/signup"
              onClick={() => setMobileOpen(false)}
              className="mt-2 rounded-full bg-[#0b5cff] px-5 py-3 text-center font-semibold"
            >
              Sign Up Free
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}
