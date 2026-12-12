export interface User {
  id: number;
  name: string;
  email: string;
  is_demo: boolean;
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
}

export interface Participant {
  id: number;
  display_name: string;
  role: "host" | "participant";
  joined_at: string;
}

/** One live connection in a meeting, as reported over the WebSocket. */
export interface RoomPeer {
  peerId: string;
  userId: number;
  displayName: string;
  role: "host" | "participant";
  muted: boolean;
  videoOff: boolean;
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
