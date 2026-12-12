import Link from "next/link";
import type { ComponentProps } from "react";

type LocalLinkProps = Omit<ComponentProps<typeof Link>, "href"> & { href: string };

export default function LocalLink({ href, children, className, "aria-label": label, ...props }: LocalLinkProps) {
  if (href.startsWith("#") && href.length > 1 || href.startsWith("/") && !href.startsWith("//") && !href.includes("\\")) {
    return <Link href={href} className={className} aria-label={label} {...props}>{children}</Link>;
  }
  if (/^https:\/\/[^\s]+$/.test(href) || /^tel:\+?\d+$/.test(href)) {
    const external = href.startsWith("https:");
    return <a href={href} className={className} aria-label={label} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} onClick={props.onClick as never}>{children}</a>;
  }
  return <span role="link" aria-disabled="true" aria-label={label} className={`pointer-events-none cursor-default ${className ?? ""}`}>{children}</span>;
}
