# Zoom web assessment UI specification

## Evidence and scope

Desktop baseline: Chromium, 1440 × 1000 CSS px, device scale factor 1, English, 2026-12-12. Boxes are viewport-relative and follow x, y, width, height. **Measured** denotes computed styles or screenshot bounds from the specified reference. **Reused** denotes a measured Zoom value applied to an unavailable region as an assessment baseline. **Open** denotes a target measurement that could not be verified. **Assessment** denotes required copy or behavior unavailable in the public reference. An open value cannot be treated as validated parity.

The Zoom Workplace web app, the authenticated Zoom web portal, the public invite page, and the marketing site have separate surfaces. Zoom’s support material establishes feature order where available. Role, account settings, browser, and feature availability can change the controls. Geometry, labels, and hover states behind sign-in or a live session need a reference from that surface. [Zoom Web App](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0064261) · [Zoom web portal](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0058317)

## Token table

All geometry and paint in this spec refer to tokens. The viewport measurements below are capture-specific, including fractional CSS px. Intrinsic content width and remaining viewport space are layout computations. Keep asset colors in the brand assets and use color tokens with currentColor for interface icons. For future implementation, use variables or typed tokens in JSX. The source of each value is given in the last column.

| Token | Value | Source |
|---|---:|---|
| `surface` | #FFFFFF | join input and invite secondary |
| `ink` | #222325 | join modal and invite secondary |
| `portal-ink` | #232333 | public join input and invite heading |
| `launcher-ink` | #2A2B2D | signed-out launcher |
| `muted-ink` | #6E7680 | signed-out launcher footer |
| `meeting-blue` | #0D6BDE | modal Cancel text, invite app button |
| `portal-blue` | #0B5CFF | public join support and marketing CTA |
| `link-blue` | #0E72ED | invite download link |
| `secondary-surface` | #F1F4F6 | modal Cancel |
| `selected-surface` | #E6F0FF | marketing selected menu and CTA |
| `field-border` | #C1C6CE | modal meeting ID input |
| `outline-border` | #939BA4 | invite secondary |
| `disabled-ink` | #ADB1B8 | modal Join |
| `disabled-surface` | #ADB1B840 | modal Join, 25% alpha |
| `portal-disabled-ink` | #909096 | public join CTA |
| `portal-disabled-surface` | #52528017 | public join CTA, 9% alpha |
| `scrim-composite` | #CCCCCC | modal screenshot over page |
| `marketing-ink` | #00053D | marketing header and secondary title |
| `marketing-display-ink` | #00031F | 404 heading |
| `stroke` | 1.7 SVG units | assessment request |
| `svg-box` | 24 × 24 SVG units | assessment request |
| `icon-rail` | 20 × 20 px | assessment request |
| `icon-control` | 22 × 22 px | assessment request |
| `g8` | 8 px | marketing navigation and public join actions |
| `g16` | 16 px | modal gap between footer buttons |
| `g20` | 20 px | invite action gap |
| `g24` | 24 px | modal title bottom to form label block |
| `g32` | 32 px | modal insets and field-to-footer gap |
| `g46` | 46 px | modal title bottom to input top |
| `g52` | 52 px | invite heading bottom to action top |
| `g75` | 75 px | 404 copy column x |
| `r8` | 8 px | invite actions |
| `r10` | 10 px | signed-out launcher button |
| `r12` | 12 px | modal input and buttons |
| `r20` | 20 px | public join header actions |
| `r32` | 32 px | join modal exterior, screenshot bounds |
| `control32` | 32 px | modal footer buttons |
| `control40` | 40 px | modal ID input |
| `control42` | 42 px | public join header buttons |
| `control46` | 46 px | marketing header buttons |
| `control48` | 48 px | invite action buttons |
| `header64` | 64 px | invite header line and visible divider |
| `utility40` | 40 px | MyHome support and sales row |
| `portal-rail300` | 300 px | MyHome product rail at the supplied 1365 px screenshot width |
| `header78` | 78 px | 404 marketing header |
| `launcher-width` | 240 px | signed-out launcher button width |
| `modal-box` | 496, 381, 448, 238 px | join modal bounds |
| `modal-content` | 384 px | join modal interior |
| `modal-title` | 528, 413, 384, 24 px | join modal title box |
| `modal-input` | 528, 483, 384, 40 px | join modal ID input box |
| `modal-cancel` | 772.7, 555, 70.7, 32 px | join modal Cancel box |
| `modal-join` | 859.4, 555, 52.6, 32 px | join modal Join box |
| `entry-column` | 360 px | public join ID input and action width |
| `invite-column` | 400 px | invite actions |
| `invite-title` | 646, 289, 148, 64 px | invite heading box |
| `invite-app` | 520, 405, 400, 48 px | invite native app action |
| `invite-browser` | 520, 473, 400, 48 px | invite browser action |
| `invite-download` | 819.9, 541, 94.2, 16 px | invite download link |
| `marketing-width` | 1425 px | 404 content width excluding scrollbar |
| `error-title` | 75, 221.7, 650, 60 px | 404 heading box |
| `error-followup` | 451.2, 705.8, 522.6, 52.4 px | 404 product heading box |
| `font-app` | system-ui, SF Pro, Segoe UI, Almaden Sans, Roboto, Ubuntu, Helvetica, Arial | modal heading |
| `font-invite` | Open Sans, Helvetica, Arial, sans-serif | invite |
| `font-marketing` | Inter, Helvetica, Arial, sans-serif | 404 header |
| `font-display` | Newsreader, Georgia, Times New Roman, serif | 404 headings |
| `type-label` | 14 px / 18 px | modal control text |
| `type-body` | 16 px / 20 px | invite button |
| `type-footnote` | 14 px / 24 px | invite download line |
| `type-dialog` | 20 px / 24 px | join modal title |
| `type-section` | 24 px / 40 px | invite title |
| `type-error` | 50 px / 60 px | 404 title |
| `type-marketing-section` | 46 px / 52.44 px | 404 second title |
| `regular` | 400 | modal label, invite secondary |
| `medium` | 500 | invite primary, 404 heading |
| `semibold` | 600 | marketing CTA |
| `bold` | 700 | modal and invite titles |
| `work-bg` | #F1F4F6 | Workplace Home canvas |
| `work-rail` | #F0F3F5 | Workplace navigation rail |
| `work-ink` | #171B26 | Workplace Home primary text |
| `work-muted` | #58616C | Workplace navigation and secondary text |
| `work-line` | #E1E5E9 | Workplace shell separators |
| `work-field` | #F1F3F5 | Workplace search surface |
| `work-orange` | #FF6B24 | New meeting action |
| `work-red` | #E02828 | End meeting for all action |
| `meeting-panel` | #1F1F1F | In-meeting quick panel |
| `meeting-black` | #111111 | In-meeting confirmation panel |
| `room-bg` | #0B0B0B | Meeting room shell |
| `room-topbar` | #080808 | Meeting header and toolbar |
| `room-stage` | #191A1B | Meeting gallery stage |
| `room-panel` | #1C1D1F | Participant and chat panels |
| `room-divider` | #343537 | Dark room panel dividers |
| `room-avatar` | #303033 | Camera-off avatar surface |
| `room-avatar-muted` | #4B5563 | Participant avatar surface |
| `room-copy-muted` | #A8A9AD | Meeting panel secondary copy |
| `room-red` | #FF5964 | Muted/video-off indicators |
| `room-end` | #FF4D5E | End meeting control |
| `room-hover` | #252629 | Meeting control hover |
| `room-blue` | #0E71EB | Meeting control focus |
| `room-panel-button` | #2A2B2D | Participant panel actions |
| `room-panel-hover` | #38393B | Participant panel action hover |
| `room-panel-secondary` | #292A2C | Chat privacy strip |
| `schedule-action` | #0E71EB | Schedule and launch primary actions |
| `schedule-action-hover` | #095FC5 | Schedule and launch primary hover |
| `schedule-field-border` | #B9C0CC | Schedule form fields |
| `schedule-banner-border` | #D8EDE0 | Schedule promotion divider |
| `schedule-banner` | #EFFAF3 | Schedule promotion background |
| `schedule-card-border` | #DFE3E9 | Schedule completion card |
| `schedule-divider` | #E3E5E8 | Schedule form section divider |
| `schedule-warning-border` | #E8A66B | Schedule plan and calendar notices |
| `schedule-warning` | #FFFDFA | Schedule plan and calendar notice background |
| `schedule-quiet` | #F1F4F7 | Booking-link action surface |
| `schedule-action-surface` | #F2F4F7 | Secondary schedule action |
| `schedule-disabled-surface` | #F5F6F7 | Disabled schedule field |
| `schedule-callout` | #F6F7F8 | Date and time callout |
| `schedule-ink-soft` | #525866 | Secondary schedule text |
| `schedule-muted` | #697386 | Schedule helper text |
| `schedule-help` | #77808F | Schedule information icon |
| `schedule-control-muted` | #667085 | Schedule dismiss control |
| `schedule-disabled-ink` | #9298A2 | Disabled schedule field text |
| `invite-outline` | #8D93A5 | Browser join action border |
| `invite-rule` | #EDEDF2 | Invite header divider |
| `invite-hover` | #F7F8FA | Browser join action hover |
| `invite-footer` | #737373 | Invite legal footer |
| `room-header48` | 48 px | Meeting room top bar |
| `room-toolbar54` | 54 px | Meeting control bar |
| `room-toolbar52` | 52 px | Captured Zoom toolbar at 466 px viewport |
| `room-button48` | 48 px | Captured Zoom toolbar button height |
| `room-button86` | 86 px | Captured Zoom More and End button widths |
| `room-media-button90` | 90 px | Captured Zoom audio and video button widths |
| `room-control52` | 52 px | Meeting control button height |
| `room-control68` | 68 px | Meeting control minimum width |
| `room-panel400` | 400 px | Desktop participants and chat panels |
| `room-panel-header48` | 48 px | Meeting side panel title row |
| `room-avatar96` | 96 px | Camera-off avatar square |
| `room-participant-row52` | 52 px | Participant list row minimum height |
| `schedule-row-label150` | 150 px | Desktop schedule form label column |
| `schedule-field36` | 36 px | Schedule topic and select fields |
| `schedule-form-max965` | 965 px | Schedule page form maximum width |
| `launch-header64` | 64 px | Host app/browser chooser header |
| `launch-column400` | 400 px | Host app/browser chooser actions |
| `launch-action48` | 48 px | Host app/browser chooser action height |
| `calendar-line` | #E4E8EC | Calendar grid |

### Shared state rules

- **Default:** text `ink`, page `surface`, outline `field-border`. Primary action `meeting-blue` with `surface` text in the app family. Marketing CTA uses `portal-blue`. Fields use `control40` and `r12` when reusing the measured modal field.
- **Hover:** non-disabled neutral controls use `secondary-surface` as a reused Zoom surface. Exact target hover paint is open unless measured. Keyboard focus uses `meeting-blue` as outline color. Focus line width is open.
- **Active:** selected tabs, rows, and toggles use `selected-surface` and `meeting-blue` as reused values. Press opacity, motion duration, and easing are open.
- **Disabled:** use `disabled-ink` and `disabled-surface` in app actions. Suppress pointer and keyboard activation and retain visible labels. Public join uses the portal disabled pair.
- **Muted and camera-off:** swap to `mic-off.svg` and `cam-off.svg` respectively. Keep the control footprint and replace its accessible action name. Muting never implies camera-off. Camera-off keeps the participant's tile identity and other available media. Live room colors are open. Forms and marketing surfaces without media controls mark these states N/A.
- **Empty and error:** every list below has a named zero-item message. Empty content occupies the list's content region and has no fake rows. Errors replace or annotate the affected region, preserve the user’s input when retrying, and include explanatory text rather than using paint alone. Assessment copy below supplies states not exposed publicly.

## 01. Home dashboards

- **Workplace Home reference:** screenshot supplied by the user, captured at a 1365 × 690 content viewport. Header height is 64 px; navigation rail is 74 px; app canvas uses `work-bg`; shell separators use `work-line`; the rail uses `work-rail`. The content surface has 8 px outer gutters and 12 px corners. Center content is 600 px wide on the desktop capture. Clock uses 38 px semibold text, with 16 px date text. New meeting, Join, and Schedule icons occupy 56 px squares with 20 px corners; primary action is `work-orange`, other actions use `link-blue`. Use `work-ink`, `work-muted`, and `work-field` for labels and input surface. These values are reused at smaller widths where the reference does not expose responsive geometry.
- **Workplace Home routes:** `/wc/home` is the app launch screen and the destination after leaving or ending a meeting. Order: top bar; Home/Chat/Calendar/Contacts/More/Settings rail; clock and date; New meeting, Join, Schedule; Recordings, Summaries, My Notes; calendar connection notice; “Today, {date}”; calendar controls. New meeting menu has “With Video Off”, “With Video On”, “Screen Share Only”.
- **MyHome portal reference:** screenshots supplied by the user, including the 100% browser capture. Login lands on `/dashboard`. The page has the 40 px utility bar; 64 px portal navigation bar; 300 px product rail; main account/plan card; Workplace Pro promotion; Recent activity; right-column Host/Join/Schedule and Personal Meeting ID card; booking links; Meetings card; page footer. Keep profile, meetings, and booking actions local to this application.
- **States and copy:** default app text “Search”, “Upcoming meetings”, “Recent meetings”, “Personal Meeting ID”, “Booking links”. Hover uses the shared secondary surface; active Workplace rail item uses a white rounded tile. Disable meeting actions while submitting and retain visible labels. Muted/camera-off are meeting-entry preferences. Empty: “No Upcoming Meetings”, “No recent meetings”. Error: “Could not load meetings” / “Retry”.

### Workplace app sections shown in supplied references

- **Chat:** keep the app header and rail. A 328 px chat list pane has title, settings, create action, filters, then Apps, Chats & Channels, Starred, and Shared spaces. Empty content is centered with a chat illustration and “Start chatting by clicking or creating a chat in the left sidebar.” New chat opens a local recipient form. Selected chats have a composer.
- **Calendar:** keep the app header and rail. A 280 px mini-calendar pane sits beside the main calendar. The main toolbar has Today, previous/next, month and year, refresh, filter, and view selector. Show a calendar-connection notice with “Connect now”; dismiss closes it. The desktop view presents day columns and hourly rows. Empty cells open Schedule a Meeting.
- **Contacts:** keep the app header and rail. A 340 px list pane contains Search, add contact, “My Contacts”, and Starred. Empty detail view says “View contact info by clicking a contact in the left panel.” Adding a contact opens Name and Email fields. Selecting a contact shows its local details and Message action.
- **Meeting exit:** End opens the bottom-right confirmation with “End Meeting for All”, “Leave Meeting”, “Give feedback”, and “Cancel”. End Meeting for All closes the meeting for all participants and returns the host to Workplace Home (`/wc/home`). Leave Meeting closes only the current participant session and returns that participant to Workplace Home (`/wc/home`).
- **Meeting quick panels:** top controls open Security, My Notes, Zoom AI, layout, and Host tools. Notes exposes transcript and auto-start checkboxes; AI exposes question and summary checkboxes. Host tools expose waiting-room and meeting-lock toggles plus participant actions. These local assessment controls do not claim to connect Zoom services.
- **States and copy:** default “Search”, “Upcoming meetings”, “Recent meetings”, “Personal Room”. Hover and active use shared states on rail and rows. Disable meeting actions while submitting and room controls if room details cannot load. Muted/camera-off N/A. Empty: “No upcoming meetings”, “No recent meetings”, “No meetings match your search”, “Personal room unavailable”. Error: “Could not load your meetings” / “Retry”. [Web App Home](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0064261)

## 02. Join a Meeting modal

- **Measured:** `modal-box` centered with `r32`, `g32` insets and `scrim-composite`; title `modal-title`; ID field `modal-input`, `r12`; footer `modal-cancel` and `modal-join` separated by `g16`. Title `type-dialog` at `bold`; controls `type-label`. Public capture shows the ID field only.
- **Order:** “Join Meeting”; “Meeting ID or Personal Link Name”; then assessment-only “Your name”, “Don’t connect to audio”, “Turn off my video”; “Cancel”, “Join”. Reuse `control40` for the name, `g16` between added groups and `g32` before the footer. Grow the modal height by the added rows. Checkbox box size and resulting total height are open.
- **States:** default empty fields and unchecked options. Hover as shared. Active field uses the shared focus treatment; checked boxes set entry preferences. Disable “Join” for empty or invalid ID/name or in-flight request. Muted/camera-off are pending preferences until admission. Error: “Meeting not found” / “Enter a meeting ID and your name”. No list. [Zoom Workplace](https://app.zoom.us/)

## 03. Schedule a Meeting page

- **Reference:** the three supplied `/meeting/schedule` screenshots. Order: portal header, green Workplace Pro notice, 300 px product rail, “Back to Meetings”, form title, two-column label and field rows, bottom Save and Cancel actions. At the 1365 px screenshot width, the form is capped at 965 px with a 150 px label column. Form controls are 36 px high; topic spans the field column. The notice is dismissed in place.
- **Fields and copy:** “Schedule Meeting”, required “Topic” (initial value “My Meeting”), “Add Description”, “When” with date, hour, minute and AM/PM selectors, “Let your invitee pick a time instead.”, “Duration” with hours and minutes, 40-minute Basic plan notice, “Time Zone”, “Recurring meeting”, “Invitees”, calendar connection notice, “Meeting ID” with automatic and personal ID choices, “Template”, “Whiteboard”, “Docs”, “Security”, “Passcode”, “Waiting Room”, “Encryption”, “Zoom AI”, “Workflow”, “My Notes”, “Meeting chat”, “Video”, “Options”, “Save”, “Cancel”.
- **States and behavior:** date, time, timezone and duration feed the meeting creation request; title and description are stored. Description expands inline. Recurring, passcode, waiting room, encryption, invitee, AI, notes, chat and video controls update their local form state. Disable Save while signed out, invalid, or submitting. On success, show the created meeting ID and copy-invite control. Muted/camera-off N/A. Error: “Choose a meeting duration of at least 5 minutes” / “Could not schedule the meeting”.

## 04. Meeting room, host

- **Reference:** supplied active-host screenshots. Shell is `room-bg`; top bar is 48 px; stage is `room-stage`; bottom toolbar is 54 px. Controls are 52 px high with 68 px minimum width and 8 px gaps. Desktop side panels are 400 px wide with a 48 px title row and `room-panel` background. Camera-off single-person stage centers a 96 px square identity tile. Active video tiles keep 16:9 proportions in gallery mode. Use `g16` inside panels and `icon-control` for control icons.
- **Order and copy:** top bar (meeting information, “Yugal Bansal’s Zoom Meeting”, security, notes, AI, layout, invite); gallery; selected right panel; bottom control bar (“Mute”/“Unmute”, “Video”/“Start Video”, “Participants”, “Chat”, “React”, “Share”, “Host tools”, “More”, “End”). Participant panel shows identity, host/me label, microphone and camera states, row menu, then “Invite”, “Mute All”, and “More”. Chat panel shows group-chat notice, recipients, composer and send.
- **States:** hover reveals tile actions, active control selects its panel, disabled action indicates permission or pending command. Muted: “Unmute”. Camera-off: “Start Video”. Both preserve tile ordering. Empty: “No other participants”, “No messages yet”, “No video feeds”. Error: “Connection lost” / “Reconnect”. [Host controls](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0065164) · [Participants](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0065566)

## 05. Meeting room, participant

- **Reference:** supplied participant room screenshot; reuse host shell, 48 px header, 54 px toolbar, 400 px side panel, `room-stage`, `room-panel`, `icon-control`, `g8` control gaps and `g16` panel insets.
- **Order and copy:** top bar; gallery; selected panel; “Mute”/“Unmute”, “Video”/“Start Video”, “Participants”, “Chat”, “React”, “Share”, “Raise hand”/“Lower hand”, “More”, “Leave”. Reactions tray includes “Raise Hand” / “Lower Hand”. Host-only moderation controls are omitted.
- **States:** hover reveals control label or tile actions, active tray and raised hand stay indicated, disable actions prohibited by the host. Muted: “Unmute”. Camera-off: “Start Video”. Empty: “No other participants”, “No messages yet”, “Reactions unavailable”. Error: “Connection lost” / “Reconnect”. [Web App controls](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0064261) · [Raise-hand shortcut](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0067050)

## 06. Share Screen picker

- **Reference:** native browser UI. Window geometry, spacing, active/hover paint and font are browser/OS values and remain open for the chosen test browser. Zoom-owned launch affordance uses `icon-control` and the room’s `g8` spacing baseline.
- **Order and copy:** Zoom “Share” opens the native picker. Chromium displays source categories such as “Chrome Tab”, “Window”, “Entire Screen”, then the source list, an audio option where supported, and “Cancel” / “Share”. Native wording may vary by Chromium release.
- **States:** default category enumerates sources, hover marks available source, active source is selected, Share is disabled without selection. Muted/camera-off do not modify available sources. Empty: “No sources available” as assessment fallback if Zoom owns the error after picker closure. Error: “Screen sharing was cancelled or blocked”. [Screen sharing](https://support.zoom.com/hc/zt/article?id=zm_kb&sysparm_article=KB0060596)

## 07. Waiting room

- **Reference:** a host-controlled test meeting is required. Reuse `invite-column`, `g20` vertical grouping and `control48` actions for a centered guest region. Actual alignment, art dimensions, background, preview visibility and panel height are open.
- **Order and copy:** meeting identity, waiting message “Please wait for the host to let you in”, optional host message, “Leave”. Host queue, if shown separately: “Waiting Room”, guest rows, “Admit”.
- **States:** default admission pending; hover and active for visible controls; disabled while leaving or after decision. Muted/camera-off preserve entry preferences. Empty host queue: “No participants in the waiting room”. Guest missing host message collapses that region. Error: “Unable to join the meeting”. [Waiting Room](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0058641)

## 08. Pre-join audio/video preview

- **Reference:** no live meeting supplied. Reuse `invite-column`, `g16` group spacing, `control48` primary action and `icon-control` for audio/video. Preview dimensions, meter divisions, thresholds and permission panel layout are open.
- **Order and copy:** meeting title, preview, name where requested, “Microphone” selector and level meter, “Camera” selector, “Join”. If the session prompts for computer audio, “Join with Computer Audio”. Show the meter under the detected microphone selector.
- **States:** hover/active as shared; disable device actions when blocked or missing. Muted: meter at rest and “Unmute”. Camera-off: identity placeholder and “Start Video”. Empty devices: “No microphone found” / “No camera found”. Error: “Allow access to your microphone or camera to use this device”. [Joining](https://support.zoom.com/hc/id/article?id=zm_kb&sysparm_article=KB0060732) · [Audio prompt](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0063407)

## 09. Upcoming / Previous meetings tabs

- **Reference:** the portal requires sign-in. Reuse `control40` as an action footprint, `g16` between filters and `g32` between section regions. Portal nav width, tab underline, row height and column widths are open.
- **Order and copy:** “Meetings”; “Upcoming”, “Previous”; date range; “Schedule a Meeting”; rows with date, time, topic and Meeting ID, then available actions including “Start” and “Edit”.
- **States:** Upcoming is the initial tab; hover and selected use shared states; disable Start/Edit where unauthorized or unavailable. Muted/camera-off N/A. Empty: “No upcoming meetings” / “No previous meetings”. Error: “Could not load meetings” / “Retry”. [Scheduled meetings](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0060655)

## 10. Meeting settings

- **Reference:** in-meeting settings require a session. Reuse `g32` container insets, `g16` between field groups, `control40` selectors and `r12` fields. Settings panel width, virtual background thumbnail geometry, option row heights and tab widths are open.
- **Order and copy:** “Settings”; “Audio”, “Video”, “Background”, “Recording”; then selected panel. Audio: speaker, microphone, levels. Video: camera, preview. Background: option list. Recording: recording preferences and availability.
- **States:** default Audio; hover and selected navigation use shared states; controls without device/permission are disabled. Muted leaves the input meter at rest. Camera-off substitutes the preview identity. Empty: “No audio devices available”, “No camera available”, “No backgrounds available”, “Recording is unavailable”. Error: “Could not apply settings”. [Web App settings](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0059423)

## 11. Meeting ended / left

- **Reference:** valid active session and termination required. Reuse `invite-column`, `g20`, `control48` and `r8` for centered exit actions. Actual vertical origin, secondary action ordering and account-dependent feedback presentation are open.
- **Order and copy:** outcome heading “The meeting has ended” or “You left the meeting”; status sentence if needed; “Return to Home”; “Rejoin” only if still available. These outcome variants are assessment copy.
- **States:** hover and active use shared states. Disable rejoin during retry, hide if meeting ended. Muted/camera-off N/A after leaving. No list. Error: “Could not rejoin the meeting”. [Web App](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0064261)

## 12. Profile and settings page

- **Reference:** authenticated portal page. Reuse `g32` content gutters, `g16` rows, `control40` edits and `r12` fields. Portal rail width, avatar dimensions, list row padding and exact column widths are open.
- **Order and copy:** account navigation (“Profile”, “Settings”); avatar and display name; “Personal Information” with time zone; account email; “Edit”, then “Save” and “Cancel” for editable regions. Select Settings to show the setting groups allowed by the account.
- **States:** default presents current values; hover highlights editable action; active edit reveals fields; disabled account-managed settings retain labels and show lock. Muted/camera-off N/A for account details. Empty: “No settings match your search”. Error: “Could not save your changes”. [Profile and time zone](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0063717) · [User-level settings](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0061300)

## 13. Invite link landing

- **Reference:** supplied host launch screenshot and public invitation launcher. Route `/s/{meetingId}` shows the local browser/app choice after a host creates a meeting. Header `launch-header64`; action column `launch-column400`; actions `launch-action48` with `r8`; `g20` between buttons. Heading “Join meeting”; app choice is primary blue, browser choice white with `invite-outline`. Footer uses `invite-footer`.
- **Order and copy:** “Join meeting”, “Join from Zoom Workplace app”, “Join from browser”, download help with “Download Now”, legal text, footer. Header contains wordmark, support and language.
- **States:** primary `meeting-blue` / `surface`; secondary `surface` / `ink` with `outline-border`. Use shared hover and focus as assessment treatment. Disable repeated launch while pending, then restore. Muted/camera-off N/A before entry. No list. Error after validation: “This meeting is unavailable” and “Try another meeting ID”. [Public launcher capture](frontend/public/reference/13-invite-link-landing.png)

## 14. 404 and shared empty/error behavior

- **Measured:** marketing header `header78`, content width `marketing-width`, left heading box `error-title`, left inset `g75`, secondary section heading box `error-followup`. Header buttons `control46` and `r12`. Main heading `type-error`, lower heading `type-marketing-section`, both `font-display` and `medium`. Photo box, body-link line metrics and smaller breakpoint values are open.
- **Order and copy:** marketing navigation; “Uh-Oh!”; recovery message and “homepage” link; join/download/blog/demo links; “Sign up free” and “View pricing”; neighboring photo; “See what Zoom has to offer”, product link, product list and footer. Assessment recovery body: “We couldn’t find that page.”
- **States:** links are enabled by default; shared hover and focus. No selected tab or disabled action in the captured 404. Muted/camera-off N/A. If product links cannot load, show “No products to display”. Use headings, body copy and a route-appropriate retry or recovery action for each screen’s listed empty/error variant. Keep an HTTP 404 for a missing route. [Public 404 capture](frontend/public/reference/14-404.png)
