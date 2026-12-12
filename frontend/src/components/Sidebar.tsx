import Link from "@/components/LocalLink";
import { ChevronRight, ExternalLink } from "lucide-react";

const products = [
  ["AI", ""],
  ["Meetings", "#upcoming"],
  ["Recordings", ""],
  ["Summaries", ""],
  ["Hub", ""],
  ["Whiteboards", ""],
  ["Notes", ""],
  ["Clips", ""],
  ["Canvas", ""],
  ["Paper", ""],
  ["Sheets", ""],
  ["Slides", ""],
  ["Tasks", ""],
  ["Scheduler", ""],
  ["Discover More Products", ""],
];

export default function Sidebar() {
  return (
    <aside className="zoom-portal-rail">
      <nav aria-label="Account navigation" className="px-3 py-3 text-sm">
        <Link href="#overview" aria-current="page" className="block rounded-lg bg-blue-50 px-6 py-2 text-zoom-blue">Home</Link>
        <div className="hidden lg:block">
          <p className="mb-2 mt-5 text-[13px] text-zoom-grey">My Products</p>
          {products.map(([label, href]) => <Link key={label} href={href} className="flex items-center justify-between rounded-lg px-6 py-2 hover:bg-white">{label}{["AI", "Hub", "Whiteboards", "Clips", "Canvas", "Paper", "Sheets", "Slides", "Tasks", "Scheduler"].includes(label) && <ExternalLink size={14} aria-hidden />}</Link>)}
          <div className="mt-4">
            {[["My Account", "#overview"], ["Admin", ""], ["Support", ""]].map(([label, href]) => <Link key={label} href={href} className="flex items-center gap-2 rounded-lg py-2.5 hover:bg-white"><ChevronRight size={14} aria-hidden />{label}</Link>)}
          </div>
        </div>
      </nav>
    </aside>
  );
}
