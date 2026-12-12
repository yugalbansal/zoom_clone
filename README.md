# Zoom interface assessment

A Zoom interface reproduction built as a full-stack assessment:
dashboard, instant meetings, join by meeting ID or invite link, scheduled
meetings, and an in-meeting room with real multi-user WebRTC video.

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
  shows the invite link (copy button), meeting ID, host, passcode, numeric
  passcode and participant ID. Participants > Invite (or More > Invite)
  opens a dialog with Copy Invite Link and Copy Invitation.
- **Joining screen** — "Joining Meeting…" is shown until the meeting socket
  is connected, then the room opens with the top bar and toolbar docked
  around the video stage.
- **Schedule meeting** — title, description, date/time picker and duration;
  saved to the database and shown under Upcoming with a copyable invite link.
- **Meeting room** — participant grid with real peer-to-peer WebRTC video
  (mesh topology, public STUN), bottom toolbar (mute, video, participants,
  chat, share screen, leave), local camera via `getUserMedia` with a
  graceful fallback when permission is denied, and screen sharing sent to
  peers by swapping the outgoing video track.
- **Reactions** — the reaction pops up on the sender's video tile for
  everyone, as in Zoom.
- **Waiting room alerts** — hosts and co-hosts get a "has entered the
  waiting room" pop-up with Admit and a chime, and a badge on Participants.
- **Live presence and chat** — one authenticated WebSocket per participant carries
  signaling (offer/answer/ICE), join/leave presence, media state, host
  admission and lock controls, raise-hand events, reactions, and in-meeting
  chat. Meeting chat is live only; Workplace conversations persist in SQLite.
- **Host controls** — host-only actions are authorized by the server. The host
  can mute everyone or one person, remove people (a removed person cannot
  rejoin), manage waiting-room admission, lock the meeting, and enable or
  disable chat. Changes show instantly for the host and live for everyone. Raise hand and reactions broadcast to
  admitted participants. “Leave Meeting”
  exits only the current participant; “End Meeting for All” is a separate,
  host-only action that closes the room and returns to Home.
- **Authentication** — signup/login with email and password (bcrypt),
  JWT session (httpOnly cookie plus the same token as a Bearer header for
  browsers that block cross-site cookies), logout, and revoke-all-sessions.
  As the brief asks, a default user is signed in automatically; after an
  explicit sign-out the login page is shown instead. Account data is scoped
  to the signed-in user.
- **Live captions** — More > Show Captions transcribes each person's own
  microphone with the browser speech API (Chrome/Edge) and shares the text
  with the room over the socket.
- **Whiteboard** — More > Whiteboards opens a shared canvas (pen colours,
  eraser, host clear, save as PNG). Strokes are kept per room in memory so
  late joiners see the same board.
- **Breakout rooms** — the host creates rooms, assigns people (automatic or
  manual), opens/closes them, joins any room and broadcasts a message. Media
  and chat are scoped per room.
- **Participant permissions** — unmute self, start video, rename self,
  screen share (one or many sharers), whiteboard, captions, My Notes and AI
  features, enforced on the server. Per-person menu: mute, ask to start
  video, rename, make co-host, remove.
- **My Notes** — personal notes per meeting, autosaved to SQLite with the
  caption transcript, shown again on the meeting's details page.
- **Zoom AI panel** — an on-device extractive summary, next steps and the
  questions asked, built from captions and chat (no external AI service).
- **Add to calendar** — Google Calendar link and `.ics` download for
  scheduled meetings.
- **Test Audio and Video** (`/test`) and **Support** (`/support`) pages.
- **Post-meeting feedback** — ticking "Give feedback" when ending shows a
  thumbs up/down prompt that is stored in the database.
- **Seed data** — realistic sample users and meetings, inserted on backend
  startup only when the database is empty.
- **Responsive** — desktop first, with tablet and mobile layouts.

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
                      /j/[code] (invite links), /meeting/[code]
  src/components/     Navbar, modals, meeting cards, meeting-room and
                      landing-page pieces
  src/lib/            api.ts (all network calls), use-webrtc.ts
                      (mesh + signaling hook), auth-context.tsx,
                      types.ts, format.ts
backend/
  app/routers/        HTTP layer: auth, meetings; WebSocket: signaling
  app/services/       Business logic: auth rules, meeting rules
  app/models/         SQLAlchemy models: User, Meeting, Participant
  app/schemas/        Pydantic request/response models
  app/db/             Engine/session setup and seed data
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
- **Signaling is a relay, media is peer-to-peer.** Browsers connect in a
  mesh: one `RTCPeerConnection` per pair of participants. The backend
  WebSocket (`/api/ws/meetings/{code}`) only relays offer/answer/ICE
  messages to the addressed peer and broadcasts presence, chat and host
  actions. Peers already in the room offer to newcomers, which avoids
  offer glare. Rooms live in backend memory, so run a single backend
  instance; scaling out would need a shared pub/sub such as Redis.
- **Seed-if-empty on startup.** Hosted SQLite may be wiped on redeploy, so
  the backend creates tables and seeds sample data whenever it starts
  against an empty database.

### Database schema

![Database schema: users, meetings, participants, notes, feedback and Workplace tables](docs/database-schema.png)

The same diagram as Mermaid source (GitHub renders it; the image above is
the fallback for viewers that do not):

<details>
<summary>Mermaid ER diagram</summary>

```mermaid
erDiagram
    users ||--o{ meetings : hosts
    users ||--o{ participants : "joins as"
    meetings ||--o{ participants : has
    meetings ||--o{ meetings : "recurring occurrences"
    meetings ||--o{ meeting_notes : has
    users ||--o{ meeting_notes : writes
    meetings ||--o{ meeting_feedback : receives
    users ||--o{ meeting_feedback : gives
    users ||--o{ contacts : owns
    users ||--o{ chat_conversations : owns
    chat_conversations ||--o{ chat_messages : contains
    users ||--o{ booking_pages : owns
    users ||--o{ availability_polls : owns
    availability_polls ||--o{ poll_responses : collects

    users {
        int id PK
        string name
        string email UK
        string password_hash "bcrypt"
        string phone
        string timezone
        string language
        int token_version "bumped to revoke all sessions"
        string personal_meeting_code UK "11 digits"
        datetime created_at
    }
    meetings {
        int id PK
        string meeting_code UK "11 digits, public ID"
        int host_id FK
        string type "instant or scheduled"
        string title
        text description
        datetime start_time "UTC"
        int duration_minutes
        string status "scheduled, live or ended"
        string passcode "empty when off"
        bool waiting_room_enabled
        bool host_video_on
        bool participant_video_on
        bool chat_enabled
        bool join_anytime "join before host"
        bool mute_on_entry
        bool auto_record
        bool locked
        int recurrence_parent_id FK "first occurrence"
        string recurrence_rule
        text invitees "comma separated emails"
        datetime created_at
    }
    participants {
        int id PK
        int meeting_id FK
        int user_id FK "guest accounts too"
        string display_name
        string role "host or participant"
        string admission "admitted or waiting"
        datetime joined_at
        datetime left_at "null while in meeting"
    }
    meeting_notes {
        int id PK
        int meeting_id FK "unique with user_id"
        int user_id FK
        text content
        text transcript
        datetime updated_at
    }
    meeting_feedback {
        int id PK
        int meeting_id FK
        int user_id FK
        string rating "good or bad"
        text comment
        datetime created_at
    }
    contacts {
        int id PK
        int user_id FK
        string name
        string email
        bool starred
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
        string sender "me or peer"
        text text
        datetime created_at
    }
    booking_pages {
        int id PK
        int user_id FK
        string name
        string slug UK
        int duration_minutes
        string kind
        bool active
        datetime created_at
    }
    availability_polls {
        int id PK
        int user_id FK
        string name
        string slug UK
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
```

</details>

Design notes:

- `meeting_code` (11 digits, unique) is the public ID used in links; the
  integer `id` never leaves the API.
- `participants` is the join table between `users` and `meetings` and keeps
  history: a row per visit, `left_at` is NULL while someone is in the room,
  and `admission` tracks the waiting room. Guests joining from an invite
  link get a lightweight guest `users` row, so every participant has a user.
- `meetings.passcode` is the meeting's shared secret (shown to the host and
  in-meeting, as in Zoom), so it is stored as text; account passwords are
  bcrypt hashes. Invite-link `pwd` tokens and the numeric passcode are
  derived from it with HMAC and are never stored.
- Recurring meetings are separate rows linked by `recurrence_parent_id`, so
  each occurrence can be started, edited or cancelled on its own.
- `meeting_notes` is unique per (meeting, user). CHECK constraints guard the
  enum-like columns (`type`, `status`, `role`, `admission`, `rating`).
- Workplace tables (`contacts`, `chat_conversations`, `chat_messages`,
  `booking_pages`, `availability_polls`, `poll_responses`) each belong to a
  user and cascade with it. SQLite runs
with `PRAGMA foreign_keys=ON` and WAL journaling.

Upcoming = scheduled meetings in the future hosted by the current user.
Recent = meetings the user hosted that have ended, plus meetings they joined.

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

Backend (96 tests: auth, meetings, signaling, scheduler, workspace and
security regressions — every security fix has a test that replays the
exploit it closes):

```bash
cd backend
.venv/bin/python -m pytest -q     # or: pytest -q with the venv active
```

Frontend typecheck, lint and production build:

```bash
cd frontend
npx tsc --noEmit
npm run lint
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
scheduling, joining by ID and by invite link, and a two-browser
meeting with chat. Set `E2E_BASE_URL` to test a deployed frontend.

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
| `CLOUDFLARE_TURN_KEY_ID` / `CLOUDFLARE_TURN_API_TOKEN` | unset | TURN relay via Cloudflare Realtime (recommended, free tier) |
| `METERED_TURN_DOMAIN` / `METERED_TURN_API_KEY` | unset | TURN relay via Metered.ca instead (e.g. `yourapp.metered.live`) |
| `TURN_URLS` + `TURN_SECRET` | unset | Your own coturn with `use-auth-secret` (time-limited REST credentials) |
| `TURN_URLS` + `TURN_USERNAME` + `TURN_CREDENTIAL` | unset | Any TURN server with fixed credentials |

Frontend (`frontend/.env.local`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Backend base URL, no trailing slash |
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

#### TURN relay (needed for calls across different networks)

Chat and presence travel over the WebSocket, but audio, video and screen
share go browser to browser. Two laptops on home Wi-Fi usually connect
directly; a phone on mobile data, a college or office network, or two
people behind strict NAT do not, and without a relay they join the
meeting, see each other in Participants, and get no audio or video. The
backend hands each browser short-lived TURN credentials from
`GET /api/rtc/ice-servers`. Set one provider on Railway:

- **Cloudflare Realtime (free tier):** Cloudflare dashboard > Realtime >
  TURN Server > Create. Set `CLOUDFLARE_TURN_KEY_ID` (the Turn Token ID)
  and `CLOUDFLARE_TURN_API_TOKEN` (the API token).
- **Metered.ca (free tier):** create a TURN app, then set
  `METERED_TURN_DOMAIN` (e.g. `yourapp.metered.live`) and
  `METERED_TURN_API_KEY`.

With no provider set, calls fall back to STUN only, and a tile shows
"Can't connect audio and video" when the networks need a relay.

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
- "Recent" includes meetings that ended, meetings you joined, and scheduled
  meetings you can still start after their planned time. "Upcoming" shows
  future scheduled meetings.
- Joining requires a display name and either a meeting ID or an invite link.
  Visitors can join as guests.
- Meetings are passcode-protected the way Zoom does it: instant meetings get
  a generated passcode, scheduled meetings use the one chosen in the form.
  Invite links look like `/j/<meeting id>?pwd=<token>`; the `pwd` token is an
  HMAC of the meeting ID and passcode (keyed with `JWT_SECRET`), so people
  who open the link are never asked for the passcode, while people who type
  the meeting ID are. A six-digit numeric passcode (for phone/room systems)
  is derived the same way. The host and admitted participants see the
  passcode, numeric passcode, invite link and their participant ID in the
  meeting information panel (the "i" next to the meeting title).
- A participant the host removes cannot rejoin that meeting (Zoom's default).
  The removed list is kept in the signaling process memory.
- A scheduled meeting opens to guests as soon as the host starts it, even
  before its planned time; with "join before host" it is open any time.
- The host can leave while keeping the meeting active, or explicitly end it
  for all participants. Participants leaving only records their own `left_at`.
- In-meeting chat is broadcast live over the WebSocket but not persisted;
  it disappears when the meeting ends.
- Calls are native WebRTC meetings hosted by this application, not calls
  routed through Zoom services. Media is a peer-to-peer mesh using STUN,
  plus a TURN relay when one is configured (see Deployment), whose
  credentials the backend mints per user with a short lifetime. Each
  participant uploads once per peer, so large meetings would need an SFU.
  A failed connection is retried with an ICE restart before the tile
  reports it.
- The whiteboard is shared like a screen: whoever opens it opens it for
  everyone, and that person or a host closes it for everyone. Participants
  view it and draw only when the host allows it (Host tools > Draw on
  shared whiteboards), as in Zoom.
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
- No link leaves the app for Zoom.com/Zoom.us or Zoom's social accounts:
  marketing links (Pricing, Contact Sales, Products, News) point to local
  pages, and `LocalLink` renders any remaining Zoom destination as disabled.
- The in-memory rate limiter and WebRTC room registry require one backend
  process. Horizontal scaling needs shared rate-limit and signaling state.
- Captions use the browser's Web Speech API, which Chrome and Edge
  provide; in other browsers the captions button is disabled with a note.
- The Zoom AI panel is an extractive summary computed in the browser from
  captions and chat, not a hosted language model.
- Google/Apple/Microsoft/Facebook sign-in buttons need provider OAuth
  credentials and stay disabled; email sign-in is fully working.
