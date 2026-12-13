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
 *
 * The token lives in sessionStorage only (this tab, until it closes) —
 * never localStorage — so a token cannot outlive the tab or be read by
 * a later visit. The httpOnly cookie remains the durable session where
 * the browser allows it.
 */
const TOKEN_KEY = "zc:token";
const GUEST_TOKEN_KEY = "zc:guest-token";

/** Per-tab guest token first (invite joins), then the account token. */
export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(GUEST_TOKEN_KEY) ?? window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null | undefined): void {
  if (typeof window === "undefined") return;
  try {
    // Clear any token an older build persisted in localStorage.
    window.localStorage.removeItem(TOKEN_KEY);
    if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
    else {
      window.sessionStorage.removeItem(TOKEN_KEY);
      window.sessionStorage.removeItem(GUEST_TOKEN_KEY);
    }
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
    window.sessionStorage.setItem(GUEST_TOKEN_KEY, token);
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

/** Fired when the API rejects the session mid-use (expired/revoked). */
export const SESSION_EXPIRED_EVENT = "zc:session-expired";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  const token = getToken();
  // A hung backend must not hang every loading state forever.
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 15000);
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      signal: options.signal ?? timeout.signal,
      // Send the cookie where the browser allows it, and the Bearer token
      // for browsers that block cross-site cookies.
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError(0, "The server took too long to respond. Please try again.");
    }
    throw new ApiError(0, "Could not reach the server. Is the backend running?");
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = body?.detail;
    const message = typeof detail === "string" ? detail : detail?.[0]?.msg;
    if (response.status === 401 && !path.startsWith("/api/auth/")) {
      // The session died mid-use: drop the dead token and let the auth
      // layer send the user to sign in instead of leaving a signed-in
      // shell that fails every action.
      setToken(null);
      if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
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
  notes_enabled?: boolean;
  ai_summary_enabled?: boolean;
  ai_questions_enabled?: boolean;
  use_personal_code?: boolean;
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
  wsTicket: () => request<{ ticket: string }>("/api/auth/ws-ticket", { method: "POST" }),

  createInstantMeeting: () =>
    request<Meeting>("/api/meetings/instant", { method: "POST", body: JSON.stringify({}) }),
  scheduleMeeting: (payload: SchedulePayload) =>
    request<Meeting>("/api/meetings/schedule", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateMeeting: (code: string, payload: Partial<SchedulePayload>) =>
    request<Meeting>(`/api/meetings/${encodeURIComponent(code)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteMeeting: (code: string) =>
    request<{ detail: string }>(`/api/meetings/${encodeURIComponent(code)}`, { method: "DELETE" }),
  upcomingMeetings: () => request<Meeting[]>("/api/meetings/upcoming"),
  recentMeetings: () => request<Meeting[]>("/api/meetings/recent"),
  iceServers: () => request<{ ice_servers: RTCIceServer[]; relay: boolean }>("/api/rtc/ice-servers"),
  // SFU (LiveKit) media plane: the backend mints a room token only
  // for participants the WebSocket app plane has admitted, and host
  // controls are enforced through the SFU's RoomService API.
  sfuToken: (code: string, peerId?: string) =>
    request<{ token: string; url: string; room: string; identity: string; peer_id: string }>("/api/rtc/token", {
      method: "POST",
      body: JSON.stringify({ code, peer_id: peerId ?? null }),
    }),
  sfuMute: (code: string, peerId: string, muted: boolean) =>
    request<{ detail: string }>(`/api/meetings/${code}/sfu/mute`, {
      method: "POST",
      body: JSON.stringify({ peer_id: peerId, muted }),
    }),
  sfuMuteAll: (code: string) =>
    request<{ detail: string }>(`/api/meetings/${code}/sfu/mute-all`, { method: "POST" }),
  sfuRemove: (code: string, peerId: string) =>
    request<{ detail: string }>(`/api/meetings/${code}/sfu/remove`, {
      method: "POST",
      body: JSON.stringify({ peer_id: peerId }),
    }),
  getSettings: () => request<{ settings: import("./settings").UserSettings }>("/api/users/me/settings"),
  updateSettings: (settings: Partial<import("./settings").UserSettings>) =>
    request<{ settings: import("./settings").UserSettings }>("/api/users/me/settings", {
      method: "PUT",
      body: JSON.stringify({ settings }),
    }),
  dataSummary: () =>
    request<{ notes: number; feedback: number; meetings_hosted: number }>("/api/users/me/data-summary"),
  exportData: () => request<Record<string, unknown>>("/api/users/me/export"),
  deleteMyNotes: () => request<{ deleted: number }>("/api/users/me/notes", { method: "DELETE" }),
  listWhiteboards: () =>
    request<{ whiteboards: { meeting_code: string; formatted_code: string; title: string; status: string; start_time: string; stroke_count: number; updated_at: string }[] }>("/api/meetings/whiteboards"),
  getWhiteboard: (code: string) =>
    request<{ meeting_code: string; title: string; boards: { group: number; strokes: { color: string; width: number; points: number[][]; erase?: boolean }[] }[] }>(`/api/meetings/${code}/whiteboard`),
  chatHistory: (code: string) =>
    request<{ messages: { id: number; display_name: string; text: string; audience: string; sent_at: string }[] }>(`/api/meetings/${code}/chat-history`),
  getMeeting: (code: string) => request<Meeting>(`/api/meetings/${encodeURIComponent(code)}`),
  getInviteMeeting: (code: string) => request<InviteMeeting>(`/api/meetings/${encodeURIComponent(code)}/invite`),
  joinMeeting: (code: string, displayName: string, secret: JoinSecret = {}) =>
    request<Meeting>(`/api/meetings/${encodeURIComponent(code)}/join`, {
      method: "POST",
      body: JSON.stringify({ display_name: displayName, passcode: secret.passcode ?? "", pwd: secret.pwd ?? "" }),
    }),
  joinFromInvite: (code: string, displayName: string, secret: JoinSecret = {}) =>
    request<Meeting>(`/api/meetings/${encodeURIComponent(code)}/invite-join`, {
      method: "POST",
      body: JSON.stringify({ display_name: displayName, passcode: secret.passcode ?? "", pwd: secret.pwd ?? "" }),
    }).then(keepGuestToken),
  leaveMeeting: (code: string) =>
    request<Meeting>(`/api/meetings/${encodeURIComponent(code)}/leave`, { method: "POST" }),
  endMeeting: (code: string) =>
    request<Meeting>(`/api/meetings/${encodeURIComponent(code)}/end`, { method: "POST" }),
  participants: (code: string) =>
    request<Participant[]>(`/api/meetings/${encodeURIComponent(code)}/participants`),
  getNotes: (code: string) => request<MeetingNote>(`/api/meetings/${encodeURIComponent(code)}/notes`),
  saveNotes: (code: string, content: string, transcript: string) =>
    request<MeetingNote>(`/api/meetings/${encodeURIComponent(code)}/notes`, {
      method: "PUT",
      body: JSON.stringify({ content, transcript }),
    }),
  listNotes: () => request<MeetingNote[]>("/api/meetings/notes"),
  sendFeedback: (code: string, rating: "good" | "bad", comment = "") =>
    request<{ detail: string }>(`/api/meetings/${encodeURIComponent(code)}/feedback`, {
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
    request<{ detail: string }>(`/api/workspace/contacts/${encodeURIComponent(String(id))}`, { method: "DELETE" }),
  listChats: () => request<WorkspaceConversation[]>("/api/workspace/chats"),
  startChat: (peerName: string, peerEmail = "") =>
    request<WorkspaceConversation>("/api/workspace/chats", {
      method: "POST",
      body: JSON.stringify({ peer_name: peerName, peer_email: peerEmail }),
    }),
  sendChatMessage: (conversationId: number, text: string) =>
    request<{ id: number; sender: string; text: string; created_at: string }>(
      `/api/workspace/chats/${encodeURIComponent(String(conversationId))}/messages`,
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
    request<BookingPageItem>(`/api/scheduler/booking-pages/${encodeURIComponent(slug)}`),
  bookSlot: (slug: string, visitorName: string, startTime: string) =>
    request<{ meeting_code: string; formatted_code: string; title: string; start_time: string }>(
      `/api/scheduler/booking-pages/${encodeURIComponent(slug)}/book`,
      { method: "POST", body: JSON.stringify({ visitor_name: visitorName, start_time: startTime }) },
    ),
  listPolls: () => request<AvailabilityPollItem[]>("/api/scheduler/polls"),
  createPoll: (payload: { name: string; duration_minutes?: number; timezone?: string; slots: string[] }) =>
    request<AvailabilityPollItem>("/api/scheduler/polls", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getPoll: (slug: string) => request<AvailabilityPollItem>(`/api/scheduler/polls/${encodeURIComponent(slug)}`),
  answerPoll: (slug: string, responderName: string, chosenSlot: string) =>
    request<{ detail: string }>(`/api/scheduler/polls/${encodeURIComponent(slug)}/answer`, {
      method: "POST",
      body: JSON.stringify({ responder_name: responderName, chosen_slot: chosenSlot }),
    }),
};

/**
 * WebSocket URL for meeting signaling, derived from the API URL in one
 * place so production (https/wss) and local (http/ws) both work.
 * Browsers cannot set headers on a WebSocket, so a 60-second ticket
 * (minted by /api/auth/ws-ticket) rides as a query parameter instead of
 * the 7-day session token; the cookie remains a fallback.
 */
export function meetingSocketUrl(code: string, displayName: string, ticket?: string): string {
  const base = API_URL.replace(/^http/, "ws");
  const params = new URLSearchParams({ display_name: displayName });
  if (ticket) params.set("ticket", ticket);
  return `${base}/api/ws/meetings/${encodeURIComponent(code)}?${params.toString()}`;
}
