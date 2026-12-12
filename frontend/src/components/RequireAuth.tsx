"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";

/**
 * Route guard for signed-in pages. Signed-out visitors go to /login
 * (returning here afterwards) instead of seeing an empty shell whose
 * actions all fail. The demo auto sign-in still applies to visitors
 * who never signed out, so reviewers are not blocked.
 */
export default function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !user) {
      router.replace(`/login?next=${encodeURIComponent(pathname ?? "/dashboard")}`);
    }
  }, [loading, user, pathname, router]);

  if (loading || !user) {
    return (
      <main className="grid min-h-dvh place-items-center bg-white text-sm text-zoom-grey">
        Loading…
      </main>
    );
  }
  return <>{children}</>;
}
