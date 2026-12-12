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
- **Schedule meeting** — title, description, date/time picker and duration;
  saved to the database and shown under Upcoming with a copyable invite link.
- **Meeting room** — participant grid with real peer-to-peer WebRTC video
  (mesh topology, public STUN), bottom toolbar (mute, video, participants,
  chat, share screen, leave), local camera via `getUserMedia` with a
  graceful fallback when permission is denied, and screen sharing sent to
  peers by swapping the outgoing video track.
- **Live presence and chat** — one authenticated WebSocket per participant carries
  signaling (offer/answer/ICE), join/leave presence, media state, host
  admission and lock controls, raise-hand events, reactions, and in-meeting
  chat. Meeting chat is live only; Workplace conversations persist in SQLite.
- **Host controls** — host-only actions are authorized by the server. The host
  can mute participants, remove them, manage waiting-room admission, lock the
  meeting, and enable or disable chat. Raise hand and reactions broadcast to
  admitted participants. “Leave Meeting”
  exits only the current participant; “End Meeting for All” is a separate,
  host-only action that closes the room and returns to Home.
- **Authentication** — signup/login with email and password (bcrypt),
  JWT session in an httpOnly cookie, logout, and revoke-all-sessions.
  Authentication is strict; visitors can choose the explicit demo login.
  Account data is scoped to the signed-in user.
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
                      /meeting/[code]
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

```mermaid
erDiagram
    users ||--o{ meetings : hosts
    users ||--o{ participants : "joins as"
    meetings ||--o{ participants : has

    users {
        int id PK
        string name
        string email UK
        string password_hash
        datetime created_at
    }
    meetings {
        int id PK
        string meeting_code UK
        int host_id FK
        string type "instant | scheduled"
        string title
        string description
        datetime start_time
        int duration_minutes
        string status "scheduled | live | ended"
        datetime created_at
    }
    participants {
        int id PK
        int meeting_id FK
        int user_id FK "nullable for guests"
        string display_name
        string role "host | participant"
        datetime joined_at
        datetime left_at "null while in meeting"
    }
```

Upcoming = scheduled meetings in the future hosted by the current user.
Recent = meetings the user hosted that have ended, plus meetings they joined.

### API summary

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Health check |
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
| POST | `/api/meetings/{code}/join` | Join with a display name and passcode |
| POST | `/api/meetings/{code}/invite-join` | Create a guest session and join by invite |
| POST | `/api/meetings/{code}/leave` | Leave the current participant session |
| POST | `/api/meetings/{code}/end` | Host-only end for all participants |
| GET | `/api/meetings/{code}/participants` | Active participants |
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

```bash
cd backend
.venv/bin/python -m pytest -q     # or: pytest -q with the venv active
```

## Environment variables

Backend (`backend/.env`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///./zoom_clone.db` | SQLAlchemy database URL |
| `JWT_SECRET` | dev placeholder | Signing secret; set a long random value in production |
| `APP_ENV` | `development` | Set to `production` to reject placeholder JWT secrets at startup |
| `FRONTEND_ORIGINS` | `http://localhost:3000` | Comma-separated CORS origins allowed to send cookies |
| `COOKIE_SAMESITE` | `lax` | `lax` locally, `none` for cross-site production |
| `COOKIE_SECURE` | `false` | `true` in production (HTTPS only cookie) |

Frontend (`frontend/.env.local`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Backend base URL, no trailing slash |
| `NEXT_PUBLIC_TURN_SERVERS` | unset | Optional JSON array of `RTCIceServer` objects for TURN; credentials are delivered to every browser, so use provider issued short-lived credentials |

## Demo login and seed data

- Demo account: `demo@zoomclone.app` / `Demo@1234` (available only through the explicit demo login action).
- Also seeded: Priya Sharma (`priya@example.com`) and Arjun Mehta
  (`arjun@example.com`), two upcoming meetings, and recent meetings
  including one the demo user joined but did not host.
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
   - `JWT_SECRET` — a long random string
   - `FRONTEND_ORIGINS` — your Vercel URL, e.g. `https://your-app.vercel.app`
     (add a second origin after a comma if you also use a custom domain)
   - `COOKIE_SAMESITE=none`
   - `COOKIE_SECURE=true`
   - `DATABASE_URL=sqlite:////data/zoom_clone.db` — after attaching a Railway volume mounted at `/data`
5. Generate a public domain for the service and note the URL, e.g.
   `https://your-backend.up.railway.app`. Check
   `https://your-backend.up.railway.app/api/health` returns `{"status":"ok"}`.

SQLite on Railway lives on ephemeral disk unless you attach a volume and
point `DATABASE_URL` at it. Without a volume, data resets on redeploy.

### Frontend on Vercel

1. Import the GitHub repository into Vercel.
2. Set **Root Directory** to `frontend` (framework preset: Next.js).
3. Add environment variable `NEXT_PUBLIC_API_URL` set to the Railway
   backend URL from above, with no trailing slash.
4. Deploy, then go back to Railway and make sure `FRONTEND_ORIGINS`
   exactly matches the deployed Vercel origin (scheme + host, no path).
5. Open the Vercel URL and sign in (or choose the explicit demo action).

WebSockets need no extra Railway setup: the frontend derives `wss://`
from `NEXT_PUBLIC_API_URL`, and the session cookie authenticates the
handshake. Keep the backend at one instance, because meeting rooms are
held in that process's memory.

The cross-site cookie settings matter: if the browser does not retain the
session, check `COOKIE_SAMESITE=none`, `COOKIE_SECURE=true`, and that
`FRONTEND_ORIGINS` exactly matches the deployed frontend origin.

## Assumptions

- Demo access is an explicit login action. The application does not create
  a session automatically.
- "Recent" includes meetings that ended, meetings you joined, and scheduled
  meetings you can still start after their planned time. "Upcoming" shows
  future scheduled meetings.
- Joining requires a display name and either a meeting ID or an invite link.
  Visitors can join as guests. This assessment uses the meeting ID as the
  invitation credential.
- The host can leave while keeping the meeting active, or explicitly end it
  for all participants. Participants leaving only records their own `left_at`.
- In-meeting chat is broadcast live over the WebSocket but not persisted;
  it disappears when the meeting ends.
- Calls are native WebRTC meetings hosted by this application, not calls
  routed through Zoom services. Video is a mesh with public STUN servers. A TURN provider can be
  configured with `NEXT_PUBLIC_TURN_SERVERS`; its JSON is shipped to every
  client, so use time-limited credentials. That
  works well for small meetings on typical home networks, but each
  participant uploads once per peer (so large meetings need an SFU), and
  strict/symmetric NAT or some corporate firewalls may fail to connect
  without TURN.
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
- Zoom.com/Zoom.us destinations are not used for application controls;
  unsupported product destinations render disabled local UI.
- The in-memory rate limiter and WebRTC room registry require one backend
  process. Horizontal scaling needs shared rate-limit and signaling state.
- Captions, breakout rooms, whiteboards, and actual Zoom AI are unavailable;
  those meeting controls are disabled in the local meeting UI.
