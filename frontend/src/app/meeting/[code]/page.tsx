export default function MeetingPage({ params }: { params: { code: string } }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zoom-dark text-white">
      <p>Joining meeting {params.code}…</p>
    </main>
  );
}
