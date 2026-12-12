import Link from "@/components/LocalLink";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";

const products = ["AI", "Meetings", "Recordings", "Summaries", "Hub", "Whiteboards", "Notes", "Clips", "Canvas", "Paper", "Sheets", "Slides", "Tasks", "Scheduler", "Discover More Products"];
const account = ["Profile", "Settings", "Personal Devices", "Personal Contacts", "Data & Privacy"];
const admin = [["Plans and Billing", ["Plan Management", "Billing Management", "Payment History"]], ["User Management", ["Users"]], ["Account Management", ["Account Profile", "Reports"]], ["Advanced", ["App Marketplace", "Data & Privacy", "Integration"]]];

export default function Sidebar({ activeItem = "Home" }: { activeItem?: "Home" | "Meetings" | "Profile" }) {
 return <aside className="zoom-portal-rail min-h-[calc(100vh-122px)]">
  <nav aria-label="Account navigation" className="px-2 py-3 text-[13px]">
   <Link href="/dashboard" className="block rounded-lg px-5 py-2.5 hover:bg-white">Home</Link>
   <section className="hidden lg:block">
    <p className="mb-1 mt-4 px-2 text-xs text-zoom-grey">My Products</p>
    {products.map(label => <Link key={label} href={label === "Meetings" ? "/dashboard#upcoming" : label === "Profile" ? "/profile" : ""} aria-current={label === "Meetings" && activeItem === "Meetings" || label === "Profile" && activeItem === "Profile" ? "page" : undefined} className={`flex min-h-[36px] items-center justify-between rounded-lg px-5 hover:bg-white ${label === "Meetings" && activeItem === "Meetings" || label === "Profile" && activeItem === "Profile" ? "bg-blue-50 text-zoom-blue" : ""}`}>{label}{["AI","Hub","Whiteboards","Clips","Canvas","Paper","Sheets","Slides","Tasks","Scheduler"].includes(label) && <ExternalLink size={13}/>}</Link>)}
    <details className="group mt-3" open><summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 px-1 [&::-webkit-details-marker]:hidden"><ChevronRight size={13} className="group-open:rotate-90"/>My Account</summary>{account.map(label=><Link key={label} href={label === "Profile" ? "/profile" : label === "Settings" ? "/wc/home?settings=1" : ""} className={`block min-h-8 rounded-lg py-1.5 pl-8 hover:bg-white ${label === "Profile" && activeItem === "Profile" ? "bg-blue-50 text-zoom-blue" : ""}`}>{label}</Link>)}</details>
    <details className="group" open><summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 px-1 [&::-webkit-details-marker]:hidden"><ChevronRight size={13} className="group-open:rotate-90"/>Admin</summary><div className="pl-5">{admin.map(([label,children])=><details key={label as string} className="group"><summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden"><ChevronRight size={13} className="group-open:rotate-90"/>{label as string}</summary>{(children as string[]).map(child=><Link key={child} href="/profile" className="block min-h-7 py-1 pl-7 hover:bg-white">{child}</Link>)}</details>)}</div></details>
    <details className="group" open><summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 px-1 [&::-webkit-details-marker]:hidden"><ChevronRight size={13} className="group-open:rotate-90"/>Support</summary>{["Zoom Learning Center","Video Tutorials","Knowledge Base"].map(label=><Link key={label} href="/support" className="flex min-h-8 items-center justify-between pl-8 hover:bg-white">{label}<ExternalLink size={13}/></Link>)}</details>
   </section>
  </nav>
 </aside>;
}
