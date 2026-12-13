"use client";

import { useState } from "react";
import Modal from "./Modal";
import CopyInviteButton from "./CopyInviteButton";
import { api, ApiError } from "@/lib/api";
import type { Meeting } from "@/lib/types";

interface ScheduleMeetingModalProps {
  onClose: () => void;
  onScheduled: () => void;
  /** Prefilled start (e.g. the calendar cell the user clicked). */
  initialStart?: Date;
}

function defaultDateTime(initial?: Date): string {
  const date = initial ? new Date(initial) : new Date(Date.now() + 30 * 60 * 1000);
  date.setSeconds(0, 0);
  // datetime-local wants local time without a timezone suffix.
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function ScheduleMeetingModal({ onClose, onScheduled, initialStart }: ScheduleMeetingModalProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startTime, setStartTime] = useState(() => defaultDateTime(initialStart));
  const [duration, setDuration] = useState(30);
  const [passcodeEnabled, setPasscodeEnabled] = useState(true);
  const [waitingRoom, setWaitingRoom] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<Meeting | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!title.trim()) {
      setError("Enter a meeting title.");
      return;
    }
    setSubmitting(true);
    try {
      const meeting = await api.scheduleMeeting({
        title: title.trim(),
        description: description.trim(),
        start_time: new Date(startTime).toISOString(),
        duration_minutes: duration,
        passcode_enabled: passcodeEnabled,
        waiting_room: waitingRoom,
      });
      setCreated(meeting);
      onScheduled();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not schedule the meeting.");
    } finally {
      setSubmitting(false);
    }
  }

  if (created) {
    return (
      <Modal title="Meeting scheduled" onClose={onClose}>
        <div className="flex flex-col gap-3 text-sm">
          <p>
            <span className="font-semibold">{created.title}</span> is in your Upcoming meetings.
          </p>
          <p className="text-zoom-grey">Meeting ID: {created.formatted_code}</p>
          {created.passcode && <p className="text-zoom-grey">Passcode: {created.passcode}</p>}
          <div className="flex gap-2">
            <CopyInviteButton meetingCode={created.meeting_code} pwd={created.invite_pwd} />
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-zoom-blue px-4 py-1.5 font-semibold text-white hover:bg-blue-700"
            >
              Done
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  const inputClass =
    "min-w-0 rounded-lg border border-zoom-border px-3 py-2.5 font-normal outline-none focus:border-zoom-blue focus:ring-2 focus:ring-blue-100";

  return (
    <Modal title="Schedule Meeting" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Title
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Team sync"
            required maxLength={200}
            autoFocus
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Description <span className="font-normal text-zoom-grey">(optional)</span>
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            maxLength={2000}
            className={inputClass}
          />
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Date and time
            <input
              type="datetime-local"
              required
              value={startTime}
              onChange={(event) => setStartTime(event.target.value)}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Duration (minutes)
            <input
              type="number"
              min={5}
              max={1440}
              step={1}
              inputMode="numeric"
              list="duration-presets"
              value={duration}
              onChange={(event) => setDuration(Math.min(1440, Math.max(0, Number(event.target.value) || 0)))}
              onBlur={() => setDuration((value) => Math.min(1440, Math.max(5, value || 30)))}
              className={inputClass}
            />
            <datalist id="duration-presets">
              {[15, 30, 45, 60, 90, 120].map((minutes) => (
                <option key={minutes} value={minutes} label={`${minutes} minutes`} />
              ))}
            </datalist>
          </label>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={passcodeEnabled} onChange={(event) => setPasscodeEnabled(event.target.checked)} className="accent-zoom-blue" />
            Require passcode
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={waitingRoom} onChange={(event) => setWaitingRoom(event.target.checked)} className="accent-zoom-blue" />
            Waiting room
          </label>
        </div>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-zoom-blue py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {submitting ? "Scheduling…" : "Schedule"}
        </button>
      </form>
    </Modal>
  );
}
