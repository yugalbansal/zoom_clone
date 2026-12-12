import type {
  AvailabilityPollItem,
  BookingPageItem,
  ContactItem,
  InviteMeeting,
  Meeting,
  MeetingNote,
  Participant,
  User,
  WorkspaceConversation,
} from "./types";

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");

/*
 * Session token. The API also sets an httpOnly cookie, but when the
 * frontend (Vercel) and API (Railway) are on different sites, Safari and
 * incognito windows block that third-party cookie. Keeping the same JWT
 * here and sending it as a Bearer header makes sign-in work everywhere.
 */
const TOKEN_KEY = "zc:token";

/** Per-tab guest token first (invite joins), then the account token. */
export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(TOKEN_KEY) ?? window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null | undefined): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TOKEN_KEY);
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage can be disabled; the cookie still works where allowed.
  }
}

/**
 * A guest session from an invite link lives only in this tab, so joining
 * as a guest never replaces the account signed in on other tabs.
 */
function setGuestToken(token: string): void {
  try {
    window.sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Fall back to the cookie the API also set.
  }
}

function keepToken<T extends { access_token?: string | null }>(result: T): T {
  if (result.access_token) setToken(result.access_token);
  return result;
}

function keepGuestToken<T extends { access_token?: string | null }>(result: T): T {
  if (result.access_token) setGuestToken(result.access_token);
  return result;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  const token = getToken();
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      // Send the cookie where the browser allows it, and the Bearer token
      // for browsers that block cross-site cookies.
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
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

/** A typed passcode, or the pwd token from an invite link. */
export interface JoinSecret {
  passcode?: string;
  pwd?: string;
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
  demoLogin: () => request<User>("/api/auth/demo", { method: "POST" }).then(keepToken),
  login: (email: string, password: string) =>
    request<User>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }).then(keepToken),
  signup: (name: string, email: string, password: string) =>
    request<User>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    }).then(keepToken),
  logout: () =>
    request<{ detail: string }>("/api/auth/logout", { method: "POST" }).finally(() => setToken(null)),
  logoutAll: () =>
    request<User>("/api/auth/logout-all", { method: "POST" }).finally(() => setToken(null)),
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
  iceServers: () => request<{ ice_servers: RTCIceServer[]; relay: boolean }>("/api/rtc/ice-servers"),
  getMeeting: (code: string) => request<Meeting>(`/api/meetings/${code}`),
  getInviteMeeting: (code: string) => request<InviteMeeting>(`/api/meetings/${code}/invite`),
  joinMeeting: (code: string, displayName: string, secret: JoinSecret = {}) =>
    request<Meeting>(`/api/meetings/${code}/join`, {
      method: "POST",
      body: JSON.stringify({ display_name: displayName, passcode: secret.passcode ?? "", pwd: secret.pwd ?? "" }),
    }),
  joinFromInvite: (code: string, displayName: string, secret: JoinSecret = {}) =>
    request<Meeting>(`/api/meetings/${code}/invite-join`, {
      method: "POST",
      body: JSON.stringify({ display_name: displayName, passcode: secret.passcode ?? "", pwd: secret.pwd ?? "" }),
    }).then(keepGuestToken),
  leaveMeeting: (code: string) =>
    request<Meeting>(`/api/meetings/${code}/leave`, { method: "POST" }),
  endMeeting: (code: string) =>
    request<Meeting>(`/api/meetings/${code}/end`, { method: "POST" }),
  participants: (code: string) =>
    request<Participant[]>(`/api/meetings/${code}/participants`),
  getNotes: (code: string) => request<MeetingNote>(`/api/meetings/${code}/notes`),
  saveNotes: (code: string, content: string, transcript: string) =>
    request<MeetingNote>(`/api/meetings/${code}/notes`, {
      method: "PUT",
      body: JSON.stringify({ content, transcript }),
    }),
  listNotes: () => request<MeetingNote[]>("/api/meetings/notes"),
  sendFeedback: (code: string, rating: "good" | "bad", comment = "") =>
    request<{ detail: string }>(`/api/meetings/${code}/feedback`, {
      method: "POST",
      body: JSON.stringify({ rating, comment }),
    }),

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
 * Browsers cannot set headers on a WebSocket, so the session token rides
 * as a query parameter (over wss in production); the cookie is a fallback.
 */
export function meetingSocketUrl(code: string, displayName: string): string {
  const base = API_URL.replace(/^http/, "ws");
  const params = new URLSearchParams({ display_name: displayName });
  const token = getToken();
  if (token) params.set("token", token);
  return `${base}/api/ws/meetings/${code}?${params.toString()}`;
}
