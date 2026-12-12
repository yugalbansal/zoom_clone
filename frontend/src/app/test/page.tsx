"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Mic, Video } from "lucide-react";
import Navbar from "@/components/Navbar";

/**
 * Test Audio and Video: camera preview, live microphone level and device
 * pickers, like zoom.us/test. Everything stays in the browser.
 */
export default function TestAudioVideoPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [cameraId, setCameraId] = useState("");
  const [microphoneId, setMicrophoneId] = useState("");
  const [level, setLevel] = useState(0);
  const [error, setError] = useState("");
  const [speakerPlaying, setSpeakerPlaying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let active: MediaStream | null = null;
    navigator.mediaDevices
      .getUserMedia({
        video: cameraId ? { deviceId: { exact: cameraId } } : true,
        audio: microphoneId ? { deviceId: { exact: microphoneId } } : true,
      })
      .then(async media => {
        if (cancelled) {
          media.getTracks().forEach(track => track.stop());
          return;
        }
        active = media;
        setStream(media);
        setError("");
        const devices = await navigator.mediaDevices.enumerateDevices();
        setCameras(devices.filter(device => device.kind === "videoinput"));
        setMicrophones(devices.filter(device => device.kind === "audioinput"));
      })
      .catch(() => setError("Allow camera and microphone access in your browser to run the test."));
    return () => {
      cancelled = true;
      active?.getTracks().forEach(track => track.stop());
    };
  }, [cameraId, microphoneId]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
    if (!stream?.getAudioTracks().length) return;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    const timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let index = 0; index < data.length; index += 1) {
        const centred = (data[index] - 128) / 128;
        sum += centred * centred;
      }
      setLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
    }, 100);
    return () => {
      window.clearInterval(timer);
      source.disconnect();
      void context.close();
    };
  }, [stream]);

  function playTone() {
    // A short two-note chime to check the speakers.
    const context = new AudioContext();
    [523.25, 659.25].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, context.currentTime + index * 0.35);
      gain.gain.exponentialRampToValueAtTime(0.25, context.currentTime + index * 0.35 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + index * 0.35 + 0.33);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(context.currentTime + index * 0.35);
      oscillator.stop(context.currentTime + index * 0.35 + 0.34);
    });
    setSpeakerPlaying(true);
    const timer = window.setTimeout(() => {
      setSpeakerPlaying(false);
      void context.close();
    }, 900);
    return () => window.clearTimeout(timer);
  }

  useEffect(() => {
    const refresh = () => { void navigator.mediaDevices.enumerateDevices().then(devices => { setCameras(devices.filter(d => d.kind === "videoinput")); setMicrophones(devices.filter(d => d.kind === "audioinput")); }).catch(() => undefined); };
    navigator.mediaDevices?.addEventListener?.("devicechange", refresh);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", refresh);
  }, []);

  const select = "mt-1 h-10 w-full rounded-xl border border-[#b9bac8] bg-white px-3 text-sm";

  return (
    <div className="min-h-dvh bg-white text-zoom-dark">
      <Navbar />
      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-2xl font-semibold">Test Audio and Video</h1>
        <p className="mt-2 text-sm text-zoom-grey">Check your camera, microphone and speakers before you join a meeting.</p>
        {error && <p role="alert" className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="mt-6 grid gap-6 md:grid-cols-[minmax(0,1fr)_260px]">
          <div className="relative aspect-video overflow-hidden rounded-2xl bg-zoom-room-stage">
            <video ref={videoRef} autoPlay playsInline muted className="h-full w-full -scale-x-100 object-cover" />
            {!stream && <p className="absolute inset-0 grid place-items-center text-sm text-white/70">Starting camera…</p>}
          </div>
          <div className="space-y-5 text-sm">
            <label className="block"><span className="flex items-center gap-2 font-semibold"><Video size={16} />Camera</span>
              <select aria-label="Camera" value={cameraId} onChange={event => setCameraId(event.target.value)} className={select}>
                <option value="">Default camera</option>
                {cameras.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}
              </select>
            </label>
            <label className="block"><span className="flex items-center gap-2 font-semibold"><Mic size={16} />Microphone</span>
              <select aria-label="Microphone" value={microphoneId} onChange={event => setMicrophoneId(event.target.value)} className={select}>
                <option value="">Default microphone</option>
                {microphones.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
              </select>
            </label>
            <div>
              <p className="font-semibold">Input level</p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-zoom-light" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)} aria-label="Microphone level">
                <div className="h-full rounded-full bg-[#23d959] transition-[width] duration-100" style={{ width: `${Math.round(level * 100)}%` }} />
              </div>
              <p className="mt-1 text-xs text-zoom-grey">Speak to see the bar move.</p>
            </div>
            <button type="button" onClick={playTone} disabled={speakerPlaying} className="w-full rounded-xl border border-zoom-blue py-2 font-semibold text-zoom-blue disabled:opacity-60">{speakerPlaying ? "Playing…" : "Test Speaker"}</button>
            <Link href="/wc/home" className="block rounded-xl bg-zoom-blue py-2 text-center font-semibold text-white hover:bg-blue-700">Done</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
