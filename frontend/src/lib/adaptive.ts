/**
 * Weak-network adaptation decisions, kept pure so they can be unit
 * tested without a browser.
 *
 * The sender ladder trades resolution and bitrate for smoothness as
 * the network degrades, audio first: the last step pauses outgoing
 * video entirely so the voice keeps flowing. Steps move down quickly
 * on trouble and back up only after several good samples
 * (hysteresis), so quality does not flap.
 */

export interface LadderStep {
  /** Video bitrate cap in bits per second (0 = video paused). */
  maxBitrate: number;
  scaleResolutionDownBy: number;
  maxFramerate: number;
}

export const LADDER: LadderStep[] = [
  { maxBitrate: 1_200_000, scaleResolutionDownBy: 1, maxFramerate: 30 },
  { maxBitrate: 700_000, scaleResolutionDownBy: 1.5, maxFramerate: 30 },
  { maxBitrate: 350_000, scaleResolutionDownBy: 2, maxFramerate: 24 },
  { maxBitrate: 150_000, scaleResolutionDownBy: 3, maxFramerate: 15 },
  { maxBitrate: 0, scaleResolutionDownBy: 3, maxFramerate: 15 },
];

export const PAUSED_STEP = LADDER.length - 1;

/** Screen share gets its own, gentler ladder: text must stay readable. */
export const SHARE_LADDER: LadderStep[] = [
  { maxBitrate: 2_500_000, scaleResolutionDownBy: 1, maxFramerate: 15 },
  { maxBitrate: 1_200_000, scaleResolutionDownBy: 1.5, maxFramerate: 15 },
  { maxBitrate: 600_000, scaleResolutionDownBy: 2, maxFramerate: 10 },
  { maxBitrate: 300_000, scaleResolutionDownBy: 3, maxFramerate: 8 },
];

export interface SenderSample {
  /** From candidate-pair stats; 0 when the browser does not report it. */
  availableOutgoingBitrate: number;
  /** outbound-rtp qualityLimitationReason: "none" | "bandwidth" | "cpu". */
  qualityLimitationReason?: string;
  /** remote-inbound-rtp fractionLost, 0..1. */
  fractionLost: number;
  /** Round-trip time in seconds. */
  roundTripTime: number;
}

/**
 * Base cap from mesh size: every extra participant is another uplink
 * copy of your video, so big meetings start lower on the ladder.
 */
export function capIndexForPeerCount(peerCount: number): number {
  if (peerCount >= 9) return 2;
  if (peerCount >= 5) return 1;
  return 0;
}

export interface DecideOptions {
  /** Lowest step allowed by peer count / data saver. */
  capIndex: number;
  /** Consecutive good samples needed before stepping back up. */
  goodSamplesToUpgrade?: number;
}

export interface DecideResult {
  step: number;
  goodStreak: number;
}

function sampleIsBad(step: number, sample: SenderSample): boolean {
  if (sample.qualityLimitationReason === "bandwidth") return true;
  if (sample.fractionLost > 0.08) return true;
  const wanted = LADDER[step].maxBitrate;
  if (wanted > 0 && sample.availableOutgoingBitrate > 0 && sample.availableOutgoingBitrate < wanted * 0.8) {
    return true;
  }
  return false;
}

function sampleIsGood(step: number, sample: SenderSample): boolean {
  if (sample.qualityLimitationReason === "bandwidth") return false;
  if (sample.fractionLost > 0.02) return false;
  const wanted = LADDER[Math.max(0, step - 1)].maxBitrate;
  if (sample.availableOutgoingBitrate > 0 && sample.availableOutgoingBitrate < wanted * 1.1) {
    return false;
  }
  return true;
}

/**
 * Next ladder step for one peer connection. Down one step per bad
 * sample (two when loss is severe), up one step after a run of good
 * samples, never above the cap.
 */
export function decideStep(current: number, goodStreak: number, sample: SenderSample, options: DecideOptions): DecideResult {
  const cap = Math.min(options.capIndex, PAUSED_STEP);
  const clamped = Math.max(cap, Math.min(current, PAUSED_STEP));
  if (sampleIsBad(clamped, sample)) {
    const drop = sample.fractionLost > 0.2 ? 2 : 1;
    return { step: Math.min(PAUSED_STEP, clamped + drop), goodStreak: 0 };
  }
  if (sampleIsGood(clamped, sample)) {
    const streak = goodStreak + 1;
    const needed = options.goodSamplesToUpgrade ?? 3;
    if (streak >= needed && clamped > cap) {
      return { step: clamped - 1, goodStreak: 0 };
    }
    return { step: clamped, goodStreak: streak };
  }
  return { step: clamped, goodStreak: 0 };
}

export interface ReceiverSample {
  fractionLost: number;
  jitter: number;
  /** New freeze events since the last sample. */
  freezeDelta: number;
}

export type LinkQuality = "good" | "fair" | "poor";

/** How a received stream looks, for tile icons and pause decisions. */
export function receiverQuality(sample: ReceiverSample): LinkQuality {
  if (sample.fractionLost > 0.08 || sample.jitter > 0.15 || sample.freezeDelta >= 2) return "poor";
  if (sample.fractionLost > 0.02 || sample.jitter > 0.06 || sample.freezeDelta >= 1) return "fair";
  return "good";
}

/**
 * Whether to ask a sender to pause/low-prioritise video for us.
 * The active speaker and whoever is sharing are always protected;
 * data saver pauses every non-speaker.
 */
export function receiverPauseDecision(input: {
  quality: LinkQuality;
  poorStreak: number;
  isActiveSpeaker: boolean;
  isSharing: boolean;
  dataSaver: boolean;
}): "pause" | "low" | "ok" {
  if (input.isSharing) return "ok";
  if (input.dataSaver && !input.isActiveSpeaker) return "pause";
  if (input.isActiveSpeaker) return input.quality === "poor" && input.poorStreak >= 3 ? "low" : "ok";
  if (input.quality === "poor" && input.poorStreak >= 2) return "pause";
  if (input.quality === "poor") return "low";
  return "ok";
}
