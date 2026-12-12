import Link from "@/components/LocalLink";
import { ChevronRight, ExternalLink } from "lucide-react";

// Products with a real page in this clone link to it; the rest render as
// disabled items instead of dead links.
const productRoutes: Record<string, string> = {
  Meetings: "/dashboard#upcoming",
  Scheduler: "/scheduler",
  Notes: "/notes",
};
const products = ["AI", "Meetings", "Recordings", "Summaries", "Hub", "Whiteboards", "Notes", "Clips", "Canvas", "Paper", "Sheets", "Slides", "Tasks", "Scheduler", "Discover More Products"];
const account: Array<[string, string]> = [
  ["Profile", "/profile"],
  ["Settings", "/wc/home?settings=1"],
  ["Personal Devices", "/test"],
  ["Personal Contacts", "/contacts"],
  ["Data & Privacy", "/privacy"],
];
const admin: Array<[string, Array<[string, string]>]> = [
  ["Plans and Billing", [["Plan Management", ""], ["Billing Management", ""], ["Payment History", ""]]],
  ["User Management", [["Users", ""]]],
  ["Account Management", [["Account Profile", "/profile"], ["Reports", ""]]],
  ["Advanced", [["App Marketplace", ""], ["Data & Privacy", "/privacy"], ["Integration", ""]]],
];

function NavItem({ label, href, active, external }: { label: string; href: string; active?: boolean; external?: boolean }) {
  const className = `flex min-h-[36px] items-center justify-between rounded-lg px-5 hover:bg-white ${active ? "bg-blue-50 text-zoom-blue" : ""}`;
  if (!href) {
    return (
      <span aria-disabled="true" title="Not available in this clone" className={`${className} cursor-not-allowed text-zoom-grey`}>
        {label}
        {external && <ExternalLink size={13} />}
      </span>
    );
  }
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={className}>
      {label}
      {external && <ExternalLink size={13} />}
    </Link>
  );
}

export default function Sidebar({ activeItem = "Home" }: { activeItem?: "Home" | "Meetings" | "Profile" }) {
 return <aside className="zoom-portal-rail hidden min-h-[calc(100vh-122px)] lg:block">
  <nav aria-label="Account navigation" className="px-2 py-3 text-[13px]">
   <Link href="/dashboard" className="block rounded-lg px-5 py-2.5 hover:bg-white">Home</Link>
   <section>
    <p className="mb-1 mt-4 px-2 text-xs text-zoom-grey">My Products</p>
    {products.map(label => <NavItem key={label} label={label} href={productRoutes[label] ?? ""} active={label === "Meetings" && activeItem === "Meetings"} external={["AI","Hub","Whiteboards","Clips","Canvas","Paper","Sheets","Slides","Tasks"].includes(label)} />)}
    <details className="group mt-3" open><summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 px-1 [&::-webkit-details-marker]:hidden"><ChevronRight size={13} className="group-open:rotate-90"/>My Account</summary>{account.map(([label, href])=><Link key={label} href={href} className={`block min-h-8 rounded-lg py-1.5 pl-8 hover:bg-white ${label === "Profile" && activeItem === "Profile" ? "bg-blue-50 text-zoom-blue" : ""}`}>{label}</Link>)}</details>
    <details className="group" open><summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 px-1 [&::-webkit-details-marker]:hidden"><ChevronRight size={13} className="group-open:rotate-90"/>Admin</summary><div className="pl-5">{admin.map(([label,children])=><details key={label} className="group"><summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden"><ChevronRight size={13} className="group-open:rotate-90"/>{label}</summary>{children.map(([child, href])=> href
      ? <Link key={child} href={href} className="block min-h-7 py-1 pl-7 hover:bg-white">{child}</Link>
      : <span key={child} aria-disabled="true" title="Not available in this clone" className="block min-h-7 cursor-not-allowed py-1 pl-7 text-zoom-grey">{child}</span>)}</details>)}</div></details>
    <details className="group" open><summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 px-1 [&::-webkit-details-marker]:hidden"><ChevronRight size={13} className="group-open:rotate-90"/>Support</summary>{["Zoom Learning Center","Video Tutorials","Knowledge Base"].map(label=><Link key={label} href="/support" className="flex min-h-8 items-center justify-between pl-8 hover:bg-white">{label}<ExternalLink size={13}/></Link>)}</details>
   </section>
  </nav>
 </aside>;
}
