# Implementation checklist

Keep the Zoom-inspired UI intact while controls use real application behavior. Update status from code and verification, not planned intent.

## Decisions
- Default user signed in automatically (assignment requirement); explicit sign-out disables it per browser.
- SQLite with a persistent Railway volume.
- No third-party OAuth without provider credentials.
- Native WebRTC mesh for small meetings; TURN may be configured by environment.
- Never send application controls to Zoom.com or Zoom.us.

## Completed and verified in this pass
- [x] Auth redirects/session handling, logout-all token revocation, production JWT secret guard, password bounds, and auth rate limits.
- [x] Guest invite join and passcode checks; scheduled start restrictions; WebSocket requires an authenticated REST-joined participant.
- [x] Server-authorized host actions: mute, remove, waiting-room admission, meeting lock, chat permission, and end-meeting. Disconnect cleanup, raise-hand, and reactions broadcast.
- [x] Scheduling persistence for supported options, recurrence, edit/cancel, local calendar display, public one-on-one booking pages, and availability polls.
- [x] Profile edits, account-scoped contacts, persistent Workplace conversations/messages.
- [x] Unavailable local product links are disabled; external calendar sync is identified as unconfigured.
- [x] Backend API/WebSocket regression coverage and frontend TypeScript/production build checks.
- [x] README documents local setup, production variables, Railway storage, and infrastructure limits.

## Completed in the feature-completion pass
- [x] Bearer-token fallback for browsers that block cross-site cookies (REST + WebSocket).
- [x] Server-enforced participant permissions, per-participant host menu, co-host, rename.
- [x] My Notes and post-meeting feedback persisted in SQLite (`meeting_notes`, `meeting_feedback`).
- [x] Remote audio kept playing when a participant turns their camera off; microphone always opened so unmute works.
- [x] Perfect-negotiation glare handling, active speaker detection, Speaker View featuring the speaker or sharer.
- [x] Add to calendar (Google link + .ics), Test Audio and Video page, Support page.
- [x] Railway config (`backend/railway.json`), SQLite volume setup, keep-alive workflow.

## Remaining work / integration requirements
- [ ] Configure SMTP to deliver invitations and booking confirmations; current links are copyable local URLs only.
- [ ] Add calendar-provider OAuth credentials and callback flows before enabling Google/Microsoft/Apple sync.
- [x] Captions (Web Speech API), breakout rooms, shared whiteboard, and an on-device Zoom AI summary.
- [ ] Add a shared store (Redis or equivalent) before multi-instance deployment; current limiter and signaling rooms are in-process.
- [ ] Consider an SFU for larger meetings; mesh is intended for small calls.
- [x] Run local startup/API health verification after the backend test rerun.

## Latest verification
- Backend pytest suite: 49 passed (one upstream Starlette deprecation warning).
- Frontend TypeScript check and optimized production build: passed.
- Backend `/api/health`: returned `{"status":"ok"}`.
- Frontend `/` served HTTP 200 on port 3001 because port 3000 was already occupied.
- `git diff --check`: passed; frontend source contains no Zoom.com or Zoom.us destinations.
