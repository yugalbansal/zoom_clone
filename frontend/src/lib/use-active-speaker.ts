"use client";

/**
 * Finds who is talking from audio levels (Web Audio AnalyserNode), for the
 * green speaking outline and Speaker View. Nothing is recorded or sent.
 */

import { useEffect, useRef, useState } from "react";

const THRESHOLD = 0.04;

export function useActiveSpeaker(streams: Record<string, MediaStream | null>): string | null {
  const [speaker, setSpeaker] = useState<string | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const key = Object.entries(streams)
    .map(([id, stream]) => `${id}:${stream?.getAudioTracks().map(track => track.id).join(",") ?? ""}`)
    .join("|");

  useEffect(() => {
    const AudioCtor = typeof window !== "undefined" ? window.AudioContext : undefined;
    if (!AudioCtor) return;
    const context = contextRef.current ?? new AudioCtor();
    contextRef.current = context;
    // Browsers start audio contexts suspended until the user interacts.
    const resume = () => void context.resume().catch(() => undefined);
    document.addEventListener("pointerdown", resume);
    resume();

    const meters: { id: string; analyser: AnalyserNode; source: MediaStreamAudioSourceNode; data: Uint8Array }[] = [];
    for (const [id, stream] of Object.entries(streams)) {
      if (!stream || !stream.getAudioTracks().length) continue;
      try {
        const source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        meters.push({ id, analyser, source, data: new Uint8Array(analyser.fftSize) });
      } catch {
        // A stream without a live audio track; skip it.
      }
    }
    // If the previous speaker's stream is gone, clear the highlight
    // now instead of waiting for a quiet period that never starts.
    setSpeaker(previous => previous && meters.some(meter => meter.id === previous) ? previous : null);
    let current: string | null = null;
    let quietSince = 0;
    const timer = window.setInterval(() => {
      let loudest: string | null = null;
      let loudestLevel = THRESHOLD;
      for (const meter of meters) {
        meter.analyser.getByteTimeDomainData(meter.data);
        let sum = 0;
        for (let index = 0; index < meter.data.length; index += 1) {
          const centred = (meter.data[index] - 128) / 128;
          sum += centred * centred;
        }
        const level = Math.sqrt(sum / meter.data.length);
        if (level > loudestLevel) {
          loudest = meter.id;
          loudestLevel = level;
        }
      }
      if (loudest) {
        quietSince = 0;
        if (loudest !== current) {
          current = loudest;
          setSpeaker(loudest);
        }
      } else if (current) {
        // Hold the last speaker briefly so the highlight does not flicker.
        quietSince ||= Date.now();
        if (Date.now() - quietSince > 1500) {
          current = null;
          setSpeaker(null);
        }
      }
    }, 250);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("pointerdown", resume);
      meters.forEach(meter => meter.source.disconnect());
    };
    // `key` captures which audio tracks are present.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => () => void contextRef.current?.close().catch(() => undefined), []);

  return speaker;
}
