import Image from "next/image";
import Link from "@/components/LocalLink";
import DimmedItem from "@/components/DimmedItem";
import { Download, Globe2, Instagram, Linkedin, Youtube } from "lucide-react";
import groups from "./footer-links.json";

export default function LandingFooter({ portal = false }: { portal?: boolean }) {
  const columns = portal ? groups.slice(1) : groups;
  return (
    <footer className={`px-5 pt-12 text-white sm:px-10 ${portal ? "zoom-portal-footer" : "zoom-marketing-footer"}`}>
      <div className={`mx-auto grid max-w-[1440px] gap-x-8 gap-y-9 pb-14 sm:grid-cols-2 ${portal ? "lg:grid-cols-5" : "lg:grid-cols-[minmax(0,1.85fr)_repeat(4,minmax(0,1fr))]"}`}>
        <div className={`flex flex-col gap-5 ${portal ? "lg:order-last" : ""}`}>
          {!portal && <Link href="/" aria-label="Zoom home"><Image src="/zoom-reference/logo-zoom-white@2x.png" alt="Zoom" width={114} height={32} className="h-auto" /></Link>}
          {!portal && (
            <DimmedItem className="flex items-center gap-3 text-sm">
              <span className="rounded-xl bg-white p-3 text-zoom-blue"><Download size={20} aria-hidden /></span>
              <span><strong className="block">Download Center</strong><span className="text-xs">This clone runs in your browser</span></span>
            </DimmedItem>
          )}
          <div className="grid max-w-sm gap-3 text-sm">
            {portal && <h2 className="font-semibold">Language</h2>}
            <DimmedItem className="zoom-footer-control flex items-center justify-between rounded-lg px-4 py-3">English <Globe2 size={14} aria-hidden /></DimmedItem>
            {portal && <h2 className="mt-3 font-semibold">Currency</h2>}
            <DimmedItem className="zoom-footer-control rounded-lg px-4 py-3">Indian Rupee ₹</DimmedItem>
          </div>
          <div className="mt-auto pt-5">
            {!portal && <><p className="text-sm">Get in touch</p><DimmedItem className="mt-1 block text-lg font-medium">+1.888.799.9666</DimmedItem></>}
            <div className="mt-5 flex gap-4">
              <DimmedItem><span aria-label="Zoom on LinkedIn"><Linkedin size={18} aria-hidden /></span></DimmedItem>
              <DimmedItem><span aria-label="Zoom on YouTube"><Youtube size={18} aria-hidden /></span></DimmedItem>
              <DimmedItem><span aria-label="Zoom on Instagram"><Instagram size={18} aria-hidden /></span></DimmedItem>
            </div>
          </div>
        </div>
        {columns.filter(({ title }) => portal || title !== "Sales").map(({ title, links }) => (
          <div key={title}>
            {[{ title, links }, ...(title === "Download" && !portal ? columns.filter(group => group.title === "Sales") : [])].map(group => (
              <section key={group.title} className="mb-9 last:mb-0">
                <h2 className="mb-5 text-sm font-semibold">{group.title}</h2>
                <ul className="space-y-3 text-[13px] leading-snug">
                  {group.links.map(({ label, href }) => (
                    <li key={label}>
                      {href ? (
                        <Link href={href} className="hover:underline">{label}</Link>
                      ) : (
                        <DimmedItem>{label}</DimmedItem>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ))}
      </div>
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-5 pb-12 text-xs">
        <p>Zoom interface reproduction for an assessment</p>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <DimmedItem>Trust Center</DimmedItem>
          <DimmedItem>Legal &amp; Compliance</DimmedItem>
          <Link href="/support">Site Map</Link>
        </nav>
      </div>
    </footer>
  );
}
