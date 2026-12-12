"use client";

import { Suspense, useEffect } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";

function Launching() {
  return (
    <main className="grid min-h-dvh place-items-center bg-white text-zoom-grey">
      <div className="flex flex-col items-center gap-4">
        <span className="size-10 animate-spin rounded-full border-[3px] border-blue-100 border-t-zoom-blue" aria-hidden />
        <p>Launching meeting…</p>
      </div>
    </main>
  );
}

function Redirect() {
  const { code } = useParams<{ code: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();

  useEffect(() => {
    const next = new URLSearchParams({ code: String(code) });
    const pwd = searchParams.get("pwd");
    if (pwd) next.set("pwd", pwd);
    router.replace(`/join?${next.toString()}`);
  }, [code, searchParams, router]);

  return <Launching />;
}

/**
 * Zoom-style invite link: /j/<meeting id>?pwd=<token>. Hands off to the
 * join page with the pwd token, so link joiners skip the passcode prompt.
 */
export default function InviteLinkPage() {
  return (
    <Suspense fallback={<Launching />}>
      <Redirect />
    </Suspense>
  );
}
