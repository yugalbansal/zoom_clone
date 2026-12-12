import Link from "@/components/LocalLink";

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-12 text-zoom-dark">
      <h1 className="text-3xl font-semibold">Privacy Statement</h1>
      <p className="mt-4 text-sm leading-6">
        This unofficial Zoom clone is an educational assignment project, not the real Zoom website.
        This page describes what this demo stores so reviewers can judge it with open eyes.
      </p>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6">
        <li>Accounts store a name, email and a bcrypt password hash. Passwords are never stored in plain text.</li>
        <li>Meetings store titles, schedules, passcodes and participant display names in a SQLite database.</li>
        <li>Audio and video flow peer-to-peer over WebRTC (encrypted in transit with DTLS-SRTP) and are not recorded by the server.</li>
        <li>In-meeting chat is relayed in memory only and is not stored. Captions are produced by your browser&apos;s speech recognition, which in Chrome sends audio to Google for transcription; caption text is relayed to the room and saved only if you keep it in My Notes.</li>
        <li>My Notes and transcripts you save are stored on your account until you delete them.</li>
        <li>Session cookies are httpOnly; a short-lived ticket authenticates the meeting WebSocket.</li>
      </ul>
      <p className="mt-3 text-sm leading-6">
        Do not enter real personal data into this demo. Test accounts and meetings may be deleted
        when the demo database is reset.
      </p>
      <p className="mt-6 text-sm">
        <Link href="/" className="text-zoom-blue hover:underline">Back to home</Link>
        {" · "}
        <Link href="/terms" className="text-zoom-blue hover:underline">Terms of Service</Link>
      </p>
    </main>
  );
}
