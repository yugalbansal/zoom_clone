import Image from "next/image";
import Link from "next/link";
import {
  Briefcase,
  Building2,
  CalendarCheck,
  FileText,
  Headset,
  Phone,
  Presentation,
  Sprout,
  Users,
  Video,
} from "lucide-react";

/**
 * Product card carousel under the hero, matching the zoom.com homepage
 * composition: photographic cards with a small icon + label at top-left,
 * followed by app-panel cards. All imagery is original generated
 * photography or CSS mock panels built here; no Zoom assets are used.
 */

interface PhotoCard {
  label: string;
  href: string;
  icon: typeof Phone;
  image: string;
  alt: string;
}

const PHOTO_CARDS: PhotoCard[] = [
  {
    label: "Phone",
    href: "/dashboard",
    icon: Phone,
    image: "/images/card-phone.jpg",
    alt: "Professional wearing a headset during a phone call",
  },
  {
    label: "Webinars",
    href: "/dashboard",
    icon: Presentation,
    image: "/images/card-webinars.jpg",
    alt: "Presenter recording a webinar in a wood-panelled studio",
  },
];

const PANEL_CARDS = [
  { label: "Meetings", icon: Video, href: "/dashboard", bg: "bg-[#0b5cff]" },
  { label: "My Notes", icon: FileText, href: "#features", bg: "bg-[#11164d]" },
  { label: "Contact Center", icon: Headset, href: "#features", bg: "bg-[#0e3a5d]" },
  { label: "Workvivo", icon: Users, href: "#features", bg: "bg-[#5b2ee5]" },
];

function CardLabel({ icon: Icon, label }: { icon: typeof Phone; label: string }) {
  return (
    <span className="absolute left-5 top-5 z-10 flex items-center gap-2 text-[21px] font-bold tracking-tight text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.55)]">
      <Icon className="h-[22px] w-[22px]" strokeWidth={2.4} />
      {label}
    </span>
  );
}

function PhotoProductCard({ card }: { card: PhotoCard }) {
  return (
    <Link
      href={card.href}
      className="group relative h-[360px] w-[262px] shrink-0 overflow-hidden rounded-[18px] shadow-[0_18px_40px_rgba(3,6,40,0.45)]"
    >
      <Image
        src={card.image}
        alt={card.alt}
        fill
        sizes="262px"
        className="object-cover object-[center_18%] transition duration-500 group-hover:scale-[1.04]"
      />
      <span className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/45 to-transparent" />
      <CardLabel icon={card.icon} label={card.label} />
    </Link>
  );
}

function BonsaiCard() {
  const clients = [
    ["Ava Thompson", "Proposal sent"],
    ["Northwind Studio", "Invoice due"],
    ["Maya Patel", "Contract signed"],
    ["Harbor Legal", "Portal invite"],
  ];
  return (
    <Link
      href="#features"
      className="group relative h-[360px] w-[262px] shrink-0 overflow-hidden rounded-[18px] bg-[#3d0a6e] shadow-[0_18px_40px_rgba(3,6,40,0.45)]"
    >
      <CardLabel icon={Sprout} label="Bonsai" />
      <div className="absolute inset-x-4 bottom-0 top-[76px] rounded-t-[14px] bg-white p-5 text-[#232333] transition duration-500 group-hover:-translate-y-1.5">
        <p className="text-[19px] font-bold">Clients</p>
        <div className="mt-4 space-y-3.5">
          {clients.map(([name, status]) => (
            <div key={name} className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-100 text-[13px] font-bold text-violet-700">
                {name.split(" ").map((part) => part[0]).slice(0, 2).join("")}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold leading-tight">{name}</span>
                <span className="block text-[12px] text-[#747487]">{status}</span>
              </span>
            </div>
          ))}
        </div>
        <div className="mt-5 rounded-xl bg-[#f7f7fa] px-3.5 py-3 text-[13px] font-medium text-[#44445a]">
          Send Proposal · Send Contract
          <br />
          Send Invoice · Invite to Portal
        </div>
      </div>
    </Link>
  );
}

function RoomsCard() {
  return (
    <Link
      href="/dashboard"
      className="group relative h-[360px] w-[262px] shrink-0 overflow-hidden rounded-[18px] shadow-[0_18px_40px_rgba(3,6,40,0.45)]"
    >
      <Image
        src="/images/card-rooms.jpg"
        alt="Conference room with a video wall of remote participants"
        fill
        sizes="262px"
        className="object-cover transition duration-500 group-hover:scale-[1.04]"
      />
      <span className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/55 to-transparent" />
      <CardLabel icon={Building2} label="Rooms" />
    </Link>
  );
}

function BrightHireCard() {
  return (
    <Link
      href="#features"
      className="group relative h-[360px] w-[262px] shrink-0 overflow-hidden rounded-[18px] bg-[#0a1440] shadow-[0_18px_40px_rgba(3,6,40,0.45)]"
    >
      <CardLabel icon={Briefcase} label="BrightHire" />
      <div className="absolute inset-x-4 bottom-4 top-[76px] overflow-hidden rounded-[14px]">
        <Image
          src="/images/card-brighthire.jpg"
          alt="Candidate in a video interview"
          fill
          sizes="230px"
          className="object-cover transition duration-500 group-hover:scale-[1.04]"
        />
        <span className="absolute bottom-3 left-3 right-3 rounded-xl bg-white/95 px-3.5 py-2.5 text-[12.5px] font-medium leading-snug text-[#232333] shadow">
          <span className="font-bold text-[#0b5cff]">AI note:</span> clear examples,
          strong problem-solving.
        </span>
      </div>
    </Link>
  );
}

function PanelCard({ card }: { card: (typeof PANEL_CARDS)[number] }) {
  return (
    <Link
      href={card.href}
      className={`group relative h-[360px] w-[262px] shrink-0 overflow-hidden rounded-[18px] shadow-[0_18px_40px_rgba(3,6,40,0.45)] ${card.bg}`}
    >
      <CardLabel icon={card.icon} label={card.label} />
      <div className="absolute inset-x-4 bottom-0 top-[76px] rounded-t-[14px] bg-white p-4 transition duration-500 group-hover:-translate-y-1.5">
        <div className="grid grid-cols-2 gap-2">
          {["bg-blue-100", "bg-violet-100", "bg-sky-100", "bg-indigo-100"].map((tone) => (
            <span key={tone} className={`flex h-[74px] items-end rounded-lg p-2 ${tone}`}>
              <span className="h-2 w-3/5 rounded-full bg-white/80" />
            </span>
          ))}
        </div>
        <div className="mt-4 space-y-2.5">
          <span className="block h-2.5 w-4/5 rounded-full bg-slate-200" />
          <span className="block h-2.5 w-3/5 rounded-full bg-slate-200" />
          <span className="block h-2.5 w-2/3 rounded-full bg-slate-100" />
        </div>
        <span className="mt-5 flex items-center gap-2 text-[13px] font-semibold text-[#0b5cff]">
          <CalendarCheck className="h-4 w-4" /> Ready when you are
        </span>
      </div>
    </Link>
  );
}

export default function ProductCards() {
  return (
    <section id="products" aria-label="Products" className="relative">
      <div className="flex gap-[18px] overflow-x-auto px-5 pb-3 pt-12 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {PHOTO_CARDS.map((card) => (
          <PhotoProductCard key={card.label} card={card} />
        ))}
        <BonsaiCard />
        <RoomsCard />
        <BrightHireCard />
        {PANEL_CARDS.map((card) => (
          <PanelCard key={card.label} card={card} />
        ))}
      </div>
    </section>
  );
}
