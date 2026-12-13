import { describe, expect, it } from "vitest";
import { linkStateForParticipant, peerIdFromMetadata, qualityToLinkQuality, sfuFailureAction } from "./livekit-mapping";

describe("peerIdFromMetadata", () => {
  it("extracts the peer id the backend embedded", () => {
    expect(peerIdFromMetadata(JSON.stringify({ role: "host", owner: true, peer_id: "abc123" }))).toBe("abc123");
  });

  it("returns null for missing or malformed metadata", () => {
    expect(peerIdFromMetadata(undefined)).toBeNull();
    expect(peerIdFromMetadata("")).toBeNull();
    expect(peerIdFromMetadata("not json")).toBeNull();
    expect(peerIdFromMetadata(JSON.stringify({ role: "host" }))).toBeNull();
    expect(peerIdFromMetadata(JSON.stringify({ peer_id: 42 }))).toBeNull();
    expect(peerIdFromMetadata(JSON.stringify({ peer_id: "" }))).toBeNull();
  });
});

describe("qualityToLinkQuality", () => {
  it("maps LiveKit qualities onto tile qualities", () => {
    expect(qualityToLinkQuality("excellent")).toBe("good");
    expect(qualityToLinkQuality("good")).toBe("good");
    expect(qualityToLinkQuality("poor")).toBe("poor");
    expect(qualityToLinkQuality("lost")).toBe("poor");
    expect(qualityToLinkQuality("unknown")).toBe("fair");
  });
});

describe("sfuFailureAction", () => {
  it("falls back immediately when the SFU is unconfigured", () => {
    expect(sfuFailureAction(503, 1)).toBe("fallback");
  });

  it("waits while admission is pending instead of failing", () => {
    expect(sfuFailureAction(403, 1)).toBe("wait");
    expect(sfuFailureAction(403, 9)).toBe("wait");
  });

  it("retries transient failures, then falls back", () => {
    expect(sfuFailureAction(null, 1)).toBe("retry");
    expect(sfuFailureAction(null, 2)).toBe("retry");
    expect(sfuFailureAction(null, 3)).toBe("fallback");
    expect(sfuFailureAction(502, 3)).toBe("fallback");
  });
});

describe("linkStateForParticipant", () => {
  it("reports failed when the room connection is down for good", () => {
    expect(linkStateForParticipant(true, false, true)).toBe("failed");
    expect(linkStateForParticipant(false, false, true)).toBe("failed");
  });

  it("reports connecting while absent or while the room reconnects", () => {
    expect(linkStateForParticipant(false, false, false)).toBe("connecting");
    expect(linkStateForParticipant(true, true, false)).toBe("connecting");
  });

  it("reports connected for a present participant", () => {
    expect(linkStateForParticipant(true, false, false)).toBe("connected");
  });
});
