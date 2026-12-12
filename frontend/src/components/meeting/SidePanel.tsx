"use client";

import { useState } from "react";
import { MicOff, Send, UserX, X } from "lucide-react";
import type { ChatMessage, RoomParticipant } from "@/lib/types";

interface SidePanelProps {
  kind: "participants" | "chat";
  participants: RoomParticipant[];
  messages: ChatMessage[];
  onSendMessage: (text: string) => void;
  /** Host controls are hidden for participants; the server enforces them. */
  isHost: boolean;
  onMuteAll: () => void;
  onRemoveParticipant: (peerId: string) => void;
  onClose: () => void;
}

export default function SidePanel({
  kind,
  participants,
  messages,
  onSendMessage,
  isHost,
  onMuteAll,
  onRemoveParticipant,
  onClose,
}: SidePanelProps) {
  const [draft, setDraft] = useState("");

  function send(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    onSendMessage(draft.trim());
    setDraft("");
  }

  return (
    <aside className="flex w-full shrink-0 flex-col bg-white text-zoom-dark sm:w-80">
      <div className="flex items-center justify-between border-b border-zoom-border px-4 py-3">
        <h2 className="font-semibold">
          {kind === "participants" ? `Participants (${participants.length})` : "Meeting chat"}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close panel"
          className="rounded-full p-1.5 text-zoom-grey hover:bg-zoom-light"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {kind === "participants" ? (
        <>
          {isHost && participants.length > 1 && (
            <div className="border-b border-zoom-border px-4 py-2">
              <button
                type="button"
                onClick={onMuteAll}
                className="flex items-center gap-2 rounded-lg border border-zoom-border px-3 py-1.5 text-sm font-medium hover:bg-zoom-light"
              >
                <MicOff className="h-4 w-4" /> Mute all
              </button>
            </div>
          )}
          <ul className="flex-1 overflow-y-auto px-4 py-3">
          {participants.map((participant) => (
            <li key={participant.peerId} className="flex items-center gap-3 py-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-zoom-blue text-sm font-semibold text-white">
                {participant.displayName.slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  {participant.displayName}{participant.isSelf ? " (You)" : ""}
                </span>
                <span className="block text-xs capitalize text-zoom-grey">
                  {participant.role}
                  {participant.muted ? " · muted" : ""}
                  {participant.videoOff ? " · video off" : ""}
                </span>
              </span>
              {isHost && !participant.isSelf && (
                <button
                  type="button"
                  onClick={() => onRemoveParticipant(participant.peerId)}
                  aria-label={`Remove ${participant.displayName}`}
                  title="Remove from meeting"
                  className="rounded-full p-1.5 text-red-600 hover:bg-red-50"
                >
                  <UserX className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
            {participants.length === 0 && (
              <li className="py-6 text-center text-sm text-zoom-grey">No one has joined yet.</li>
            )}
          </ul>
        </>
      ) : (
        <>
          <div className="flex-1 overflow-y-auto px-4 py-3">
            {messages.length === 0 ? (
              <p className="py-6 text-center text-sm text-zoom-grey">
                Messages you send in this meeting will appear here.
              </p>
            ) : (
              messages.map((message) => (
                <div key={message.id} className="py-1.5 text-sm">
                  <span className="font-semibold">{message.sender} </span>
                  <span className="text-xs text-zoom-grey">
                    {new Date(message.sentAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  <span className="block">{message.text}</span>
                </div>
              ))
            )}
          </div>
          <form onSubmit={send} className="flex gap-2 border-t border-zoom-border p-3">
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Type a message"
              className="min-w-0 flex-1 rounded-lg border border-zoom-border px-3 py-2 text-sm outline-none focus:border-zoom-blue"
            />
            <button
              type="submit"
              aria-label="Send message"
              className="rounded-lg bg-zoom-blue px-3 text-white hover:bg-blue-700"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </>
      )}
    </aside>
  );
}
