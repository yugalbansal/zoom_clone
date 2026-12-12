"use client";

import { useEffect, useState } from "react";
import { Shuffle, X } from "lucide-react";
import type { RoomParticipant } from "@/lib/types";

interface BreakoutRoomsProps {
  isHost: boolean;
  participants: RoomParticipant[];
  rooms: string[];
  selfGroup: number;
  onOpen: (rooms: string[], assignments: Record<string, number>) => void;
  onClose: () => void;
  onBroadcast: (text: string) => void;
  onJoin: (group: number) => void;
  onDismiss: () => void;
}

/**
 * Host: create rooms, assign people (automatically or by hand), open and
 * close them, broadcast a message. Participants: see their room and return
 * to the main session. Media and chat are scoped per room by the server
 * and the WebRTC mesh.
 */
export default function BreakoutRooms({ isHost, participants, rooms, selfGroup, onOpen, onClose, onBroadcast, onJoin, onDismiss }: BreakoutRoomsProps) {
  const others = participants.filter(participant => !participant.isSelf);
  const [count, setCount] = useState(Math.max(1, Math.min(4, Math.ceil(others.length / 2))));
  const [assignments, setAssignments] = useState<Record<string, number>>({});
  const [message, setMessage] = useState("");
  const open = rooms.length > 0;

  // Seed an even split for newcomers only; manual assignments the
  // host already made survive people joining or leaving.
  useEffect(() => {
    if (open) return;
    setAssignments(current => {
      const next: Record<string, number> = {};
      others.forEach((participant, index) => {
        next[participant.peerId] = current[participant.peerId] ?? (index % count) + 1;
      });
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, others.map(participant => participant.peerId).join(","), open]);

  function shuffle() {
    const shuffled = [...others].sort(() => Math.random() - 0.5);
    setAssignments(Object.fromEntries(shuffled.map((participant, index) => [participant.peerId, (index % count) + 1])));
  }

  const roomNames = Array.from({ length: count }, (_, index) => `Room ${index + 1}`);
  const select = "h-8 rounded-lg border border-gray-600 bg-zoom-room-panel px-2 text-sm";

  return (
    <aside aria-label="Breakout rooms" className="absolute inset-y-1 right-0 z-30 flex w-full max-w-[398px] shrink-0 flex-col overflow-hidden rounded-2xl border border-zoom-room-divider bg-zoom-room-panel text-sm text-white md:static md:my-1 md:w-[398px]">
      <header className="relative flex h-12 shrink-0 items-center justify-center border-b border-zoom-room-divider font-semibold">
        Breakout Rooms
        <button type="button" aria-label="Close breakout rooms" onClick={onDismiss} className="absolute right-3 rounded p-1 text-white/75 hover:bg-white/10"><X size={18} /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {!isHost && (
          <div className="space-y-3">
            <p>{selfGroup === 0 ? "You are in the main session." : `You are in ${rooms[selfGroup - 1] ?? `Room ${selfGroup}`}.`}</p>
            {selfGroup !== 0 && <button type="button" onClick={() => onJoin(0)} className="rounded-full bg-zoom-room-blue px-4 py-1.5">Leave Room</button>}
            {!open && <p className="text-white/55">The host has not opened breakout rooms.</p>}
          </div>
        )}
        {isHost && !open && (
          <div className="space-y-4">
            <label className="flex items-center justify-between gap-3">Number of rooms
              <select aria-label="Number of rooms" value={count} onChange={event => setCount(Number(event.target.value))} className={select}>
                {Array.from({ length: 10 }, (_, index) => index + 1).map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <div className="flex items-center justify-between text-white/60">
              <span>{others.length} participant{others.length === 1 ? "" : "s"} · about {Math.ceil(others.length / count) || 0} per room</span>
              <button type="button" onClick={shuffle} className="inline-flex items-center gap-1 text-[#4f9bff]"><Shuffle size={14} />Recreate</button>
            </div>
            {others.length === 0 && <p className="rounded-lg bg-white/5 p-3 text-white/60">Invite participants to assign them to rooms.</p>}
            <ul className="space-y-2">
              {others.map(participant => (
                <li key={participant.peerId} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate">{participant.displayName}</span>
                  <select aria-label={`Room for ${participant.displayName}`} value={assignments[participant.peerId] ?? 0} onChange={event => setAssignments(current => ({ ...current, [participant.peerId]: Number(event.target.value) }))} className={select}>
                    <option value={0}>Main session</option>
                    {roomNames.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
                  </select>
                </li>
              ))}
            </ul>
          </div>
        )}
        {isHost && open && (
          <div className="space-y-4">
            {[...rooms.map((name, index) => ({ name, group: index + 1 })), { name: "Main session", group: 0 }].map(({ name, group }) => {
              const members = participants.filter(participant => (participant.isSelf ? selfGroup : participant.group) === group);
              return (
                <section key={group} className="rounded-lg bg-white/5 p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="font-semibold">{name}</h3>
                    {selfGroup !== group && <button type="button" onClick={() => onJoin(group)} className="text-[#4f9bff]">{group === 0 ? "Return" : "Join"}</button>}
                  </div>
                  <p className="text-white/60">{members.length ? members.map(member => member.isSelf ? `${member.displayName} (me)` : member.displayName).join(", ") : "No one"}</p>
                </section>
              );
            })}
            <form onSubmit={event => { event.preventDefault(); if (message.trim()) { onBroadcast(message.trim()); setMessage(""); } }} className="space-y-2">
              <label className="block text-white/60" htmlFor="breakout-broadcast">Broadcast a message to all rooms</label>
              <div className="flex gap-2">
                <input id="breakout-broadcast" value={message} maxLength={500} onChange={event => setMessage(event.target.value)} placeholder="Message" className="h-8 min-w-0 flex-1 rounded-lg border border-gray-600 bg-transparent px-2" />
                <button type="submit" disabled={!message.trim()} className="rounded-lg bg-zoom-room-blue px-3 disabled:opacity-40">Send</button>
              </div>
            </form>
          </div>
        )}
      </div>
      {isHost && (
        <footer className="flex shrink-0 justify-end gap-2 border-t border-zoom-room-divider p-3">
          {open
            ? <button type="button" onClick={onClose} className="rounded-full bg-zoom-room-end px-4 py-1.5">Close All Rooms</button>
            : <button type="button" disabled={others.length === 0} onClick={() => onOpen(roomNames, assignments)} className="rounded-full bg-zoom-room-blue px-4 py-1.5 disabled:opacity-40">Open All Rooms</button>}
        </footer>
      )}
    </aside>
  );
}
