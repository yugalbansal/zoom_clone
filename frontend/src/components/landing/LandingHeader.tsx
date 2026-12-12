import Image from "next/image";
import Link from "@/components/LocalLink";
import { ChevronDown, Globe2, Grip, Search } from "lucide-react";

const productLinks = [
  { label: "Meetings", href: "/dashboard" },
  { label: "Zoom Workplace", href: "" },
  { label: "Phone", href: "" },
  { label: "Webinars", href: "" },
];

const meetLinks = [
  { label: "New Meeting", href: "/dashboard?host=1" },
  { label: "Join", href: "/join" },
  { label: "Schedule", href: "/dashboard?schedule=1" },
];

function Menu({ label, icon, links }: { label: string; icon?: string; links: { label: string; href: string }[] }) {
  return (
    <details className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-1 whitespace-nowrap rounded-md py-2 [&::-webkit-details-marker]:hidden">
        {icon && <Image src={icon} alt="" width={18} height={18} className="mr-1" />}
        {label}<ChevronDown size={13} aria-hidden />
      </summary>
      <div className="absolute right-0 top-full z-30 min-w-44 rounded-xl bg-white p-2 text-[#02052f] shadow-xl lg:left-0 lg:right-auto">
        {links.map((item) => (
          <Link key={item.label} href={item.href} className="block whitespace-nowrap rounded-lg px-3 py-2.5 hover:bg-blue-50">{item.label}</Link>
        ))}
      </div>
    </details>
  );
}

export default function LandingHeader() {
  return (
    <header className="relative z-20 bg-[#080e30] text-white">
      <nav aria-label="Main" className="mx-auto flex h-[78px] max-w-[1920px] items-center gap-4 px-4 text-[15px] sm:gap-7 sm:px-6">
        <Link href="/" className="shrink-0" aria-label="Zoom home">
          <Image src="/zoom-reference/logo-zoom-white@2x.png" alt="Zoom" width={114} height={34} className="h-auto w-[83px] sm:w-[114px]" priority />
        </Link>
        <div className="hidden items-center gap-7 xl:flex">
          <Menu label="Products" links={productLinks} />
          <Menu label="AI" icon="/zoom-reference/ai-companion-icon.svg" links={[
            { label: "ZoomMate", href: "" },
            { label: "My Notes", href: "" },
          ]} />
          <Menu label="Solutions" links={[
            { label: "Education", href: "" },
            { label: "Healthcare", href: "" },
          ]} />
          <Link href="">Pricing</Link>
        </div>
        <div className="ml-auto flex items-center gap-3 sm:gap-5 lg:gap-7">
          <Link href="" aria-label="Search Zoom" className="hidden lg:block"><Search size={20} aria-hidden /></Link>
          <Link href="" aria-label="Zoom English site" className="hidden xl:block"><Globe2 size={20} aria-hidden /></Link>
          <Menu label="Meet" links={meetLinks} />
          <Link href="/login" className="whitespace-nowrap">Sign In</Link>
          <Link href="" className="hidden lg:block">Support</Link>
          <Link href="" className="hidden whitespace-nowrap rounded-xl bg-[#e5eefc] px-5 py-3 font-medium text-[#02052f] lg:block">Contact Sales</Link>
          <Link href="/signup" className="hidden whitespace-nowrap rounded-xl bg-[#0b5cff] px-5 py-3 font-semibold text-white hover:bg-blue-700 sm:block">Sign Up Free</Link>
          <Link href="/dashboard" aria-label="Open meeting dashboard" className="hidden lg:block"><Grip size={18} aria-hidden /></Link>
        </div>
      </nav>
    </header>
  );
}
