import type {
  AvailabilityPollItem,
  BookingPageItem,
  ContactItem,
  InviteMeeting,
  Meeting,
  Participant,
  User,
  WorkspaceConversation,
} from "./types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      // The auth session is an httpOnly cookie, so every request must
      // send credentials, including cross-origin in production.
      credentials: "include",
      headers: { "Content-Type": "application/json", ...options.headers },
    });
  } catch {
    throw new ApiError(0, "Could not reach the server. Is the backend running?");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = body?.detail;
    const message = typeof detail === "string" ? detail : detail?.[0]?.msg;
    throw new ApiError(response.status, typeof message === "string" ? message : "Something went wrong");
  }
  return response.json() as Promise<T>;
}

export interface SchedulePayload {
  title: string;
  description: string;
  start_time: string;
  duration_minutes: number;
  passcode_enabled?: boolean;
  passcode?: string;
  waiting_room?: boolean;
  host_video_on?: boolean;
  participant_video_on?: boolean;
  chat_enabled?: boolean;
  join_anytime?: boolean;
  mute_on_entry?: boolean;
  auto_record?: boolean;
  invitees?: string;
  recurrence?: string;
  recurrence_every?: number;
  recurrence_count?: number;
}

export const api = {
  me: () => request<User>("/api/auth/me"),
  demoLogin: () => request<User>("/api/auth/demo", { method: "POST" }),
  login: (email: string, password: string) =>
    request<User>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  signup: (name: string, email: string, password: string) =>
    request<User>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    }),
  logout: () => request<{ detail: string }>("/api/auth/logout", { method: "POST" }),
  logoutAll: () => request<User>("/api/auth/logout-all", { method: "POST" }),
  updateProfile: (payload: { name?: string; phone?: string; timezone?: string; language?: string }) =>
    request<User>("/api/auth/me", { method: "PATCH", body: JSON.stringify(payload) }),

  createInstantMeeting: () =>
    request<Meeting>("/api/meetings/instant", { method: "POST", body: JSON.stringify({}) }),
  scheduleMeeting: (payload: SchedulePayload) =>
    request<Meeting>("/api/meetings/schedule", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateMeeting: (code: string, payload: Partial<SchedulePayload>) =>
    request<Meeting>(`/api/meetings/${code}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteMeeting: (code: string) =>
    request<{ detail: string }>(`/api/meetings/${code}`, { method: "DELETE" }),
  upcomingMeetings: () => request<Meeting[]>("/api/meetings/upcoming"),
  recentMeetings: () => request<Meeting[]>("/api/meetings/recent"),
  getMeeting: (code: string) => request<Meeting>(`/api/meetings/${code}`),
  getInviteMeeting: (code: string) => request<InviteMeeting>(`/api/meetings/${code}/invite`),
  joinMeeting: (code: string, displayName: string, passcode?: string) =>
    request<Meeting>(`/api/meetings/${code}/join`, {
      method: "POST",
      body: JSON.stringify({ display_name: displayName, passcode: passcode ?? "" }),
    }),
  joinFromInvite: (code: string, displayName: string, passcode?: string) =>
    request<Meeting>(`/api/meetings/${code}/invite-join`, {
      method: "POST",
      body: JSON.stringify({ display_name: displayName, passcode: passcode ?? "" }),
    }),
  leaveMeeting: (code: string) =>
    request<Meeting>(`/api/meetings/${code}/leave`, { method: "POST" }),
  endMeeting: (code: string) =>
    request<Meeting>(`/api/meetings/${code}/end`, { method: "POST" }),
  participants: (code: string) =>
    request<Participant[]>(`/api/meetings/${code}/participants`),

  // Workspace (contacts + persistent chat)
  listContacts: () => request<ContactItem[]>("/api/workspace/contacts"),
  addContact: (name: string, email: string) =>
    request<ContactItem>("/api/workspace/contacts", {
      method: "POST",
      body: JSON.stringify({ name, email }),
    }),
  deleteContact: (id: number) =>
    request<{ detail: string }>(`/api/workspace/contacts/${id}`, { method: "DELETE" }),
  listChats: () => request<WorkspaceConversation[]>("/api/workspace/chats"),
  startChat: (peerName: string, peerEmail = "") =>
    request<WorkspaceConversation>("/api/workspace/chats", {
      method: "POST",
      body: JSON.stringify({ peer_name: peerName, peer_email: peerEmail }),
    }),
  sendChatMessage: (conversationId: number, text: string) =>
    request<{ id: number; sender: string; text: string; created_at: string }>(
      `/api/workspace/chats/${conversationId}/messages`,
      { method: "POST", body: JSON.stringify({ text }) },
    ),

  // Scheduler
  listBookingPages: () => request<BookingPageItem[]>("/api/scheduler/booking-pages"),
  createBookingPage: (payload: { name: string; kind?: string; duration_minutes?: number }) =>
    request<BookingPageItem>("/api/scheduler/booking-pages", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getBookingPage: (slug: string) =>
    request<BookingPageItem>(`/api/scheduler/booking-pages/${slug}`),
  bookSlot: (slug: string, visitorName: string, startTime: string) =>
    request<{ meeting_code: string; formatted_code: string; title: string; start_time: string }>(
      `/api/scheduler/booking-pages/${slug}/book`,
      { method: "POST", body: JSON.stringify({ visitor_name: visitorName, start_time: startTime }) },
    ),
  listPolls: () => request<AvailabilityPollItem[]>("/api/scheduler/polls"),
  createPoll: (payload: { name: string; duration_minutes?: number; timezone?: string; slots: string[] }) =>
    request<AvailabilityPollItem>("/api/scheduler/polls", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getPoll: (slug: string) => request<AvailabilityPollItem>(`/api/scheduler/polls/${slug}`),
  answerPoll: (slug: string, responderName: string, chosenSlot: string) =>
    request<{ detail: string }>(`/api/scheduler/polls/${slug}/answer`, {
      method: "POST",
      body: JSON.stringify({ responder_name: responderName, chosen_slot: chosenSlot }),
    }),
};

/**
 * WebSocket URL for meeting signaling, derived from the API URL in one
 * place so production (https/wss) and local (http/ws) both work.
 * The session cookie rides along on the handshake; no token in the URL.
 */
export function meetingSocketUrl(code: string, displayName: string): string {
  const base = API_URL.replace(/^http/, "ws").replace(/\/$/, "");
  const params = new URLSearchParams({ display_name: displayName });
  return `${base}/api/ws/meetings/${code}?${params.toString()}`;
}
