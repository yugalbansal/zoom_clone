"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import Link from "@/components/LocalLink";
import { ArrowLeft, ArrowRight } from "lucide-react";

const cards = [
  { name: "Meetings", image: "meetings.jpg", href: "/dashboard" },
  { name: "My Notes", image: "my-notes-hp-card.webp", href: "#my-notes" },
  { name: "ZoomMate", image: "ZoomMate.webp", href: "" },
  { name: "AI Productivity Suite", image: "AI-suite.webp", href: "" },
  { name: "Phone", image: "phone.jpg", href: "" },
  { name: "Webinars", image: "web.jpg", href: "" },
  { name: "Bonsai", image: "bonsai_hp_card-new.webp", href: "" },
  { name: "Rooms", image: "zoom-rooms.jpg", href: "" },
  { name: "BrightHire", image: "brighthire_hp_card.webp", href: "" },
  { name: "Virtual Agent", image: "virtual.jpg", href: "" },
  { name: "Contact Center", image: "contact-center.jpg", href: "" },
  { name: "Workvivo", image: "workvivo_hp_card.webp", href: "" },
];

export default function ProductCards() {
  const [active, setActive] = useState(1);
  const startX = useRef<number | null>(null);

  function select(index: number) {
    setActive((index + cards.length) % cards.length);
  }

  return (
    <section id="products" aria-label="Explore Zoom products" className="scroll-mt-6">
      <div
        className="flex touch-pan-y justify-center gap-3 overflow-hidden px-2 sm:gap-5"
        onTouchStart={(event) => { startX.current = event.touches[0].clientX; }}
        onTouchEnd={(event) => {
          if (startX.current === null) return;
          const delta = event.changedTouches[0].clientX - startX.current;
          if (Math.abs(delta) > 40) select(active + (delta < 0 ? 1 : -1));
          startX.current = null;
        }}
      >
        {[-2, -1, 0, 1, 2].map((offset) => {
          const card = cards[(active + offset + cards.length) % cards.length];
          return (
            <Link key={card.name} href={card.href} aria-label={card.name} className={`relative aspect-[3/4] w-[clamp(190px,19.6vw,292px)] shrink-0 overflow-hidden rounded-[20px] bg-[#091658] focus-visible:outline-offset-[-4px] ${Math.abs(offset) === 2 ? "hidden lg:block" : ""}`}>
              <Image src={`/zoom-reference/${card.image}`} alt="" fill sizes="(max-width: 960px) 190px, 20vw" className="object-cover" priority={offset === 0} />
            </Link>
          );
        })}
      </div>
      <div className="mx-auto mt-8 flex w-full max-w-[1920px] items-center justify-between gap-2 px-4 pb-8 sm:mt-10 sm:px-8">
        <button type="button" aria-label="Previous product" onClick={() => select(active - 1)} className="grid size-11 shrink-0 place-items-center rounded-full bg-[#f1f6fd] text-[#02052f] hover:bg-blue-100 sm:size-[60px]"><ArrowLeft size={23} aria-hidden /></button>
        <div className="flex flex-wrap justify-center" aria-label="Choose a product">
          {cards.map((card, index) => (
            <button key={card.name} type="button" aria-label={card.name} aria-current={index === active || undefined} onClick={() => select(index)} className="grid size-[18px] shrink-0 place-items-center rounded-full sm:size-[22px]">
              <span className={`size-2.5 rounded-full sm:size-3 ${index === active ? "bg-[#0b5cff]" : "bg-[#ccd9ed]"}`} />
            </button>
          ))}
        </div>
        <button type="button" aria-label="Next product" onClick={() => select(active + 1)} className="grid size-11 shrink-0 place-items-center rounded-full bg-[#f1f6fd] text-[#02052f] hover:bg-blue-100 sm:size-[60px]"><ArrowRight size={23} aria-hidden /></button>
      </div>
    </section>
  );
}
