import type { ReactNode } from "react";

/**
 * A Zoom product surface that exists in the real product but is
 * outside this assessment clone's scope. It stays visible so the
 * layout reads like Zoom, but dimmed and non-interactive so nobody
 * expects it to work: no navigation, no hover, not focusable.
 */
export default function DimmedItem({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      aria-disabled="true"
      title="Not included in this assessment clone"
      className={`cursor-not-allowed opacity-50 ${className}`}
    >
      {children}
    </span>
  );
}
