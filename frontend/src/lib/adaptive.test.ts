import { describe, expect, it } from "vitest";
import {
  capIndexForPeerCount,
  decideStep,
  PAUSED_STEP,
  receiverPauseDecision,
  receiverQuality,
  type SenderSample,
} from "./adaptive";

const good: SenderSample = { availableOutgoingBitrate: 5_000_000, qualityLimitationReason: "none", fractionLost: 0, roundTripTime: 0.05 };
const bandwidthLimited: SenderSample = { ...good, qualityLimitationReason: "bandwidth" };
const lossy: SenderSample = { ...good, fractionLost: 0.15 };
const veryLossy: SenderSample = { ...good, fractionLost: 0.35 };
const thinPipe: SenderSample = { ...good, availableOutgoingBitrate: 400_000 };

describe("decideStep", () => {
  it("stays at the top on a healthy network", () => {
    expect(decideStep(0, 0, good, { capIndex: 0 })).toEqual({ step: 0, goodStreak: 1 });
  });

  it("steps down on bandwidth limitation", () => {
    expect(decideStep(0, 0, bandwidthLimited, { capIndex: 0 }).step).toBe(1);
  });

  it("steps down when available bitrate cannot feed the current step", () => {
    expect(decideStep(0, 0, thinPipe, { capIndex: 0 }).step).toBe(1);
    // 400 kbps can feed step 2 (350 kbps), so it holds there.
    expect(decideStep(2, 0, thinPipe, { capIndex: 0 }).step).toBe(2);
  });

  it("drops two steps under severe loss, down to paused video", () => {
    expect(decideStep(0, 0, veryLossy, { capIndex: 0 }).step).toBe(2);
    expect(decideStep(3, 0, veryLossy, { capIndex: 0 }).step).toBe(PAUSED_STEP);
  });

  it("recovers only after a run of good samples (hysteresis)", () => {
    let state = decideStep(2, 0, good, { capIndex: 0 });
    expect(state.step).toBe(2);
    state = decideStep(state.step, state.goodStreak, good, { capIndex: 0 });
    expect(state.step).toBe(2);
    state = decideStep(state.step, state.goodStreak, good, { capIndex: 0 });
    expect(state.step).toBe(1);
  });

  it("a bad sample resets the recovery streak", () => {
    const state = decideStep(1, 2, lossy, { capIndex: 0 });
    expect(state).toEqual({ step: 2, goodStreak: 0 });
  });

  it("never goes above the peer-count cap", () => {
    expect(decideStep(0, 0, good, { capIndex: 2 }).step).toBe(2);
    let state = decideStep(3, 0, good, { capIndex: 2 });
    state = decideStep(state.step, state.goodStreak, good, { capIndex: 2 });
    state = decideStep(state.step, state.goodStreak, good, { capIndex: 2 });
    expect(state.step).toBe(2);
  });

  it("recovers from paused video when the network returns", () => {
    let state = decideStep(PAUSED_STEP, 0, good, { capIndex: 0 });
    state = decideStep(state.step, state.goodStreak, good, { capIndex: 0 });
    state = decideStep(state.step, state.goodStreak, good, { capIndex: 0 });
    expect(state.step).toBe(PAUSED_STEP - 1);
  });
});

describe("capIndexForPeerCount", () => {
  it("lowers the base quality as the mesh grows", () => {
    expect(capIndexForPeerCount(1)).toBe(0);
    expect(capIndexForPeerCount(4)).toBe(0);
    expect(capIndexForPeerCount(5)).toBe(1);
    expect(capIndexForPeerCount(9)).toBe(2);
  });
});

describe("receiverQuality", () => {
  it("classifies loss, jitter and freezes", () => {
    expect(receiverQuality({ fractionLost: 0, jitter: 0.01, freezeDelta: 0 })).toBe("good");
    expect(receiverQuality({ fractionLost: 0.05, jitter: 0.01, freezeDelta: 0 })).toBe("fair");
    expect(receiverQuality({ fractionLost: 0, jitter: 0.2, freezeDelta: 0 })).toBe("poor");
    expect(receiverQuality({ fractionLost: 0, jitter: 0.01, freezeDelta: 2 })).toBe("poor");
  });
});

describe("receiverPauseDecision", () => {
  const base = { quality: "good" as const, poorStreak: 0, isActiveSpeaker: false, isSharing: false, dataSaver: false };

  it("pauses non-speakers after repeated poor samples", () => {
    expect(receiverPauseDecision({ ...base, quality: "poor", poorStreak: 1 })).toBe("low");
    expect(receiverPauseDecision({ ...base, quality: "poor", poorStreak: 2 })).toBe("pause");
  });

  it("protects the active speaker and the sharer", () => {
    expect(receiverPauseDecision({ ...base, quality: "poor", poorStreak: 5, isActiveSpeaker: true })).toBe("low");
    expect(receiverPauseDecision({ ...base, quality: "poor", poorStreak: 5, isSharing: true })).toBe("ok");
  });

  it("data saver pauses every non-speaker", () => {
    expect(receiverPauseDecision({ ...base, dataSaver: true })).toBe("pause");
    expect(receiverPauseDecision({ ...base, dataSaver: true, isActiveSpeaker: true })).toBe("ok");
  });
});
