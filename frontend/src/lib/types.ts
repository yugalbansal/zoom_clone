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
  passcode: string;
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
  admission: "admitted" | "waiting";
}

export interface ChatMessage {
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
