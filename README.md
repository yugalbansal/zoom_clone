# Zoom interface assessment

A Zoom interface reproduction built as a full-stack assessment:
dashboard, instant meetings, join by meeting ID or invite link, scheduled
meetings, and an in-meeting room with real multi-user WebRTC video.

## Screenshots

| | |
| --- | --- |
| ![Landing page](docs/screenshots/landing.png) | ![Dashboard](docs/screenshots/dashboard.png) |
| Landing page | Dashboard with Upcoming and Previous meetings |
| ![Meeting room](docs/screenshots/meeting-room.png) | ![Settings](docs/screenshots/settings.png) |
| Meeting room: raised-hand alert, chat, host controls | Settings (Meeting tab) |
| ![Meetings list](docs/screenshots/meetings.png) | ![Join page](docs/screenshots/join.png) |
| Meetings list with status chips | Join by meeting ID |
| ![Meeting room on mobile](docs/screenshots/meeting-room-mobile.png) | |
| Meeting room on a phone-sized viewport | |

## Features

- **Landing page** (`/`) — the entry point for the workspace, guest join,
  sign-in, and account creation. The homepage uses the public December 2026
  Zoom reference layout and locally bundled brand, font, and product assets.
- **MyHome portal** (`/dashboard`) — Zoom’s two-row web portal header, product
  rail, account and plan cards, Host/Join/Schedule shortcuts, booking links,
  Upcoming and Recent meetings, and portal footer.
- **Workplace app home** (`/wc/home`) — a separate Workplace app shell with
  Home, Chat, Calendar, Contacts, and Settings navigation; New Meeting, Join,
  Schedule, quick links, and the calendar overview shown after ending a meeting.
- **Workplace sections** (`/chat`, `/calendar`, `/contacts`) — local chat
  composition, a weekly calendar with meeting scheduling, and contact search
  and management.
- **Instant meeting** — creates a meeting with a unique Zoom-style ID
  (`123 4567 8901`) and a shareable invite link, then opens the meeting room.
- **Join meeting** — by meeting ID or pasted invite link, with a display
  name step and clear errors for unknown or malformed IDs. Invite visitors
  without a personal account receive a separate guest session.
- **Passcodes like Zoom** — every instant meeting gets a passcode and
  scheduled meetings use the one set in the form. Invite links
  (`/j/<meeting id>?pwd=<token>`) carry a signed token, so link joiners go
  straight in; joining by meeting ID shows an "Enter meeting passcode" step
  (the six-digit numeric passcode also works).
- **Meeting information and Invite** — the "i" next to the meeting title
  shows the invite link (copy button), meeting ID, host and participant ID;
  the passcode and numeric passcode are shown to the host only.
  Participants > Invite (or More > Invite) opens a dialog with Copy Invite
  Link and Copy Invitation.
- **Joining screen** — "Joining Meeting…" is shown until the meeting socket
  is connected, then the room opens with the top bar and toolbar docked
  around the video stage.
- **Schedule meeting** — title, description, date/time picker and duration,
  prefilled from the host's Settings defaults; saved to the database and
  shown under Upcoming with a copyable invite link.
- **Meeting lifecycle** — every meeting card carries a status chip (Live
  now, Scheduled, Not started, Ended, Expired) and its type (Instant or
  Scheduled). Copy invite appears only while the link can still work.
  Scheduled meetings can be restarted after they end, for 30 days from
  their scheduled time or last start (restarting extends the window);
  after that they expire. The dashboard and Meetings page split Upcoming
  from Previous, and hosts can delete meetings (participants keep their
  history row, without invite actions).
- **Meeting room** — participant grid with real peer-to-peer WebRTC video
  (mesh topology, public STUN), bottom toolbar (mute, video, participants,
  chat, share screen, leave), local camera via `getUserMedia` with a
  graceful fallback when permission is denied, and screen sharing sent to
  peers by swapping the outgoing video track.
- **Reactions and feedback** — emoji reactions show on the sender's tile
  and in the Participants panel for 10 seconds, float up the side of the
  stage (Full / Compact / Hidden display modes), and are counted per icon
  for the host. Non-verbal feedback (Yes, No, Slow down, Speed up, I'm
  away) stays until removed. Raised hands form a speaking queue: they
  sort to the top of Participants in raise order, the host gets a pop-up
  with Ask to Unmute, and can lower one hand or clear all feedback. A
  hand lowers itself a few seconds after its owner speaks (cancellable).
  Alt+Y raises and lowers your hand; Alt+A/V/H/S mute, toggle video,
  open chat and share.
- **Waiting room alerts** — hosts and co-hosts get a "has entered the
  waiting room" pop-up with Admit and a chime, and a badge on Participants.
- **Live presence and chat** — one authenticated WebSocket per participant carries
  signaling (offer/answer/ICE), join/leave presence, media state, host
  admission and lock controls, raise-hand events, reactions, and in-meeting
  chat. Meeting chat is live by default; hosts who turn on "Auto-saving
  chats" in Settings persist it to SQLite, and history is served back to
  meeting members. Workplace conversations persist in SQLite.
- **Host controls** — host-only actions are authorized by the server. The host
  can mute everyone or one person, remove people (removals persist in the
  database and rotate the meeting passcode, so a removed person cannot
  rejoin with the old link), manage waiting-room admission, lock the
  meeting (participants whose connection drops keep a two-minute
  reconnect grace), and enable or disable chat. Changes show instantly
  for the host and live for everyone. “Leave Meeting” exits only the
  current participant; “End Meeting for All” is a separate, host-only
  action. Leaving, being removed and every kind of meeting end land on
  an exit screen that explains what happened, with Rejoin offered only
  after a voluntary leave.
- **Automatic endings** — a heartbeat notices dropped connections (a
  sleeping laptop no longer keeps a meeting alive overnight). Meetings
  end after 55 minutes without activity plus a 5-minute countdown that
  anyone can extend, 40 minutes after only one person remains, and at a
  30-hour hard cap — each with advance warnings, all configurable, and
  the inactivity rules can be opted out of in Settings.
- **Authentication** — signup/login with email and password (bcrypt),
  JWT session (httpOnly cookie plus the same token as a Bearer header for
  browsers that block cross-site cookies), logout, and revoke-all-sessions.
  As the brief asks, a default user is signed in automatically; after an
  explicit sign-out the login page is shown instead. Account data is scoped
  to the signed-in user.
- **Live captions** — More > Show Captions transcribes each person's own
  microphone with the browser speech API (Chrome/Edge) and shares the text
  with the room over the socket.
- **Whiteboard** — only the host (or participants the host allows) can
  share a whiteboard with the meeting; everyone else views it and draws
  only with permission. Strokes persist per meeting and breakout group
  in SQLite, so late joiners and the Whiteboards page see the same board.
- **Breakout rooms** — assignments arrive as invitations (Join / Later),
  with host options for auto-move, returning to the main room, and
  letting participants choose a room. The host panel shows who has not
  joined yet, Move-to sends a fresh invitation, and closing rooms runs
  a 60-second countdown before everyone returns. Media, chat, reactions
  and whiteboards are scoped per room, enforced by the server.
- **Weak-network handling** — outgoing video steps down a bitrate and
  resolution ladder as the link degrades (audio first: video pauses
  before voice suffers), receivers can ask senders to pause non-speaker
  video, tiles show connection quality, and a Data Saver mode caps
  quality for metered connections. ICE restarts automatically and
  retries through the TURN relay when direct paths keep failing.
- **Participant permissions** — unmute self, start video, rename self,
  screen share (one or many sharers), whiteboard, captions, My Notes and AI
  features, enforced on the server. Per-person menu: mute, ask to start
  video, rename, make co-host, remove.
- **My Notes** — personal notes per meeting, autosaved to SQLite with the
  caption transcript, shown again on the meeting's details page.
- **Zoom AI panel** — an on-device extractive summary, next steps and the
  questions asked, built from captions and chat (no external AI service).
- **Settings** (`/settings`) — Zoom-style settings portal (AI, General,
  Meeting, Scheduler, Whiteboard, My Notes, Audio & Video) with search.
  Every control works: meeting defaults are applied by the server when
  meetings are created, in-meeting policies (chat audience, screen-share
  rules, reactions, removed-participant rejoin, breakout defaults) are
  enforced in the room, and device pickers, join preferences and chimes
  apply immediately.
- **Summaries and Whiteboards** — `/summaries` opens the AI summary and
  transcript for meetings that have one; `/whiteboards` lists boards
  from your meetings in a read-only viewer. Product entries outside
  this clone's scope (Recordings, Clips, Canvas and similar) are shown
  dimmed and inactive, so the portal keeps Zoom's shape without dead
  links.
- **Add to calendar** — Google Calendar link and `.ics` download for
  scheduled meetings.
- **Test Audio and Video** (`/test`) and **Support** (`/support`) pages.
- **Post-meeting feedback** — ticking "Give feedback" when ending shows a
  thumbs up/down prompt that is stored in the database.
- **Seed data** — realistic sample users and meetings, inserted on backend
  startup only when the database is empty.
- **Responsive** — every page is audited in Playwright at six viewport
  widths (320px phones to desktop) for horizontal overflow; the meeting
  toolbar compacts on small screens instead of pushing the page wide.

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | Next.js 14 (App Router, TypeScript), Tailwind CSS, lucide-react icons |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2, Pydantic 2 |
| Database | SQLite |
| Auth | bcrypt password hashing, JWT (PyJWT) in an httpOnly cookie |
| Tests | pytest + FastAPI TestClient |

## Architecture

```
frontend/
  src/app/            Pages: landing (/), workplace home (/dashboard),
                      /wc/home, /chat, /calendar, /contacts, /login, /signup, /join,
                      /j/[code] (invite links), /meeting/[code],
                      /meetings, /settings, /summaries, /whiteboards,
                      /notes, /scheduler, /profile, /test, /support
  src/components/     Navbar, sidebar, modals, meeting cards,
                      meeting-room and landing-page pieces
  src/lib/            api.ts (all network calls), use-room.ts
                      (engine selection), use-livekit.ts (SFU media
                      engine), use-webrtc.ts (mesh fallback engine),
                      livekit-mapping.ts (pure SFU helpers),
                      adaptive.ts (pure weak-network decisions),
                      settings.ts, meeting-status.ts,
                      auth-context.tsx, types.ts, format.ts
  e2e/                Playwright specs: smoke, room flows, link
                      audit, responsive overflow audit
backend/
  app/routers/        HTTP layer: auth, meetings, users (settings),
                      rtc, scheduler, workspace; WebSocket: signaling
  app/services/       Business logic: auth, meetings, settings,
                      signaling rooms, TURN usage
  app/models/         SQLAlchemy models: users, meetings,
                      participants, removals, notes, feedback,
                      chat, whiteboards, workspace, TURN usage
  app/schemas/        Pydantic request/response models
  app/db/             Engine/session, additive migrations, seed data
  app/core/           Config (env) and security (hashing, JWT, cookie)
  tests/              pytest suite
```

Key choices:

- **Thin routers, logic in services.** Route handlers validate input and
  shape responses; rules such as meeting-code collision retry and
  upcoming/recent definitions live in `backend/app/services/`, so they are
  testable without HTTP.
- **Public meeting code vs internal id.** Invite links use an 11-digit
  `meeting_code` with a unique constraint; generation retries on collision,
  so correctness comes from the database, not from luck.
- **Cookie session, not localStorage.** The JWT lives in an httpOnly cookie
  that page JavaScript cannot read. Cross-origin deployment is handled with
  env-driven `SameSite`/`Secure` flags and explicit CORS origins.
- **No global state library.** The only global client state is the current
  user (React context); meeting lists are server state fetched per page.
- **Media goes through an SFU; signaling and app state stay on the
  backend.** Each browser publishes its microphone, camera and screen
  share once to a LiveKit SFU (Selective Forwarding Unit), and
  subscribes to everyone else's tracks from there. Simulcast,
  adaptive stream and dynacast are on, so each viewer receives a
  quality layer that matches their bandwidth and tile size. The
  backend WebSocket (`/api/ws/meetings/{code}`) remains the app plane:
  presence, chat, hand queue, reactions, whiteboard, permissions,
  waiting room and breakout state. Breakout rooms are separate SFU
  rooms (`<code>-b<group>`); moving rooms means a fresh token and a
  reconnect. Rooms live in backend memory, so run a single backend
  instance; scaling out would need a shared pub/sub such as Redis.
- **The backend is the token and control authority for the SFU.**
  `POST /api/rtc/token` mints a short-lived LiveKit access token only
  for participants the WebSocket plane has admitted, with publish
  sources derived from the meeting's permission model (screen share
  only for the host or when the host allows it). Host mute, mute-all
  and remove go through `POST /api/meetings/{code}/sfu/...`, which
  re-check host/co-host rights on the server and then call LiveKit's
  RoomService API; removal also writes the database removal record and
  rotates the passcode, exactly as in mesh mode.
- **Layered fallback.** If the SFU is not configured, or a token
  request or SFU connection fails after retries, the room falls back
  to the peer-to-peer mesh engine (`use-webrtc.ts`) for that session
  and shows a "Connected via direct mode" notice. ICE servers combine
  every configured TURN provider (see below), so restrictive networks
  get several relay paths, including TURN over TLS on port 443.
- **Scaling, honestly.** The SFU path costs each participant one
  uplink copy of their media, so meetings scale to dozens of
  participants; the practical limit is the SFU plan or server size.
  The mesh fallback costs one uplink copy per other participant and
  is comfortable up to about 4–5 participants; it exists so the app
  keeps working without SFU infrastructure, not as the primary path.
- **Seed-if-empty on startup.** Hosted SQLite may be wiped on redeploy, so
  the backend creates tables and seeds sample data whenever it starts
  against an empty database.

### Database schema

![Database schema: users, meetings, participants, notes, feedback and Workplace tables](docs/database-schema.png)

The same diagram as Mermaid source (GitHub renders it inline; the
image above is the fallback for viewers that do not, and the source
also lives at `docs/database-schema.mmd`):

```mermaid
erDiagram
    users ||--o{ meetings : hosts
    users ||--o{ participants : joins_as
    meetings ||--o{ participants : has
    meetings ||--o{ meeting_removals : has
    users ||--o{ meeting_removals : removed_from
    meetings ||--o{ meeting_notes : has
    users ||--o{ meeting_notes : writes
    meetings ||--o{ meeting_feedback : has
    users ||--o{ meeting_feedback : gives
    meetings ||--o{ meeting_chat_messages : has
    users ||--o{ meeting_chat_messages : sends
    meetings ||--o{ meeting_whiteboards : has
    users ||--o{ contacts : owns
    users ||--o{ chat_conversations : owns
    chat_conversations ||--o{ chat_messages : has
    users ||--o{ booking_pages : owns
    users ||--o{ availability_polls : owns
    availability_polls ||--o{ poll_responses : has

    users {
        int id PK
        string name
        string email
        string password_hash
        datetime created_at
        string phone
        string timezone
        string language
        int token_version
        string personal_meeting_code
        text settings_json
    }
    meetings {
        int id PK
        string meeting_code
        int host_id FK
        string type
        string title
        text description
        datetime start_time
        int duration_minutes
        string status
        datetime created_at
        datetime last_started_at
        datetime deleted_at
        string passcode
        int waiting_room_enabled
        int host_video_on
        int participant_video_on
        int chat_enabled
        int join_anytime
        int mute_on_entry
        int auto_record
        int notes_enabled
        int ai_summary_enabled
        int ai_questions_enabled
        int locked
        int recurrence_parent_id
        string recurrence_rule
        text invitees
    }
    participants {
        int id PK
        int meeting_id FK
        int user_id FK
        string display_name
        string role
        datetime joined_at
        datetime left_at
        string admission
        string passcode_hash
    }
    meeting_removals {
        int id PK
        int meeting_id FK
        int user_id FK
        datetime removed_at
    }
    meeting_notes {
        int id PK
        int meeting_id FK
        int user_id FK
        text content
        text transcript
        datetime updated_at
    }
    meeting_feedback {
        int id PK
        int meeting_id FK
        int user_id FK
        string rating
        text comment
        datetime created_at
    }
    meeting_chat_messages {
        int id PK
        int meeting_id FK
        int user_id FK
        string display_name
        text text
        string audience
        datetime sent_at
    }
    meeting_whiteboards {
        int id PK
        int meeting_id FK
        int group_no
        text strokes_json
        datetime updated_at
    }
    contacts {
        int id PK
        int user_id FK
        string name
        string email
        int starred
        datetime created_at
    }
    chat_conversations {
        int id PK
        int user_id FK
        string peer_name
        string peer_email
        datetime created_at
    }
    chat_messages {
        int id PK
        int conversation_id FK
        string sender
        text text
        datetime created_at
    }
    booking_pages {
        int id PK
        int user_id FK
        string name
        string slug
        int duration_minutes
        string kind
        int active
        datetime created_at
    }
    availability_polls {
        int id PK
        int user_id FK
        string name
        string slug
        int duration_minutes
        string timezone
        text slots_json
        datetime created_at
    }
    poll_responses {
        int id PK
        int poll_id FK
        string responder_name
        string chosen_slot
        datetime created_at
    }
    turn_usage_monthly {
        int id PK
        string month
        bigint relay_bytes
        datetime updated_at
    }
```

Design notes:

- `meeting_code` (11 digits, unique) is the public ID used in links; the
  integer `id` never leaves the API.
- `participants` is the join table between `users` and `meetings` and keeps
  history: a row per visit, `left_at` is NULL while someone is in the room,
  and `admission` tracks the waiting room. Guests joining from an invite
  link get a lightweight guest `users` row, so every participant has a user.
- `meetings.passcode` is the meeting's shared secret, shown to the host
  only, so it is stored as text; account passwords are bcrypt hashes.
  Invite-link `pwd` tokens and the numeric passcode are derived from it
  with HMAC and are never stored. `last_started_at` drives the 30-day
  restart window; `deleted_at` is the host's soft delete.
- `meeting_removals` persists host removals; removing someone also
  rotates the passcode, so invite links they already hold stop working.
  Restarting a scheduled meeting starts a clean session (stale
  participant rows closed, prior removals cleared).
- `users.settings_json` holds the allowlisted Settings values.
  `meeting_whiteboards` stores strokes per meeting and breakout group,
  `meeting_chat_messages` stores chat when the host enables auto-saving,
  and `turn_usage_monthly` aggregates the relay-usage estimate.
- Recurring meetings are separate rows linked by `recurrence_parent_id`, so
  each occurrence can be started, edited or cancelled on its own.
- `meeting_notes` is unique per (meeting, user). CHECK constraints guard the
  enum-like columns (`type`, `status`, `role`, `admission`, `rating`).
- Workplace tables (`contacts`, `chat_conversations`, `chat_messages`,
  `booking_pages`, `availability_polls`, `poll_responses`) each belong to a
  user and cascade with it. SQLite runs
with `PRAGMA foreign_keys=ON` and WAL journaling.

Upcoming = meetings the user hosts that are live or still startable
(scheduled, including past-due ones not yet expired). Previous =
meetings the user hosted that have ended or expired, plus meetings they
joined; host-deleted meetings disappear from the host's lists only.

### API summary

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET/HEAD | `/api/health` | Health and database check (used by the keep-alive ping) |
| POST | `/api/auth/signup` | Create account, start session |
| POST | `/api/auth/login` | Log in |
| POST | `/api/auth/demo` | Log in as the seeded demo user |
| POST | `/api/auth/logout` | Clear the session cookie |
| GET | `/api/auth/me` | Current user |
| POST | `/api/meetings/instant` | Create an instant meeting |
| POST | `/api/meetings/schedule` | Schedule a meeting |
| GET | `/api/meetings/upcoming` | Upcoming meetings for the current user |
| PATCH | `/api/meetings/{code}` | Update supported meeting settings |
| DELETE | `/api/meetings/{code}` | Cancel a scheduled meeting |
| GET | `/api/meetings/recent` | Recent meetings for the current user |
| GET | `/api/meetings/{code}` | Look up a meeting by code |
| GET | `/api/meetings/{code}/invite` | Public lookup for the join page (title, host, whether a passcode is needed) |
| POST | `/api/meetings/{code}/join` | Join with a display name and a passcode or invite `pwd` token |
| POST | `/api/meetings/{code}/invite-join` | Create a guest session and join by invite (passcode or `pwd`) |
| POST | `/api/meetings/{code}/leave` | Leave the current participant session |
| POST | `/api/meetings/{code}/end` | Host-only end for all participants |
| GET | `/api/meetings/{code}/participants` | Active participants |
| GET/PUT | `/api/meetings/{code}/notes` | Read or save my notes and transcript |
| GET | `/api/meetings/notes` | All my saved meeting notes |
| POST | `/api/meetings/{code}/feedback` | Post-meeting rating |
| GET | `/api/rtc/ice-servers` | STUN plus short-lived TURN credentials for WebRTC |
| GET | `/api/rtc/usage` | Monthly TURN relay usage estimate |
| GET/PUT | `/api/users/me/settings` | Read or update account settings (allowlisted keys) |
| GET | `/api/users/me/data-summary` | Counts of my meetings, notes and contacts |
| GET | `/api/users/me/export` | Download my data as JSON |
| DELETE | `/api/users/me/notes` | Delete all my meeting notes |
| GET | `/api/meetings/whiteboards` | Whiteboards from meetings I belong to |
| GET | `/api/meetings/{code}/whiteboard` | Read a meeting's whiteboard strokes |
| GET | `/api/meetings/{code}/chat-history` | Saved chat for members (when auto-saving is on) |
| GET/POST | `/api/scheduler/booking-pages` | Manage local booking pages |
| POST | `/api/scheduler/booking-pages/{slug}/book` | Create a public booking |
| GET/POST | `/api/scheduler/polls` | Manage availability polls and responses |
| GET/POST | `/api/workspace/contacts` | Manage account contacts |
| GET/POST | `/api/workspace/chats` | Persist conversations |
| POST | `/api/workspace/chats/{id}/messages` | Persist a chat message |
| WS | `/api/ws/meetings/{code}` | Authenticated signaling, presence, chat, host controls |

## Local setup

You need Node.js 18+ and Python 3.11+.

### Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # optional; defaults work locally
uvicorn app.main:app --reload --port 8000
```

The API is at `http://localhost:8000`, with interactive docs at
`http://localhost:8000/docs`. Tables and seed data are created on startup.

### Frontend

```bash
cd frontend
npm install
cp .env.example .env.local       # optional; defaults to localhost:8000
npm run dev
```

Open `http://localhost:3000` for the landing page, then sign in or create
an account. The login page also offers an explicit demo account action.

### Tests

Backend (153 tests: auth, meetings and lifecycle, signaling, hand
queue and feedback, breakouts, reconnect grace, idle auto-end,
settings and room policies, scheduler, workspace and security
regressions — every security fix has a test that replays the exploit
it closes):

```bash
cd backend
.venv/bin/python -m pytest -q     # or: pytest -q with the venv active
```

Frontend typecheck, lint, unit tests and production build:

```bash
cd frontend
npx tsc --noEmit
npm run lint
npm run test:unit    # adaptive-bitrate ladder decisions (vitest)
npm run build
```

Browser end-to-end specs (Playwright, fake camera/microphone). Start
the backend and frontend first, then:

```bash
cd frontend
npx playwright install chromium   # once
npm run test:e2e
```

The specs cover the landing page, demo sign-in, dashboard actions,
scheduling, joining by ID and by invite link, a two-browser meeting
with chat, waiting-room admission, exit screens, the hand queue,
breakout invitations, settings persistence, the device test page, a
link audit (every navigation link resolves; out-of-scope items are
dimmed and inactive), and a responsive audit asserting no horizontal
overflow on any route at six viewport widths. Set `E2E_BASE_URL` to
test a deployed frontend.

## Environment variables

Backend (`backend/.env`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///./zoom_clone.db` | SQLAlchemy database URL |
| `JWT_SECRET` | dev placeholder | Signing secret; must be a random value of at least 32 characters — the server refuses to start with a known or short secret in every environment |
| `APP_ENV` | `development` | Set to `production` in deployment (disables API docs and demo seeding) |
| `TRUSTED_PROXY_COUNT` | `0` | Number of proxies that append to `X-Forwarded-For` (Railway: `1`). Rate limiting only trusts the forwarded address when this is set; `0` ignores the header entirely |
| `FRONTEND_ORIGINS` | `http://localhost:3000` | Comma-separated CORS origins allowed to send cookies |
| `COOKIE_SAMESITE` | `lax` | `lax` locally, `none` for cross-site production |
| `COOKIE_SECURE` | `false` | `true` in production (HTTPS only cookie) |
| `LIVEKIT_URL` | unset | SFU WebSocket URL, e.g. `wss://your-project.livekit.cloud` (LiveKit Cloud) or `ws://localhost:7880` (self-hosted). Unset = mesh fallback |
| `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | unset | SFU API credentials used to mint participant tokens and call RoomService |
| `CLOUDFLARE_TURN_KEY_ID` / `CLOUDFLARE_TURN_API_TOKEN` | unset | TURN relay via Cloudflare Realtime (free tier) |
| `METERED_TURN_DOMAIN` / `METERED_TURN_API_KEY` | unset | TURN relay via Metered.ca (e.g. `yourapp.metered.live`); includes TURN over TLS on port 443 for restrictive networks |
| `TURN_URLS` + `TURN_SECRET` | unset | Your own coturn with `use-auth-secret` (time-limited REST credentials) |
| `TURN_URLS` + `TURN_USERNAME` + `TURN_CREDENTIAL` | unset | Any TURN server with fixed credentials |
| `TURN_ALLOWANCE_GB` | `1000` | Monthly relay allowance the usage estimate is compared against |
| `WS_PING_SECONDS` / `WS_SILENCE_SECONDS` | `25` / `90` | Heartbeat interval; a peer silent longer than this is treated as dropped |
| `RECONNECT_GRACE_SECONDS` | `120` | How long a dropped participant may rejoin a locked meeting |
| `IDLE_WARN_SECONDS` / `IDLE_COUNTDOWN_SECONDS` | `3300` / `300` | Inactivity auto-end: idle time before the countdown, then the countdown itself |
| `SINGLE_PARTICIPANT_SECONDS` / `SINGLE_WARN_SECONDS` | `2400` / `300` | Auto-end when one person remains after others left, and its warning lead time |
| `MAX_MEETING_SECONDS` / `MAX_WARN_SECONDS` | `108000` / `600` | Hard meeting length cap (30h) and its warning lead time |
| `BREAKOUT_CLOSE_SECONDS` | `60` | Breakout closing countdown before everyone returns to the main room |

Frontend (`frontend/.env.local`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Backend base URL, no trailing slash |
| `NEXT_PUBLIC_LIVEKIT_URL` | unset | Same SFU URL as the backend's `LIVEKIT_URL`; setting it switches the meeting room to the SFU engine (with mesh fallback if the SFU is unreachable) |
| `NEXT_PUBLIC_TURN_SERVERS` | unset | Optional extra `RTCIceServer` JSON array; prefer the backend TURN variables, which mint short-lived credentials |

## Demo login and seed data

- New visitors are signed in automatically, but each visitor gets their
  own throwaway demo account (`demo+<random>@zoomclone.app`) with its
  own meetings, notes and contacts. Visitors cannot see or change each
  other's data, and signing out everywhere only affects their own
  demo account.
- In development, an empty database is also seeded with Priya Sharma
  (`priya@example.com` / `Priya@1234`) and Arjun Mehta
  (`arjun@example.com` / `Arjun@1234`) so multi-user flows can be
  tried locally. Production never seeds accounts with known passwords.
- Seed data is inserted only when the `users` table is empty, so restarts
  never duplicate it. Delete `backend/zoom_clone.db` to reset locally.

## Deployment

Frontend on Vercel, backend on Railway. Deploy the backend first so you
have its URL for the frontend config.

### Backend on Railway

1. Create a Railway project from the GitHub repository.
2. Set the service **Root Directory** to `backend`.
3. Railway detects Python from `requirements.txt`; the start command comes
   from `backend/Procfile`:
   `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
4. Add environment variables:
   - `APP_ENV=production` — enables production startup checks
   - `JWT_SECRET` — a long random string (at least 32 characters)
   - `TRUSTED_PROXY_COUNT=1` — Railway's edge appends to
     `X-Forwarded-For`; this makes rate limiting use the real client
     address without trusting client-supplied headers
   - `FRONTEND_ORIGINS` — your Vercel URL, e.g. `https://your-app.vercel.app`
     (add a second origin after a comma if you also use a custom domain)
   - `COOKIE_SAMESITE=none`
   - `COOKIE_SECURE=true`
   - `DATABASE_URL=sqlite:////data/zoom_clone.db` — after attaching a Railway volume mounted at `/data`
5. Generate a public domain for the service and note the URL, e.g.
   `https://your-backend.up.railway.app`. Check
   `https://your-backend.up.railway.app/api/health` returns `{"status":"ok"}`.

#### Media server (SFU): LiveKit Cloud or self-hosted

Meetings run on a LiveKit SFU when it is configured. Two supported
ways to run one:

- **LiveKit Cloud (managed, free Build plan available):** create a
  project at livekit.io, then set on Railway `LIVEKIT_URL` to the
  project's `wss://<project>.livekit.cloud` URL plus `LIVEKIT_API_KEY`
  and `LIVEKIT_API_SECRET` from the project settings, and on Vercel
  `NEXT_PUBLIC_LIVEKIT_URL` to the same URL. LiveKit Cloud includes
  its own TURN service for restrictive networks.
- **Self-hosted:** run `docker compose up -d` in the repository root
  (see `docker-compose.yml` and `livekit.yaml`). Replace the example
  API key/secret in `livekit.yaml` with your own pair, expose ports
  7880 (signaling), 7881 (ICE/TCP), 50000–50100/udp (ICE) and
  3478/udp (embedded TURN), then set the same four environment
  variables with your server's URL.

With no SFU configured, meetings use the peer-to-peer mesh fallback
and show a "Connected via direct mode" notice; small meetings keep
working, but larger ones and restrictive networks need the SFU.

#### TURN relay (needed for calls across different networks)

Chat and presence travel over the WebSocket, but audio, video and screen
share need a media path. Two laptops on home Wi-Fi usually connect
directly; a phone on mobile data, a college or office network, or two
people behind strict NAT do not, and without a relay they join the
meeting, see each other in Participants, and get no audio or video. The
backend hands each browser short-lived TURN credentials from
`GET /api/rtc/ice-servers`, combining **every** configured provider
into one list (a provider outage falls through to the rest; URLs on
port 53 are dropped because browsers refuse them). Set any of these
on Railway:

- **Metered.ca:** create a TURN app, then set `METERED_TURN_DOMAIN`
  (e.g. `yourapp.metered.live`) and `METERED_TURN_API_KEY`. Metered
  offers TURN over TLS on port 443, which passes networks that block
  UDP and non-standard ports.
- **Cloudflare Realtime:** Cloudflare dashboard > Realtime >
  TURN Server > Create. Set `CLOUDFLARE_TURN_KEY_ID` (the Turn Token ID)
  and `CLOUDFLARE_TURN_API_TOKEN` (the API token).
- **Your own coturn:** set `TURN_URLS` with `TURN_SECRET`
  (time-limited REST credentials) or fixed `TURN_USERNAME` /
  `TURN_CREDENTIAL`.

With no provider set, calls fall back to STUN only, and a tile shows
"Can't connect audio and video" when the networks need a relay.
Networks that intercept TLS or block WebRTC entirely can still
prevent media; no relay configuration can fix those.

`backend/railway.json` sets the start command, the `/api/health`
health check and the restart policy, so Railway needs no extra build
settings.

#### Keeping SQLite on Railway

1. In the backend service, open **Settings > Volumes** (or right-click the
   service > Attach volume) and mount a volume at `/data`. The Free plan
   includes one 0.5 GB volume, which is plenty for this app.
2. Set `DATABASE_URL=sqlite:////data/zoom_clone.db` (four slashes: an
   absolute path). The backend creates the folder, tables and seed data on
   first boot, and migrations on later boots are additive and idempotent.
3. Redeploys and restarts keep the data because it lives on the volume, not
   in the container. Keep the service at one replica: SQLite and the
   in-memory meeting rooms belong to a single process.

#### Keeping the service awake

On the Free plan Railway sleeps a service after 5 to 10 minutes without
traffic and wakes it on the next request. Sleeping never loses data (the
database is on the volume); it only adds a cold start of a few seconds.
An open meeting keeps the service awake by itself. To avoid cold starts
for reviewers:

- **cron-job.org (recommended):** create a free job that requests
  `https://your-backend.up.railway.app/api/health` every 5 minutes.
- **GitHub Actions (backup):** `.github/workflows/keep-alive.yml` pings the
  same URL every 5 minutes. Add the repository variable `BACKEND_URL`
  (and optionally `FRONTEND_URL`) under Settings > Secrets and variables >
  Actions > Variables. GitHub runs scheduled jobs on a best-effort basis.

Each ping is a tiny request, but staying awake around the clock uses part
of the Free plan's monthly $5 usage credit; this service needs well under
0.5 GB of RAM.

### Frontend on Vercel

1. Import the GitHub repository into Vercel.
2. Set **Root Directory** to `frontend` (framework preset: Next.js).
3. Add environment variable `NEXT_PUBLIC_API_URL` set to the Railway
   backend URL from above, with no trailing slash.
4. Deploy, then go back to Railway and make sure `FRONTEND_ORIGINS`
   exactly matches the deployed Vercel origin (scheme + host, no path).
5. Open the Vercel URL and sign in (or choose the explicit demo action).

WebSockets need no extra Railway setup: the frontend derives `wss://`
from `NEXT_PUBLIC_API_URL` and passes the session token on the handshake. Keep the backend at one instance, because meeting rooms are
held in that process's memory.

Keep `COOKIE_SAMESITE=none` and `COOKIE_SECURE=true` so the cookie works
where browsers allow it. Where they block cross-site cookies (Safari,
incognito), the frontend sends the same JWT as a Bearer header, so sign-in
still works. `FRONTEND_ORIGINS` must exactly match the deployed frontend
origin, because CORS and the WebSocket origin check use it.

## Assumptions

- A default user is logged in automatically, as the brief specifies. Real
  accounts (signup/login) are the bonus feature; signing out stops the
  automatic default sign-in in that browser.
- "Previous" includes meetings that ended or expired and meetings you
  joined. "Upcoming" shows live meetings and scheduled meetings that can
  still be started, including ones whose planned time has passed.
- Joining requires a display name and either a meeting ID or an invite link.
  Visitors can join as guests.
- Meetings are passcode-protected the way Zoom does it: instant meetings get
  a generated passcode, scheduled meetings use the one chosen in the form.
  Invite links look like `/j/<meeting id>?pwd=<token>`; the `pwd` token is an
  HMAC of the meeting ID and passcode (keyed with `JWT_SECRET`), so people
  who open the link are never asked for the passcode, while people who type
  the meeting ID are. A six-digit numeric passcode (for phone/room systems)
  is derived the same way. Only the host sees the passcode and numeric
  passcode (in the meeting information panel, the "i" next to the
  meeting title); participants see the invite link and their
  participant ID. Hosts can turn off embedding the passcode in invite
  links in Settings.
- A participant the host removes cannot rejoin that meeting session
  (Zoom's default). Removals are stored in the database and the
  passcode rotates on removal, so links shared before the removal stop
  working. Hosts can allow removed participants to rejoin in Settings,
  and restarting a scheduled meeting starts a fresh session.
- Locking a meeting blocks new joins; a participant whose connection
  drops (rather than leaving deliberately) may reconnect within two
  minutes. If the host's connection drops and no host remains, the
  meeting ends after a short grace period.
- A scheduled meeting opens to guests as soon as the host starts it, even
  before its planned time; with "join before host" it is open any time.
- The host can leave while keeping the meeting active, or explicitly end it
  for all participants. Participants leaving only records their own `left_at`.
- In-meeting chat is broadcast live over the WebSocket. It is persisted
  only when the host enables "Auto-saving chats" in Settings; otherwise
  it disappears when the meeting ends.
- Calls are native WebRTC meetings hosted by this application, not calls
  routed through Zoom services. Media is a peer-to-peer mesh using STUN,
  plus a TURN relay when one is configured (see Deployment), whose
  credentials the backend mints per user with a short lifetime. Each
  participant uploads once per peer, so large meetings would need an SFU.
  A failed connection is retried with an ICE restart before the tile
  reports it.
- The whiteboard is shared like a screen, but only the host opens it
  for everyone (participants can be allowed to start one in Host
  tools). Participants view it and draw only when the host allows it
  (Host tools > Draw on shared whiteboards), as in Zoom. Boards persist
  with the meeting.
- Only the meeting's own host makes or withdraws co-hosts. Co-hosts get the
  in-meeting host controls (including the waiting room) but cannot mute,
  remove or demote the host, or end the meeting for everyone.
- Mute-all signals each client to mute its microphone and updates the UI.
  A modified client could unmute itself; hard enforcement would require
  media to flow through a server (SFU) that can drop the audio.
- To test real video, start a meeting in one browser and open its invite link
  in a separate browser or incognito window. Allow camera and microphone in
  both windows, then check video, chat, mute-all, and removal.


### Current integration boundaries

- Meeting invites are local join URLs that users can copy and share. The app
  does not send email invitations because SMTP is not configured.
- Calendar entries are local scheduled meetings. Google, Microsoft, and Apple
  calendar sync requires provider OAuth credentials and is not enabled.
- Links stay inside the clone: marketing and portal entries that have
  a local page navigate to it, and products outside this clone's scope
  (Recordings, Clips, Canvas, billing and similar) are shown dimmed and
  inactive rather than sending reviewers to external sites.
- The in-memory rate limiter and WebRTC room registry require one backend
  process. Horizontal scaling needs shared rate-limit and signaling state.
- Captions use the browser's Web Speech API, which Chrome and Edge
  provide; in other browsers the captions button is disabled with a note.
- The Zoom AI panel is an extractive summary computed in the browser from
  captions and chat, not a hosted language model.
- Google/Apple/Microsoft/Facebook sign-in buttons need provider OAuth
  credentials and stay disabled; email sign-in is fully working.
