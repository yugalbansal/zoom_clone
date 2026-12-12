"use client";

import { useState } from "react";
import Link from "@/components/LocalLink";
import { X } from "lucide-react";
import LandingHeader from "@/components/landing/LandingHeader";
import ProductCards from "@/components/landing/ProductCards";
import HomeSections from "@/components/landing/HomeSections";
import LandingFooter from "@/components/landing/LandingFooter";

const primary = "inline-flex min-h-[46px] items-center justify-center whitespace-nowrap rounded-xl bg-[#02052f] px-5 py-2 font-semibold text-white hover:bg-[#17255b]";
const secondary = "inline-flex min-h-[46px] items-center justify-center whitespace-nowrap rounded-xl bg-[#f1f6fd] px-5 py-2 font-semibold text-[#02052f] hover:bg-blue-100";

export default function LandingPage() {
  const [banner, setBanner] = useState(true);
  return (
    <div className="zoom-marketing min-h-screen bg-white text-[#02052f]">
      <LandingHeader />
      <main>
        <section className="zoom-home-hero">
          {banner && (
            <div className="relative mx-3 flex min-h-[50px] items-center justify-center gap-2 rounded-xl bg-white/10 px-3 pr-10 text-white sm:mx-5 sm:gap-5 sm:px-12">
              <span className="hidden text-[17px] md:inline">AI note taking that&apos;s secure, personalized, and under your control</span>
              <span className="text-sm md:hidden">Meet your AI note taker</span>
              <Link href="#my-notes" className="shrink-0 rounded-xl bg-gradient-to-r from-[#0b5cff] to-[#ed2d82] px-3 py-1 text-sm font-semibold sm:px-4 sm:text-base">Explore<span className="hidden sm:inline"> My Notes</span></Link>
              <button type="button" aria-label="Dismiss announcement" onClick={() => setBanner(false)} className="absolute right-2 rounded-md p-2 hover:bg-white/10 sm:right-5"><X size={16} aria-hidden /></button>
            </div>
          )}
          <div className="mx-auto px-4 pb-[66px] pt-[48px] text-center text-white sm:pb-[92px] sm:pt-[60px]">
            <h1 className="zoom-editorial text-[34px] leading-[1.1] sm:text-[54px] sm:leading-[1.12]">
              Find out what&apos;s possible<br className="hidden sm:block" />{" "}when work connects
            </h1>
            <p className="mx-auto mt-7 max-w-[740px] text-base leading-relaxed sm:mt-7 sm:text-[18px]">Bridge the gap between talking and doing with the AI-first work platform built for you.</p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link href="#products" className={primary}>Explore products</Link>
              <Link href="https://zoom.us/pricing" className={secondary}>Find your plan</Link>
            </div>
          </div>
          <ProductCards />
        </section>

        <HomeSections />
      </main>
      <LandingFooter />
    </div>
  );
}
