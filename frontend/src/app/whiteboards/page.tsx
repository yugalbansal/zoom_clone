"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import Sidebar from "@/components/Sidebar";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

interface Stroke {
  color: string;
  width: number;
  points: number[][];
  erase?: boolean;
}

interface BoardListItem {
  meeting_code: string;
  formatted_code: string;
  title: string;
  status: string;
  start_time: string;
  stroke_count: number;
  updated_at: string;
}

function BoardCanvas({ strokes }: { strokes: Stroke[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const stroke of strokes) {
      if (stroke.points.length === 0) continue;
      context.strokeStyle = stroke.erase ? "#ffffff" : stroke.color;
      context.lineWidth = stroke.width;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.beginPath();
      stroke.points.forEach(([x, y], index) => {
        const px = x * canvas.width;
        const py = y * canvas.height;
        if (index === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      });
      context.stroke();
    }
  }, [strokes]);

  return <canvas ref={canvasRef} width={960} height={540} className="aspect-video w-full rounded-xl border border-zoom-border" aria-label="Whiteboard drawing" />;
}

/** Saved whiteboards from meetings, rendered read-only. */
export default function WhiteboardsPage() {
  const [boards, setBoards] = useState<BoardListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [openBoards, setOpenBoards] = useState<{ group: number; strokes: Stroke[] }[]>([]);
  const [openTitle, setOpenTitle] = useState("");

  useEffect(() => {
    api
      .listWhiteboards()
      .then(result => setBoards(result.whiteboards))
      .catch(err => setError(err instanceof ApiError ? err.message : "Could not load whiteboards."))
      .finally(() => setLoading(false));
  }, []);

  const open = async (code: string) => {
    setOpenCode(code);
    setError("");
    try {
      const result = await api.getWhiteboard(code);
      setOpenTitle(result.title);
      setOpenBoards(result.boards.filter(board => board.strokes.length > 0));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not open that whiteboard.");
    }
  };

  return (
    <div className="min-h-screen bg-white text-zoom-dark">
      <Navbar />
      <div className="lg:grid lg:grid-cols-[clamp(215px,22vw,300px)_minmax(0,1fr)]">
        <Sidebar activeItem="Whiteboards" />
        <main className="min-w-0 px-5 py-8 sm:px-8">
          <h1 className="text-2xl font-semibold">Whiteboards</h1>
          <p className="mt-1 text-sm text-zoom-grey">Boards shared in your meetings, saved automatically.</p>
          {loading && <p role="status" className="mt-6 text-sm text-zoom-grey">Loading whiteboards…</p>}
          {error && <p role="alert" className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {!loading && !error && boards.length === 0 && (
            <p className="mt-6 text-sm text-zoom-grey">No whiteboards yet. Share a whiteboard in a meeting and it will be saved here.</p>
          )}
          <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
            <ul className="divide-y divide-zoom-border rounded-2xl border border-zoom-border">
              {boards.map(board => (
                <li key={board.meeting_code}>
                  <button
                    type="button"
                    onClick={() => void open(board.meeting_code)}
                    className={`block w-full px-4 py-3 text-left hover:bg-blue-50 ${openCode === board.meeting_code ? "bg-blue-50" : ""}`}
                  >
                    <span className="block break-words font-semibold">{board.title}</span>
                    <span className="mt-0.5 block text-sm text-zoom-grey">{formatDateTime(board.updated_at)} · {board.stroke_count} strokes</span>
                    <span className="mt-0.5 block text-xs text-zoom-grey">Meeting ID {board.formatted_code}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="min-w-0">
              {openCode ? (
                <article className="rounded-2xl border border-zoom-border p-5">
                  <h2 className="break-words text-lg font-semibold">{openTitle}</h2>
                  {openBoards.length === 0 ? (
                    <p className="mt-3 text-sm text-zoom-grey">This board is empty.</p>
                  ) : (
                    openBoards.map(board => (
                      <div key={board.group} className="mt-4">
                        {board.group > 0 && <p className="mb-2 text-sm font-semibold">Breakout room {board.group}</p>}
                        <BoardCanvas strokes={board.strokes} />
                      </div>
                    ))
                  )}
                  <Link href={`/meetings/${openCode}`} className="mt-5 inline-block rounded-full border border-zoom-border px-4 py-1.5 text-sm font-medium hover:bg-zoom-light">
                    Meeting details
                  </Link>
                </article>
              ) : (
                boards.length > 0 && <p className="text-sm text-zoom-grey">Select a whiteboard to view it.</p>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
