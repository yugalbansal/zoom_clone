"use client";

import { useEffect, useRef, useState } from "react";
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
  const viewport = useRef<HTMLDivElement>(null);
  const activeIndex = useRef(1);
  const interacting = useRef(false);

  function select(index: number) {
    const row = viewport.current;
    if (!row) return;
    const step = row.children[1].getBoundingClientRect().left - row.children[0].getBoundingClientRect().left;
    const centered = Math.round((row.scrollLeft + row.clientWidth / 2 - row.children[0].clientWidth / 2) / step);
    row.scrollTo({ left: (centered + index - activeIndex.current) * step - (row.clientWidth - row.children[0].clientWidth) / 2, behavior: "instant" });
  }

  useEffect(() => {
    const row = viewport.current;
    if (!row) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let visible = false;
    let position = 0;
    let last = 0;
    let step = 0;
    let offset = 0;
    function measure() {
      if (!row) return;
      step = row.children[1].getBoundingClientRect().left - row.children[0].getBoundingClientRect().left;
      offset = (row.clientWidth - row.children[0].clientWidth) / 2;
      position = (cards.length + activeIndex.current) * step - offset;
      row.scrollLeft = position;
    }
    function update() {
      if (!row || !step) return;
      const cycle = cards.length * step;
      if (row.scrollLeft < cycle - offset) row.scrollLeft += cycle;
      if (row.scrollLeft >= cycle * 2 - offset) row.scrollLeft -= cycle;
      const index = Math.round((row.scrollLeft + offset) / step) % cards.length;
      activeIndex.current = index;
      setActive(index);
      if (Math.abs(row.scrollLeft - position) > 1) position = row.scrollLeft;
    }
    function advance(time: number) {
      if (row && last && !motion.matches && !interacting.current && !row.contains(document.activeElement)) {
        position += Math.min(time - last, 50) * 0.045;
        row.scrollLeft = position;
      }
      last = time;
      frame = requestAnimationFrame(advance);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio < 0.65;
      cancelAnimationFrame(frame);
      last = 0;
      if (visible) frame = requestAnimationFrame(advance);
    }, { threshold: [0, 0.65] });
    const resize = new ResizeObserver(measure);
    measure();
    resize.observe(row);
    observer.observe(row);
    row.addEventListener("scroll", update, { passive: true });
    return () => { cancelAnimationFrame(frame); observer.disconnect(); resize.disconnect(); row.removeEventListener("scroll", update); };
  }, []);

  return (
    <section id="products" aria-label="Explore Zoom products" className="scroll-mt-6">
      <div ref={viewport} className="zoom-product-strip flex gap-3 overflow-x-auto sm:gap-5"
        onPointerEnter={() => { interacting.current = true; }}
        onPointerLeave={() => { interacting.current = false; }}
        onPointerUp={event => { if (event.pointerType !== "mouse") interacting.current = false; }}
        onPointerCancel={() => { interacting.current = false; }}>
        {[0, 1, 2].flatMap(copy => cards.map(card => (
          <div key={copy + card.name} aria-hidden={copy !== 1 || undefined} className="relative aspect-[3/4] w-[clamp(190px,19.6vw,292px)] shrink-0 overflow-hidden rounded-[20px]">
            <Link href={card.href} tabIndex={copy === 1 ? undefined : -1} aria-label={card.name} className="absolute inset-0">
              <Image src={`/zoom-reference/${card.image}`} alt="" fill sizes="(max-width: 960px) 190px, 20vw" className="object-cover" />
            </Link>
          </div>
        )))}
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
