export function formatDateTime(iso: string): string {
  const date = new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
  return date.toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatTime(iso: string): string {
  const date = new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function inviteLink(meetingCode: string): string {
  // Built from the current origin so the link is correct on localhost,
  // Vercel, or any other deployment without extra configuration.
  return `${window.location.origin}/join?code=${meetingCode}`;
}

export function normaliseCodeInput(raw: string): string {
  if (raw.includes("code=")) {
    raw = raw.split("code=")[1].split("&")[0];
  }
  return raw.replace(/\D/g, "");
}
