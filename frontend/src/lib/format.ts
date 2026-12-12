function parseMeetingTime(iso: string): Date {
  return new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(iso) ? iso : `${iso}Z`);
}

export function formatDateTime(iso: string): string {
  return parseMeetingTime(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatTime(iso: string): string {
  return parseMeetingTime(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function inviteLink(meetingCode: string): string {
  const url = new URL("/join", window.location.origin);
  url.searchParams.set("code", meetingCode);
  return url.toString();
}

export function normaliseCodeInput(raw: string): string {
  const input = raw.trim();
  if (/^[\d\s-]+$/.test(input)) return input.replace(/[\s-]/g, "");
  try {
    const url = new URL(input, "https://invite.invalid");
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    const code = url.searchParams.get("code") ?? url.pathname.match(/\/(?:meeting|j)\/(\d{11})\/?$/)?.[1];
    return code && /^[\d\s-]+$/.test(code) ? code.replace(/[\s-]/g, "") : "";
  } catch {
    return "";
  }
}
