import Link from "next/link";
import Navbar from "@/components/Navbar";
import LandingFooter from "@/components/landing/LandingFooter";

export const metadata = { title: "Support - Zoom" };

const topics = [
  {
    id: "learning-center",
    title: "Learning Center",
    body: "Start here if you are new: host a meeting from Home, invite people with the meeting link, and use the toolbar at the bottom of the room for mute, video, participants, chat, reactions and sharing. The topics below walk through each part.",
  },
  {
    id: "tutorials",
    title: "Video Tutorials",
    body: "Guided walkthroughs: starting your first meeting, scheduling ahead, using breakout rooms, sharing a whiteboard, and reading your AI summary afterwards. Each tutorial mirrors the steps in the topics on this page — follow along in a test meeting.",
  },
  {
    id: "knowledge-base",
    title: "Knowledge Base",
    body: "Reference answers for meeting IDs and passcodes, waiting rooms, locking a meeting, reconnecting after a dropped connection, meeting expiry after 30 days, and what happens when a meeting ends automatically after inactivity. Settings for all of these live on the Settings page.",
  },
  {
    id: "start",
    title: "Start a meeting",
    body: "Choose New Meeting (or Host) on the home page. A unique 11-digit meeting ID and invite link are created and you go straight into the room. Copy the invite from Participants > Invite or the meeting information button.",
  },
  {
    id: "join",
    title: "Join a meeting",
    body: "Choose Join, then enter the meeting ID or paste the invite link, add your display name and pick whether to start muted or with video off. Opening an invite link directly takes you to the same screen.",
  },
  {
    id: "schedule",
    title: "Schedule a meeting",
    body: "Choose Schedule, set the topic, description, date, time and duration, and optionally a passcode, waiting room or recurrence. The meeting appears under Upcoming with its own invite link, and you can add it to Google Calendar or Outlook from its page.",
  },
  {
    id: "host",
    title: "Host controls",
    body: "Hosts can mute everyone or one person, ask someone to start video, rename or remove participants, make a co-host, lock the meeting, use a waiting room, turn chat, screen sharing, renaming, unmuting, captions and the whiteboard on or off, and open breakout rooms.",
  },
  {
    id: "devices",
    title: "Camera and microphone",
    body: "Allow camera and microphone access when your browser asks. If something does not work, open Test Audio and Video to preview your camera, watch your microphone level and play a test sound.",
  },
  {
    id: "captions",
    title: "Captions, notes and Zoom AI",
    body: "Show Captions (under More) uses your browser's built-in speech recognition, available in Chrome and Edge. My Notes saves your notes and the caption transcript to your account. Zoom AI builds a summary, next steps and the questions asked from captions and chat.",
  },
  {
    id: "account",
    title: "Your account",
    body: "Sign in with your email and password, or create an account with Sign Up. If you forget which email you used, create a new account; meeting links work for guests without an account too. You can update your name, phone, language and time zone on your Profile, and sign out of every device from there.",
  },
  {
    id: "accessibility",
    title: "Accessibility",
    body: "Every control is reachable from the keyboard, has a text label for screen readers, and live captions are announced as they arrive.",
  },
  {
    id: "privacy",
    title: "Privacy and data",
    body: "Audio and video travel directly between participants' browsers (WebRTC) and are never recorded or stored by this service. The database stores your account, meetings, participants, scheduler pages, contacts, Workplace chats, your meeting notes and any feedback you send. In-meeting chat and captions are not stored unless you save them in My Notes.",
  },
];

export default function SupportPage() {
  return (
    <div className="min-h-dvh bg-white text-zoom-dark">
      <Navbar />
      <main className="mx-auto max-w-3xl px-5 py-10">
        <h1 className="text-3xl font-semibold">Support</h1>
        <p className="mt-2 text-zoom-grey">Answers to common questions about meetings on this workspace.</p>
        <nav aria-label="Topics" className="mt-6 flex flex-wrap gap-2 text-sm">
          {topics.map(topic => <a key={topic.id} href={`#${topic.id}`} className="rounded-full border border-zoom-border px-3 py-1 text-zoom-blue hover:bg-blue-50">{topic.title}</a>)}
        </nav>
        <div className="mt-8 divide-y divide-zoom-border">
          {topics.map(topic => (
            <section key={topic.id} id={topic.id} className="scroll-mt-24 py-6">
              <h2 className="text-lg font-semibold">{topic.title}</h2>
              <p className="mt-2 leading-7 text-[#39394d]">{topic.body}</p>
            </section>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/test" className="rounded-xl bg-zoom-blue px-5 py-2 font-semibold text-white hover:bg-blue-700">Test Audio and Video</Link>
          <Link href="/wc/home" className="rounded-xl border border-zoom-border px-5 py-2 font-semibold text-zoom-blue">Back to Home</Link>
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
