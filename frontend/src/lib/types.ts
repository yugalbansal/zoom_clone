export interface User {
  id: number;
  name: string;
  email: string;
  is_demo: boolean;
  phone: string;
  timezone: string;
  language: string;
  personal_meeting_code: string;
  personal_meeting_formatted: string;
  /** Present only on sign-in responses. */
  access_token?: string | null;
}

export interface Meeting {
  id: number;
  meeting_code: string;
  formatted_code: string;
  title: string;
  description: string;
  type: "instant" | "scheduled";
  status: "scheduled" | "live" | "ended";
  start_time: string;
  duration_minutes: number;
  host_id: number;
  host_name: string;
  is_host: boolean;
  created_at: string;
  has_passcode: boolean;
  /** Visible to the host and to admitted participants only. */
  passcode: string;
  /** Six-digit passcode for phone / room systems (same visibility). */
  numeric_passcode: string;
  /** Token carried by invite links in place of the passcode. */
  invite_pwd: string;
  waiting_room: boolean;
  locked: boolean;
  host_video_on: boolean;
  participant_video_on: boolean;
  chat_enabled: boolean;
  join_anytime: boolean;
  mute_on_entry: boolean;
  auto_record: boolean;
  invitees: string[];
  recurrence_rule: string;
  recurrence_parent_id: number | null;
  is_waiting: boolean;
  last_started_at: string | null;
  expired: boolean;
  deleted: boolean;
  /** Present only when an invite join created a guest session. */
  access_token?: string | null;
}

export interface InviteMeeting {
  meeting_code: string;
  formatted_code: string;
  title: string;
  host_name: string;
  status: string;
  type: string;
  start_time: string;
  duration_minutes: number;
  has_passcode: boolean;
  waiting_room: boolean;
}

export interface Participant {
  id: number;
  display_name: string;
  role: "host" | "participant";
  joined_at: string;
  admission: "admitted" | "waiting";
}

/** One live connection in a meeting, as reported over the WebSocket. */
export interface RoomPeer {
  peerId: string;
  userId: number;
  displayName: string;
  role: "host" | "participant";
  muted: boolean;
  videoOff: boolean;
  handRaised: boolean;
  /** Queue position among raised hands; lower raised earlier. */
  handOrder: number | null;
  /** Persistent non-verbal feedback kind, or null. */
  feedback: string | null;
  /** Current emoji reaction (expires after 10 seconds), or null. */
  reaction: string | null;
  admission: "admitted" | "waiting";
  /** 0 = main session, 1..N = breakout room. */
  group: number;
  /** Breakout room the host assigned this peer to (an invitation). */
  assignedGroup: number | null;
  sharing: boolean;
  /** Briefly true while the tile fades out after the peer leaves. */
  leaving?: boolean;
  /** The meeting's own host (as opposed to a co-host). */
  owner: boolean;
}

export interface ChatMessage {
  audience?: "host";
  id: string;
  sender: string;
  text: string;
  sentAt: string;
}

export interface RoomParticipant extends RoomPeer {
  isSelf: boolean;
}

export interface ContactItem {
  id: number;
  name: string;
  email: string;
  starred: boolean;
}

export interface WorkspaceConversation {
  id: number;
  peer_name: string;
  peer_email: string;
  starred: boolean;
  last_message: string;
  messages: { id: number; sender: string; text: string; created_at: string }[];
}

export interface BookingPageItem {
  id: number;
  name: string;
  slug: string;
  kind: string;
  duration_minutes: number;
  active: boolean;
  host_name: string;
}

export interface AvailabilityPollItem {
  id: number;
  name: string;
  slug: string;
  duration_minutes: number;
  timezone: string;
  slots: string[];
  responses: { responder_name: string; chosen_slot: string }[];
}

export interface MeetingNote {
  meeting_code: string;
  title: string;
  content: string;
  transcript: string;
  updated_at: string | null;
}

export interface MeetingPermissions {
  unmute_self: boolean;
  start_video: boolean;
  rename_self: boolean;
  share_screen: boolean;
  share_multiple: boolean;
  whiteboard: boolean;
  whiteboard_share: boolean;
  share_takeover_all: boolean;
  rename_participants: boolean;
  captions: boolean;
  notes: boolean;
  ai_summary: boolean;
  ai_questions: boolean;
}

export interface CaptionLine {
  id: string;
  peerId: string;
  speaker: string;
  text: string;
  final: boolean;
  at: number;
}

export interface WhiteboardStroke {
  color: string;
  width: number;
  /** Points normalised to 0..1 so every screen size draws the same board. */
  points: [number, number][];
  erase?: boolean;
}
