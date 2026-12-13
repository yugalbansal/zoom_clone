"use client";

import { useEffect, useRef, useState } from "react";
import type { UserSettings } from "@/lib/settings";
import type { SettingKey } from "./settings-meta";

/** Camera / microphone / speaker pickers with live preview and tests. */
export default function DevicesSection({
  settings,
  onChange,
}: {
  settings: UserSettings;
  onChange: (key: SettingKey, value: UserSettings[SettingKey]) => void;
}) {
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceInfo[]>([]);
  const [micLevel, setMicLevel] = useState(0);
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);

  const stop = () => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    setStarted(false);
    setMicLevel(0);
  };

  useEffect(() => stop, []);

  const start = async () => {
    setError("");
    try {
      stop();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: settings.camera_id ? { deviceId: { exact: settings.camera_id } } : true,
        audio: settings.mic_id ? { deviceId: { exact: settings.mic_id } } : true,
      });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameras(devices.filter(device => device.kind === "videoinput"));
      setMics(devices.filter(device => device.kind === "audioinput"));
      setSpeakers(devices.filter(device => device.kind === "audiooutput"));
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        data.forEach(value => { peak = Math.max(peak, Math.abs(value - 128) / 128); });
        setMicLevel(Math.min(1, peak * 1.6));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
      setStarted(true);
    } catch {
      setError("Camera or microphone access was blocked. Allow access in your browser, then try again.");
    }
  };

  const playSpeakerTest = async () => {
    const context = new AudioContext();
    const destination = context.createMediaStreamDestination();
    const oscillator = context.createOscillator();
    oscillator.frequency.value = 440;
    oscillator.connect(destination);
    const audio = new Audio();
    audio.srcObject = destination.stream;
    const sinkable = audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (settings.speaker_id && sinkable.setSinkId) {
      try {
        await sinkable.setSinkId(settings.speaker_id);
      } catch {
        /* fall back to the default output */
      }
    }
    void audio.play().catch(() => undefined);
    oscillator.start();
    window.setTimeout(() => {
      oscillator.stop();
      void context.close();
    }, 700);
  };

  const selectClass = "w-full rounded-lg border border-zoom-border px-3 py-2 text-sm";
  return (
    <div className="space-y-5 py-4">
      <p className="text-sm text-zoom-grey">
        Choose the camera, microphone and speaker used when you join meetings. Selections save to your account and apply in the meeting room.
      </p>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          Camera
          <select aria-label="Camera" className={`${selectClass} mt-1.5`} value={settings.camera_id} onChange={event => onChange("camera_id", event.target.value)}>
            <option value="">System default</option>
            {cameras.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Microphone
          <select aria-label="Microphone" className={`${selectClass} mt-1.5`} value={settings.mic_id} onChange={event => onChange("mic_id", event.target.value)}>
            <option value="">System default</option>
            {mics.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Speaker
          <select aria-label="Speaker" className={`${selectClass} mt-1.5`} value={settings.speaker_id} onChange={event => onChange("speaker_id", event.target.value)}>
            <option value="">System default</option>
            {speakers.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>{device.label || `Speaker ${index + 1}`}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {started ? (
          <button type="button" onClick={stop} className="rounded-full border border-zoom-border px-5 py-2 text-sm font-semibold hover:bg-zoom-light">Stop preview</button>
        ) : (
          <button type="button" onClick={() => void start()} className="rounded-full bg-zoom-blue px-5 py-2 text-sm font-semibold text-white hover:bg-[#0a4fe0]">Start preview &amp; test</button>
        )}
        <button type="button" onClick={() => void playSpeakerTest()} className="rounded-full border border-zoom-border px-5 py-2 text-sm font-semibold hover:bg-zoom-light">Test speaker</button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="overflow-hidden rounded-xl bg-zoom-dark">
          <video ref={videoRef} autoPlay playsInline muted className="aspect-video w-full object-cover" aria-label="Camera preview" />
        </div>
        <div>
          <p className="text-sm font-medium">Microphone level</p>
          <div className="mt-2 h-3 overflow-hidden rounded-full bg-zoom-work-bg" role="meter" aria-label="Microphone level" aria-valuenow={Math.round(micLevel * 100)}>
            <div className="h-full rounded-full bg-green-500 transition-[width] duration-75" style={{ width: `${Math.round(micLevel * 100)}%` }} />
          </div>
          <p className="mt-2 text-sm text-zoom-grey">{started ? "Speak to see the level move." : "Start the preview to test your microphone."}</p>
        </div>
      </div>
    </div>
  );
}
