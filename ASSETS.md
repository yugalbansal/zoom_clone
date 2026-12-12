# Assessment assets

Files live under `frontend/public`, the existing Next.js public root. These assets are reference material. The assessment did not wire them into application routes.

## Brand downloads

| File | Provenance | Result |
|---|---|---|
| [zoom-wordmark.svg](frontend/public/brand/zoom-wordmark.svg) | [Wikimedia description](https://commons.wikimedia.org/wiki/File:Zoom_Communications_Logo.svg) · [original SVG](https://upload.wikimedia.org/wikipedia/commons/7/7b/Zoom_Communications_Logo.svg) | Fetched and parsed as SVG |
| [favicon.svg](frontend/public/brand/favicon.svg) | [theSVG listing](https://thesvg.org/icon/zoom) · [SVG binary](https://thesvg.org/icons/zoom/default.svg) | Fetched and parsed as SVG |

Initial in-sandbox requests could not resolve external hosts. Direct downloads succeeded through the approved network command. The favicon and wordmark are the original binaries from the URLs above.

## Interface icons

[Icon directory](frontend/public/icons) contains 40 original outline SVGs. Each has a 24 × 24 viewBox, no fill, currentColor stroke at 1.7 units, and round caps and joins. The SVGs are centered on the grid and use rounded strokes consistent across the set. Their geometry is an original approximation of the Zoom icon family. Validation parsed all 40 files and checked nonempty silhouettes when rasterized at both 20 and 22 px. Use inline SVG when inheriting a surrounding CSS color.

- Room and tools: mic, mic-off, cam, cam-off, chat, participants, share, record, reactions, more, end, mute-all, breakout, layout, fullscreen, pin, raise-hand, whiteboard, poll, apps, record-pause.
- Navigation and actions: home, meetings, contacts, settings, search, clock, plus, calendar, screen, lock, shield, check, chevron-down, chevron-right, close, copy, link, trash, refresh.

## Screen captures

Captures are PNGs at 1440 × 1000 CSS px and device scale factor 1. The count is the number of distinct tokens explicitly named in each screen section of [SPEC.md](SPEC.md). Shared state rules are factored out.

| Screen | Asset used | Token count | Fetch or capture outcome |
|---|---|---:|---|
| 01 Home dashboard | home, meetings, contacts, settings, search, clock, plus, calendar | 7 | Web App opened the signed-out launcher. Authenticated Home unavailable. |
| 02 Join a Meeting modal | [02-join-meeting-modal.png](frontend/public/reference/02-join-meeting-modal.png) | 14 | Captured via the public Web App. The name and checkboxes are assessment additions. |
| 03 Schedule a Meeting modal | calendar, clock, close | 6 | Authenticated scheduling UI unavailable. |
| 04 Meeting room, host | mic, mic-off, cam, cam-off, participants, chat, share, shield, more, end | 3 | Active host session unavailable. |
| 05 Meeting room, participant | mic, mic-off, cam, cam-off, participants, chat, reactions, raise-hand, end | 3 | Active participant session unavailable. |
| 06 Share Screen picker | share, screen | 2 | Native browser capture picker requires an active share request. |
| 07 Waiting room | clock, lock | 3 | Meeting with a host-managed waiting room unavailable. |
| 08 Pre-join preview | mic, mic-off, cam, cam-off, chevron-down | 4 | Browser route from the non-live invite rendered no preview. Valid meeting required. |
| 09 Upcoming / Previous | meetings, calendar, clock | 3 | Portal Meetings redirected to sign-in. |
| 10 Meeting settings | settings, mic, cam, record | 4 | Active meeting settings unavailable. |
| 11 Meeting ended / left | end, refresh, home | 4 | Active meeting required to capture termination flow. |
| 12 Profile and settings | settings, lock | 4 | Portal Profile redirected to sign-in. |
| 13 Invite link landing | [13-invite-link-landing.png](frontend/public/reference/13-invite-link-landing.png) | 16 | Captured public launcher using a non-live meeting ID. |
| 14 404 | [14-404.png](frontend/public/reference/14-404.png) | 11 | Captured Zoom’s intended missing-page response. |
