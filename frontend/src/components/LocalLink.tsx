import Link from "next/link";
import type { ComponentProps } from "react";

type LocalLinkProps = Omit<ComponentProps<typeof Link>, "href"> & { href: string };

// Never send people to the real Zoom (or its social accounts) from the clone.
const BLOCKED_HOSTS = /(^|\.)(zoom\.us|zoom\.com|zoomgov\.com|linkedin\.com|youtube\.com|instagram\.com|facebook\.com|twitter\.com|x\.com)$/i;

function isBlocked(href: string): boolean {
  try {
    return BLOCKED_HOSTS.test(new URL(href).hostname);
  } catch {
    return false;
  }
}

export default function LocalLink({ href, children, className, "aria-label": label, ...props }: LocalLinkProps) {
  if (/^https?:/i.test(href) && isBlocked(href)) {
    return <span role="link" aria-disabled="true" aria-label={label} title="Not included in this assessment clone" className={`cursor-not-allowed opacity-50 ${className ?? ""}`}>{children}</span>;
  }
  if (href.startsWith("#") && href.length > 1 || href.startsWith("/") && !href.startsWith("//") && !href.includes("\\")) {
    return <Link href={href} className={className} aria-label={label} {...props}>{children}</Link>;
  }
  if (/^https:\/\/[^\s]+$/.test(href) || /^tel:\+?\d+$/.test(href)) {
    const external = href.startsWith("https:");
    return <a href={href} className={className} aria-label={label} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} onClick={props.onClick as never}>{children}</a>;
  }
  return <span role="link" aria-disabled="true" aria-label={label} title="Not included in this assessment clone" className={`cursor-not-allowed opacity-50 ${className ?? ""}`}>{children}</span>;
}
