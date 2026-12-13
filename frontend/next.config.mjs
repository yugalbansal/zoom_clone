import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

const apiOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").origin;
  } catch {
    return "http://localhost:8000";
  }
})();
const apiSocket = apiOrigin.replace(/^http/, "ws");
// The SFU signaling socket (and its HTTPS validate call) must be
// reachable from the meeting page when LiveKit is configured.
const livekitOrigins = (() => {
  const raw = process.env.NEXT_PUBLIC_LIVEKIT_URL;
  if (!raw) return "";
  try {
    const url = new URL(raw);
    const http = `${url.protocol === "wss:" ? "https" : "http"}://${url.host}`;
    return ` ${url.origin} ${http}`;
  } catch {
    return "";
  }
})();

/** @returns {import('next').NextConfig} */
export default function nextConfig(phase) {
  return {
    // A production build can run while the dev server is serving requests.
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
    async headers() {
      return [
        {
          source: "/:path*",
          headers: [
            { key: "Content-Security-Policy", value: `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' ${apiOrigin} ${apiSocket}${livekitOrigins} https://calendar.google.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'` },
            { key: "X-Content-Type-Options", value: "nosniff" },
            { key: "Referrer-Policy", value: "same-origin" },
            { key: "Permissions-Policy", value: "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=()" },
            { key: "X-Frame-Options", value: "DENY" },
          ],
        },
      ];
    },
  };
}
