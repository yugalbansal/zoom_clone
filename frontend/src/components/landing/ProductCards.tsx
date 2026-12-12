import Link from "next/link";
import { Briefcase, Building2, Phone, Presentation, Sprout } from "lucide-react";

/**
 * Product card row under the hero, modelled on the zoom.com homepage.
 * Every visual is an original CSS/SVG placeholder drawn here; no Zoom
 * photography, logos, or other assets are used.
 */

interface ProductCard {
  label: string;
  tagline: string;
  href: string;
  icon: typeof Phone;
  cardClass: string;
  panelClass: string;
}

const CARDS: ProductCard[] = [
  {
    label: "Phone",
    tagline: "Cloud phone for every team",
    href: "/dashboard",
    icon: Phone,
    cardClass: "bg-gradient-to-br from-sky-400 via-blue-600 to-indigo-800",
    panelClass: "bg-white/95",
  },
  {
    label: "Webinars",
    tagline: "Present to audiences anywhere",
    href: "/dashboard",
    icon: Presentation,
    cardClass: "bg-gradient-to-br from-teal-300 via-cyan-600 to-blue-800",
    panelClass: "bg-white/95",
  },
  {
    label: "Bonsai",
    tagline: "Grow your business, calmly",
    href: "#features",
    icon: Sprout,
    cardClass: "bg-gradient-to-br from-violet-500 via-purple-600 to-fuchsia-700",
    panelClass: "bg-white",
  },
  {
    label: "Rooms",
    tagline: "Meeting spaces that just work",
    href: "/dashboard",
    icon: Building2,
    cardClass: "bg-gradient-to-br from-amber-300 via-orange-500 to-rose-600",
    panelClass: "bg-white/95",
  },
  {
    label: "BrightHire",
    tagline: "Hire with confidence",
    href: "#features",
    icon: Briefcase,
    cardClass: "bg-gradient-to-br from-pink-400 via-rose-500 to-purple-700",
    panelClass: "bg-white/95",
  },
];

function MockPanel({ card }: { card: ProductCard }) {
  // Abstract app-window mock made of divs: window chrome, avatar dots and
  // text lines. It suggests a product screenshot without copying one.
  return (
    <div className={`mx-5 mb-0 mt-5 rounded-t-2xl p-4 shadow-lg ${card.panelClass}`}>
      <div className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
        <span className="ml-3 h-2 flex-1 rounded-full bg-slate-200" />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0b5cff] text-white">
          <card.icon className="h-5 w-5" />
        </span>
        <span className="flex-1">
          <span className="block h-2.5 w-3/4 rounded-full bg-slate-300" />
          <span className="mt-2 block h-2.5 w-1/2 rounded-full bg-slate-200" />
        </span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        <span className="h-10 rounded-lg bg-blue-100" />
        <span className="h-10 rounded-lg bg-violet-100" />
        <span className="h-10 rounded-lg bg-sky-100" />
      </div>
      <span className="mt-4 block h-2.5 w-2/3 rounded-full bg-slate-200" />
      <span className="mt-2 block h-2.5 w-1/3 rounded-full bg-slate-200" />
    </div>
  );
}

export default function ProductCards() {
  return (
    <section id="products" aria-label="Products" className="relative">
      <div className="flex gap-4 overflow-x-auto px-4 pb-2 pt-10 sm:px-6 lg:justify-center lg:overflow-visible lg:px-10">
        {CARDS.map((card, index) => (
          <Link
            key={card.label}
            href={card.href}
            className={`group w-[240px] shrink-0 overflow-hidden rounded-[28px] text-white shadow-2xl transition hover:-translate-y-1 sm:w-[264px] ${card.cardClass} ${
              index % 2 === 1 ? "lg:translate-y-6" : ""
            }`}
          >
            <div className="px-6 pt-6">
              <h3 className="text-[26px] font-semibold leading-tight">{card.label}</h3>
              <p className="mt-1 text-sm text-white/85">{card.tagline}</p>
            </div>
            <MockPanel card={card} />
          </Link>
        ))}
      </div>
    </section>
  );
}
