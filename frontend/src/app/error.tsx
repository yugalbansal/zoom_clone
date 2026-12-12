"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-white px-4 text-center text-zoom-dark">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="max-w-md text-sm text-zoom-grey">
        This page hit an unexpected error. Your meetings and notes are safe on the server.
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded-lg bg-zoom-blue px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Try again
        </button>
        <a href="/dashboard" className="rounded-lg border border-zoom-border px-5 py-2.5 text-sm font-semibold hover:bg-blue-50">
          Back to dashboard
        </a>
      </div>
    </main>
  );
}
