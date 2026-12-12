import type { Meeting, Participant, User } from "./types";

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

  createInstantMeeting: () =>
    request<Meeting>("/api/meetings/instant", { method: "POST", body: JSON.stringify({}) }),
  scheduleMeeting: (payload: {
    title: string;
    description: string;
    start_time: string;
    duration_minutes: number;
  }) =>
    request<Meeting>("/api/meetings/schedule", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  upcomingMeetings: () => request<Meeting[]>("/api/meetings/upcoming"),
  recentMeetings: () => request<Meeting[]>("/api/meetings/recent"),
  getMeeting: (code: string) => request<Meeting>(`/api/meetings/${code}`),
  joinMeeting: (code: string, displayName: string) =>
    request<Meeting>(`/api/meetings/${code}/join`, {
      method: "POST",
      body: JSON.stringify({ display_name: displayName }),
    }),
  joinFromInvite: (code: string, displayName: string) =>
    request<Meeting>(`/api/meetings/${code}/invite-join`, {
      method: "POST",
      body: JSON.stringify({ display_name: displayName }),
    }),
  leaveMeeting: (code: string) =>
    request<Meeting>(`/api/meetings/${code}/leave`, { method: "POST" }),
  endMeeting: (code: string) =>
    request<Meeting>(`/api/meetings/${code}/end`, { method: "POST" }),
  participants: (code: string) =>
    request<Participant[]>(`/api/meetings/${code}/participants`),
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
