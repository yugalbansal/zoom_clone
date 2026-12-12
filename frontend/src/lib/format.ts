export function parseMeetingTime(iso: string): Date {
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

/**
 * Zoom-style invite link: /j/<meeting id>?pwd=<token>. The pwd token
 * stands in for the passcode, so people who open the link are never asked
 * for it; people who type the meeting ID are.
 */
export function inviteLink(meetingCode: string, pwd = ""): string {
  const url = new URL(`/j/${meetingCode}`, window.location.origin);
  if (pwd) url.searchParams.set("pwd", pwd);
  return url.toString();
}

/** The pwd token from a pasted invite link, if there is one. */
export function invitePwdFromInput(raw: string): string {
  try {
    return new URL(raw.trim(), "https://invite.invalid").searchParams.get("pwd") ?? "";
  } catch {
    return "";
  }
}

/** Plain-text invitation, the way Zoom's "Copy Invitation" words it. */
export function invitationText(meeting: { title: string; host_name: string; meeting_code: string; formatted_code: string; passcode: string; invite_pwd: string }): string {
  const lines = [
    `${meeting.host_name} is inviting you to a scheduled Zoom meeting.`,
    "",
    `Topic: ${meeting.title}`,
    "",
    "Join Zoom Meeting",
    inviteLink(meeting.meeting_code, meeting.invite_pwd),
    "",
    `Meeting ID: ${meeting.formatted_code}`,
  ];
  if (meeting.passcode) lines.push(`Passcode: ${meeting.passcode}`);
  return lines.join("\n");
}

export function formatMeetingCode(code: string): string {
  return code.length === 11 ? `${code.slice(0, 3)} ${code.slice(3, 7)} ${code.slice(7)}` : code;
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
