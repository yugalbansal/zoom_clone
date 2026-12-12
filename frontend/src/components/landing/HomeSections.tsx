"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "@/components/LocalLink";
import { ArrowUpRight, Pause, Play, Star } from "lucide-react";

const reference = "/zoom-reference/";
const notes = "";
const reports = [
  ["Leader.webp", "Read the report", ""],
  ["Zoom-recognized-2026.webp", "Explore the report", ""],
  ["forrester-block-img.webp", "Read the report", ""],
];
const solutions = [
  { name: "Collaboration", image: "collaboration.webp", points: [["Hybrid work", "Keep distributed teams together in video meetings and chat."], ["Communication", "Connect your team with meetings, phone, and messaging."], ["Workflows", "Share documents and whiteboards as work moves forward."], ["AI assistance", "Turn conversations into summaries and next steps."]] },
  { name: "Customer support", image: "customer-support.jpg", points: [["Customer conversations", "Handle voice, email, chat, and social in one workspace."], ["Self-service", "Help customers get routine answers faster."], ["Agent assistance", "Give agents context during conversations."]] },
  { name: "Marketing", image: "marketing.jpg", points: [["Events", "Host webinars and virtual events."], ["Engagement", "Give attendees more ways to participate."], ["Follow-up", "Review event activity and follow up with attendees."]] },
  { name: "Sales", image: "Sales-block-img.webp", points: [["Meet", "Connect directly with customers."], ["Follow up", "Use meeting summaries to track next steps."], ["Review", "Use conversation insights to inform coaching."]] },
  { name: "Employee engagement", image: "employee-engagement.jpg", points: [["Community", "Share updates across distributed teams."], ["Participation", "Bring employees together in live and recorded events."], ["Recognition", "Give teams a place to share milestones."]] },
];
const brands = [["nt.jpg", "The New York Times"], ["wm.jpg", "Walmart"], ["wn.jpg", "Werner"], ["mf.jpg", "Moffitt"], ["exm.jpg", "ExxonMobil"], ["co.jpg", "Capital One"]];
const reviews = [["4.5/5", "7k", "gartner-logo.svg", "Gartner Peer Insights"], ["4.6/5", "63.9k", "G2-logo.svg", "G2"], ["8.6/10", "6k", "TR-logo.svg", "TrustRadius"]];
const stories = [
  ["Major League Baseball", "baseball-club-bg-n.jpg", "logo-4.svg", "major-league-baseball", "How MLB uses Zoom to connect its employees and fans."],
  ["TheShareCo", "share-bg.jpg", "logo-mlb-white.svg", "theshareco", "Connecting people to mental wellness services with Zoom Video SDK."],
  ["Cricut", "cricut-bg.jpg", "logo-2.svg", "cricut", "Bringing customer support conversations into one workspace."],
  ["Capital One", "capital-one-bg.jpg", "logo-3.svg", "capital-one", "Supporting collaboration across a distributed workforce."],
];
const news = [
  ["Meet My Notes", "Capture notes from conversations across platforms.", "whats-new-my-notes.webp", "my-notes-announcement-card.webp"],
  ["Zoom wins an Engineering Emmy", "Recognition for innovation in broadcast contribution.", "Award-image.svg", "award-img-mobile.svg"],
  ["Eric Yuan on accessible AI", "Zoom’s approach to making AI tools available for businesses.", "zoom-ai-tools.webp", "eric-mobile-img.webp"],
  ["Zoom recognized for UCaaS", "Explore the 2026 Gartner Magic Quadrant report.", "gartner-news-sec.webp", "gartner-news-sec.webp"],
];

const blueButton = "inline-flex min-h-[44px] items-center justify-center rounded-xl bg-zoom-blue px-5 text-sm font-semibold text-white hover:bg-blue-700";
const heading = "zoom-editorial text-4xl leading-tight sm:text-[48px]";

export default function HomeSections() {
  const video = useRef<HTMLVideoElement>(null);
  const manuallyPaused = useRef(false);
  useEffect(() => {
    const clip = video.current;
    if (!clip) return;
    let visible = false;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      if (visible && !document.hidden && !manuallyPaused.current && !motion.matches) {
        void clip.play().catch(() => {});
      } else clip.pause();
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= 0.25;
      sync();
    }, { threshold: [0, 0.25] });
    observer.observe(clip);
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener("change", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener("change", sync);
      clip.pause();
    };
  }, []);
  const [playing, setPlaying] = useState(false);
  const [activeSolution, setActiveSolution] = useState(0);
  const [activeStory, setActiveStory] = useState(0);
  const solution = solutions[activeSolution];

  return (
    <>
      <section id="my-notes" className="mx-auto max-w-[1200px] px-5 pb-16 pt-20 sm:px-10 sm:pb-24 sm:pt-28">
        <div className="mb-9 flex flex-wrap items-end justify-between gap-5">
          <div><Image src={reference + "My-notes-icon-new.svg"} width={42} height={42} alt="" /><h2 className={`mt-3 ${heading}`}><span className="text-zoom-blue">My Notes</span><br />Your AI note taker</h2></div>
          <Link href={notes} className={blueButton}>Explore My Notes</Link>
        </div>
        <div className="relative aspect-video overflow-hidden rounded-[24px] bg-zoom-light">
          <video ref={video} src={reference + "my-notes.mp4"} poster={reference + "MyNotes-mobileimg.webp"} muted playsInline loop preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} className="size-full object-cover" />
          <button type="button" aria-label={playing ? "Pause My Notes video" : "Play My Notes video"} onClick={() => { const clip = video.current; if (!clip) return; manuallyPaused.current = !clip.paused; if (clip.paused) void clip.play().catch(() => {}); else clip.pause(); }} className="zoom-video-control absolute bottom-4 right-4 rounded-full p-3 text-white">{playing ? <Pause size={20} /> : <Play size={20} />}</button>
        </div>
      </section>
      <section aria-label="Industry reports" className="mx-auto grid max-w-[1200px] gap-7 px-5 py-12 sm:px-10 md:grid-cols-3 lg:gap-10">
        {reports.map(([image, label, href]) => <Link key={image} href={href} className="group block"><Image src={reference + image} width={720} height={500} alt="" className="h-auto w-full rounded-[20px]" /><span className={`ml-4 mt-4 ${blueButton}`}>{label}</span></Link>)}
      </section>
      <section className="mx-auto max-w-7xl px-5 pb-20 pt-20 sm:px-10 sm:pt-28">
        <h2 className={`text-center ${heading}`}>One platform.<br />Work together in more ways.</h2>
        <div aria-label="Solutions" className="mb-7 mt-12 flex flex-wrap justify-center gap-2 sm:gap-5">
          {solutions.map((item, index) => <button key={item.name} type="button" aria-pressed={index === activeSolution} onClick={() => setActiveSolution(index)} className="zoom-solution-tab rounded-xl border px-4 py-3 text-sm font-medium">{item.name}</button>)}
        </div>
        <div className="grid items-start gap-9 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
          <div className="px-3 pt-4 sm:px-5">
            <ul className="list-disc space-y-4 pl-4 text-base leading-snug">
              {solution.points.map(([label, detail]) => <li key={label}><strong>{label}.</strong> {detail}</li>)}
            </ul>
            <Link href="https://zoom.us/products" className={`mt-10 ${blueButton}`}>Explore products</Link>
          </div>
          <Image src={reference + solution.image} width={1000} height={750} alt={solution.name} className="aspect-[4/3] w-full rounded-[20px] object-cover" />
        </div>
      </section>
      <section aria-label="Customers and reviews" className="px-5 py-12 sm:py-16">
        <h2 className="zoom-editorial text-center text-xl">Trusted by teams around the world</h2>
        <ul className="mx-auto mt-10 grid max-w-[1440px] grid-cols-3 items-center gap-6 md:grid-cols-6">
          {brands.map(([image, name]) => <li key={name} className="grid place-items-center"><Image src={reference + image} alt={name} width={180} height={80} className="h-14 w-[140px] object-contain" /></li>)}
        </ul>
        <ul className="mx-auto mt-20 grid max-w-6xl grid-cols-3 divide-x divide-zoom-border text-center">
          {reviews.map(([rating, total, logo, name]) => <li key={name} className="flex min-w-0 flex-col items-center gap-2 px-1 sm:px-5"><strong className="zoom-editorial text-2xl sm:text-4xl">{rating}</strong><span className="flex gap-0.5" aria-hidden>{Array.from({ length: 5 }, (_, index) => <Star key={index} size={15} fill={index < 4 ? "currentColor" : "none"} />)}</span><span className="text-xs text-zoom-grey">out of {total} reviews</span><Image src={reference + logo} width={120} height={45} alt={name} className="mt-2 h-9 max-w-full object-contain" /></li>)}
        </ul>
      </section>
      <section className="mx-auto max-w-[1520px] px-5 py-16 sm:px-10 sm:py-24">
        <p className="mb-3 text-center text-sm font-medium text-zoom-blue">Customer stories</p>
        <h2 className={`text-center ${heading}`}>How businesses use Zoom</h2>
        <div className="mt-12 grid gap-3 lg:flex lg:min-h-[480px]">
          {stories.map(([name, image, logo, slug, summary], index) => {
            const selected = activeStory === index;
            return <article key={slug} onPointerEnter={event => { if (event.pointerType === "mouse") setActiveStory(index); }} className={`zoom-story relative isolate overflow-hidden rounded-[20px] ${selected ? "min-h-[370px] flex-1 lg:min-h-[480px]" : "min-h-[64px] lg:w-24 xl:w-28"}`}>
              <Image src={reference + image} alt="" fill sizes="(max-width: 1023px) 95vw, 75vw" className={`absolute -z-20 object-cover transition-[filter] duration-300 ${selected ? "blur-none" : "blur-[3px]"}`} />
              <div className={`absolute inset-0 -z-10 ${selected ? "bg-gradient-to-b from-black/40 via-transparent to-black/70" : "zoom-story-shade"}`} />
              {selected ? <div className="flex h-full min-h-[370px] flex-col p-7 text-white sm:p-10 lg:min-h-[480px]">
                <Image src={reference + logo} width={100} height={36} alt="" className="mb-4 h-8 w-fit object-contain" />
                <h3 className="zoom-editorial max-w-xl text-3xl sm:text-[36px]">{name}</h3>
                <p className="mt-auto pt-14 text-sm">{summary}</p>
                <Link href="https://news.zoom.com/" className="mt-3 inline-flex items-center gap-2 self-start font-semibold hover:underline">Read more <ArrowUpRight size={16} /></Link>
              </div> : <button type="button" className="absolute inset-0 grid place-items-center px-2 text-sm font-semibold text-white" onClick={() => setActiveStory(index)}><span className="lg:[writing-mode:vertical-rl]">{name}</span></button>}
            </article>;
          })}
        </div>
      </section>
      <section id="news" className="mx-auto max-w-[1200px] px-5 pb-20 pt-8 sm:px-10">
        <p className="mb-3 text-center text-sm font-medium text-zoom-blue">What’s new</p>
        <h2 className={`text-center ${heading}`}>News and updates</h2>
        <div className="mt-14 grid gap-5 md:auto-rows-[178px] md:grid-cols-[1fr_1fr_1.16fr]">
          {news.map(([title, summary, desktop, mobile], index) => <article key={title} className={`zoom-news-card relative flex min-h-40 overflow-hidden rounded-[20px] text-white ${index < 2 ? "flex-col md:row-span-2" : "items-center"}`}>
            <div className="z-10 p-5 sm:p-6"><h3 className="zoom-editorial text-xl leading-tight">{title}</h3><p className="mt-2 text-sm leading-snug">{summary}</p></div>
            <picture className={index < 2 ? "mt-auto block w-full" : "block w-1/3 shrink-0"}>
              <source media="(max-width: 767px)" srcSet={reference + mobile} />
              {/* The compact cards use separate mobile artwork. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={reference + desktop} alt="" loading="lazy" className="block max-h-56 w-full object-contain object-bottom" />
            </picture>
            <span aria-hidden className="absolute bottom-4 right-4 grid size-9 place-items-center rounded-full bg-white text-zoom-dark"><ArrowUpRight size={17} /></span>
          </article>)}
        </div>
      </section>
      <section className="px-5 pb-28 pt-8 text-center sm:pb-32">
        <h2 className={heading}>See what Zoom can do<br />for your business</h2>
        <div className="mt-6 flex flex-wrap justify-center gap-3"><Link href="/signup" className={blueButton}>Get started today</Link><Link href="https://zoom.us/pricing" className="rounded-xl border border-zoom-border bg-zoom-light px-5 py-3 text-sm font-semibold">Find your plan</Link></div>
      </section>
    </>
  );
}
