"use client";

/**
 * Live captions with the browser's built-in speech recognition (Web Speech
 * API, available in Chrome and Edge). Each participant transcribes only
 * their own microphone and shares the text over the meeting socket, so no
 * audio ever leaves the browser for transcription by this app.
 */

import { useEffect, useRef, useState } from "react";

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export function captionsSupported(): boolean {
  return recognitionConstructor() !== null;
}

export function useCaptions({
  enabled,
  muted,
  language,
  onText,
}: {
  enabled: boolean;
  muted: boolean;
  language: string;
  onText: (text: string, final: boolean) => void;
}) {
  const [error, setError] = useState("");
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  useEffect(() => {
    const Constructor = recognitionConstructor();
    // Never transcribe a muted microphone.
    if (!enabled || muted || !Constructor) return;
    let stopped = false;
    let lastInterim = 0;
    const recognition = new Constructor();
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const text = result[0].transcript.trim();
        if (!text) continue;
        if (result.isFinal) {
          onTextRef.current(text, true);
        } else if (Date.now() - lastInterim > 350) {
          // Interim text keeps captions live without flooding the socket.
          lastInterim = Date.now();
          onTextRef.current(text, false);
        }
      }
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        stopped = true;
        setError("Microphone access is needed for captions.");
      }
    };
    // Chrome ends recognition after silence; keep it running while enabled.
    recognition.onend = () => {
      if (!stopped) {
        try {
          recognition.start();
        } catch {
          // Already restarting.
        }
      }
    };
    setError("");
    try {
      recognition.start();
    } catch {
      setError("Captions could not start in this browser.");
    }
    return () => {
      stopped = true;
      recognition.onend = null;
      recognition.abort();
    };
  }, [enabled, muted, language]);

  return { supported: captionsSupported(), error };
}
