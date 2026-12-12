import Link from "@/components/LocalLink";

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-12 text-zoom-dark">
      <h1 className="text-3xl font-semibold">Terms of Service</h1>
      <p className="mt-4 text-sm leading-6">
        This is an unofficial Zoom clone built for an educational assignment. It is not affiliated
        with or endorsed by Zoom Video Communications, Inc., and it is not the real Zoom website.
      </p>
      <p className="mt-3 text-sm leading-6">
        By using this demo you agree to use it only for evaluation of the assignment: create test
        meetings, join with the demo or your own test account, and do not use it for real meetings
        or to store sensitive information. Meeting media flows peer-to-peer; chat, captions,
        whiteboard strokes and notes are relayed or stored by this demo server as described on the
        Privacy page.
      </p>
      <p className="mt-3 text-sm leading-6">
        The demo may be reset or taken offline at any time. Accounts and meetings created here have
        no service guarantee.
      </p>
      <p className="mt-6 text-sm">
        <Link href="/" className="text-zoom-blue hover:underline">Back to home</Link>
        {" · "}
        <Link href="/privacy" className="text-zoom-blue hover:underline">Privacy Statement</Link>
      </p>
    </main>
  );
}
