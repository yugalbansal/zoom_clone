import Link from "@/components/LocalLink";
import DimmedItem from "./DimmedItem";
import { ChevronRight } from "lucide-react";

// Implemented products link to their real pages. Products outside
// this assessment clone's scope stay visible but dimmed (Zoom's
// layout, honestly non-interactive) instead of dead links.
const products: Array<{ label: string; href?: string }> = [
  { label: "AI", href: "/settings?tab=ai" },
  { label: "Meetings", href: "/meetings" },
  { label: "Recordings" },
  { label: "Summaries", href: "/summaries" },
  { label: "Hub" },
  { label: "Whiteboards", href: "/whiteboards" },
  { label: "Notes", href: "/notes" },
  { label: "Clips" },
  { label: "Canvas" },
  { label: "Paper" },
  { label: "Sheets" },
  { label: "Slides" },
  { label: "Tasks" },
  { label: "Scheduler", href: "/scheduler" },
  { label: "Discover More Products" },
];

const account: Array<[string, string]> = [
  ["Profile", "/profile"],
  ["Settings", "/settings"],
  ["Personal Devices", "/settings?tab=audio-video"],
  ["Personal Contacts", "/contacts"],
  ["Data & Privacy", "/settings?tab=general&section=data"],
];

const admin: Array<[string, Array<[string, string | null]>]> = [
  [
    "Plans and Billing",
    [
      ["Plan Management", "/profile#plan"],
      ["Billing Management", null],
      ["Payment History", null],
    ],
  ],
  ["User Management", [["Users", null]]],
  [
    "Account Management",
    [
      ["Account Profile", "/profile"],
      ["Reports", "/meetings?tab=previous"],
    ],
  ],
  [
    "Advanced",
    [
      ["App Marketplace", null],
      ["Data & Privacy", "/settings?tab=general&section=data"],
      ["Integration", null],
    ],
  ],
];

export type SidebarActive =
  | "Home"
  | "Meetings"
  | "Profile"
  | "Settings"
  | "Summaries"
  | "Whiteboards"
  | "Notes"
  | "Scheduler";

export default function Sidebar({ activeItem = "Home" }: { activeItem?: SidebarActive }) {
  return (
    <aside className="zoom-portal-rail hidden min-h-[calc(100vh-122px)] lg:block">
      <nav aria-label="Account navigation" className="px-2 py-3 text-[13px]">
        <Link href="/dashboard" className={`block rounded-lg px-5 py-2.5 hover:bg-white ${activeItem === "Home" ? "bg-blue-50 font-semibold text-zoom-blue" : ""}`}>
          Home
        </Link>
        <section>
          <p className="mb-1 mt-4 px-2 text-xs text-zoom-grey">My Products</p>
          {products.map(({ label, href }) => {
            const active = label === activeItem;
            const className = `flex min-h-[36px] items-center justify-between rounded-lg px-5 ${active ? "bg-blue-50 font-semibold text-zoom-blue" : ""}`;
            if (!href) {
              return (
                <DimmedItem key={label} className={`${className} text-zoom-grey`}>
                  {label}
                </DimmedItem>
              );
            }
            return (
              <Link key={label} href={href} aria-current={active ? "page" : undefined} className={`${className} hover:bg-white`}>
                {label}
              </Link>
            );
          })}
          <details className="group mt-3" open>
            <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 px-1 [&::-webkit-details-marker]:hidden">
              <ChevronRight size={13} className="group-open:rotate-90" />
              My Account
            </summary>
            {account.map(([label, href]) => (
              <Link
                key={label}
                href={href}
                aria-current={label === activeItem ? "page" : undefined}
                className={`block min-h-8 rounded-lg py-1.5 pl-8 hover:bg-white ${label === activeItem ? "bg-blue-50 font-semibold text-zoom-blue" : ""}`}
              >
                {label}
              </Link>
            ))}
          </details>
          <details className="group" open>
            <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 px-1 [&::-webkit-details-marker]:hidden">
              <ChevronRight size={13} className="group-open:rotate-90" />
              Admin
            </summary>
            <div className="pl-5">
              {admin.map(([label, children]) => (
                <details key={label} className="group">
                  <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
                    <ChevronRight size={13} className="group-open:rotate-90" />
                    {label}
                  </summary>
                  {children.map(([child, href]) =>
                    href ? (
                      <Link key={child} href={href} className="block min-h-7 py-1 pl-7 hover:bg-white">
                        {child}
                      </Link>
                    ) : (
                      <DimmedItem key={child} className="block min-h-7 py-1 pl-7 text-zoom-grey">
                        {child}
                      </DimmedItem>
                    ),
                  )}
                </details>
              ))}
            </div>
          </details>
          <details className="group" open>
            <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 px-1 [&::-webkit-details-marker]:hidden">
              <ChevronRight size={13} className="group-open:rotate-90" />
              Support
            </summary>
            {[
              ["Zoom Learning Center", "/support#learning-center"],
              ["Video Tutorials", "/support#tutorials"],
              ["Knowledge Base", "/support#knowledge-base"],
            ].map(([label, href]) => (
              <Link key={label} href={href} className="flex min-h-8 items-center justify-between pl-8 hover:bg-white">
                {label}
              </Link>
            ))}
          </details>
        </section>
      </nav>
    </aside>
  );
}
