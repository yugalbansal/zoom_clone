"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Eraser, Pencil, Trash2, X } from "lucide-react";
import type { WhiteboardStroke } from "@/lib/types";

const COLORS = ["#232333", "#0b5cff", "#e02828", "#00a85a", "#f5a700", "#8e44ff"];

interface WhiteboardProps {
  strokes: WhiteboardStroke[];
  canDraw: boolean;
  canClear: boolean;
  onStroke: (stroke: WhiteboardStroke) => void;
  onClear: () => void;
  onClose: () => void;
}

/**
 * Shared whiteboard. Points are stored normalised to 0..1, so a stroke
 * drawn on a laptop lands in the same place on a phone. Each finished
 * stroke is sent once over the meeting socket; the server keeps the list
 * so people who join later see the same board.
 */
export default function Whiteboard({ strokes, canDraw, canClear, onStroke, onClear, onClose }: WhiteboardProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const drawingRef = useRef<WhiteboardStroke | null>(null);
  const [color, setColor] = useState(COLORS[0]);
  const [tool, setTool] = useState<"pen" | "eraser">("pen");

  const drawStroke = useCallback((context: CanvasRenderingContext2D, stroke: WhiteboardStroke, width: number, height: number) => {
    if (!stroke.points.length) return;
    context.save();
    context.globalCompositeOperation = stroke.erase ? "destination-out" : "source-over";
    context.strokeStyle = stroke.color;
    context.fillStyle = stroke.color;
    context.lineWidth = stroke.width * (width / 1000);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    const [firstX, firstY] = stroke.points[0];
    context.moveTo(firstX * width, firstY * height);
    if (stroke.points.length === 1) {
      context.arc(firstX * width, firstY * height, context.lineWidth / 2, 0, Math.PI * 2);
      context.fill();
    } else {
      stroke.points.slice(1).forEach(([x, y]) => context.lineTo(x * width, y * height));
      context.stroke();
    }
    context.restore();
  }, []);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;
    const ratio = window.devicePixelRatio || 1;
    const { width, height } = wrapper.getBoundingClientRect();
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    strokes.forEach(stroke => drawStroke(context, stroke, width, height));
    if (drawingRef.current) drawStroke(context, drawingRef.current, width, height);
  }, [drawStroke, strokes]);

  useEffect(() => {
    redraw();
    const observer = new ResizeObserver(redraw);
    if (wrapperRef.current) observer.observe(wrapperRef.current);
    return () => observer.disconnect();
  }, [redraw]);

  function point(event: React.PointerEvent): [number, number] {
    const rect = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    return [clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height)];
  }

  function start(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!canDraw) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = tool === "eraser"
      ? { color: "#000000", width: 24, points: [point(event)], erase: true }
      : { color, width: 4, points: [point(event)] };
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && wrapper && context) {
      const { width, height } = wrapper.getBoundingClientRect();
      drawStroke(context, drawingRef.current, width, height);
    }
  }

  function move(event: React.PointerEvent<HTMLCanvasElement>) {
    const stroke = drawingRef.current;
    if (!stroke) return;
    const next = point(event);
    const last = stroke.points[stroke.points.length - 1];
    // Skip sub-pixel moves to keep strokes small on the wire.
    if (Math.abs(next[0] - last[0]) + Math.abs(next[1] - last[1]) < 0.002) return;
    if (stroke.points.length >= 2000) return;
    stroke.points.push(next);
    // Draw only the new segment; repainting every stroke on each
    // pointer move makes long boards quadratic.
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && wrapper && context) {
      const { width, height } = wrapper.getBoundingClientRect();
      drawStroke(context, { ...stroke, points: [last, next] }, width, height);
    }
  }

  function end() {
    const stroke = drawingRef.current;
    drawingRef.current = null;
    if (stroke) onStroke(stroke);
  }

  function download() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Export on white, like a saved Zoom whiteboard.
    const output = document.createElement("canvas");
    output.width = canvas.width;
    output.height = canvas.height;
    const context = output.getContext("2d");
    if (!context) return;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, output.width, output.height);
    context.drawImage(canvas, 0, 0);
    const anchor = document.createElement("a");
    anchor.href = output.toDataURL("image/png");
    anchor.download = "whiteboard.png";
    anchor.click();
  }

  const toolButton = "grid size-9 place-items-center rounded-lg hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <section aria-label="Whiteboard" className="flex h-full w-full flex-col overflow-hidden rounded-md bg-white text-zoom-dark">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-black/10 px-2">
        <span className="mr-2 px-2 text-sm font-semibold">Whiteboard</span>
        <button type="button" aria-label="Pen" aria-pressed={tool === "pen"} disabled={!canDraw} onClick={() => setTool("pen")} className={`${toolButton} ${tool === "pen" ? "bg-blue-50 text-zoom-blue" : ""}`}><Pencil size={17} /></button>
        <button type="button" aria-label="Eraser" aria-pressed={tool === "eraser"} disabled={!canDraw} onClick={() => setTool("eraser")} className={`${toolButton} ${tool === "eraser" ? "bg-blue-50 text-zoom-blue" : ""}`}><Eraser size={17} /></button>
        <span className="mx-1 h-6 w-px bg-black/10" />
        {COLORS.map(option => (
          <button key={option} type="button" aria-label={`Colour ${option}`} disabled={!canDraw} onClick={() => { setColor(option); setTool("pen"); }} className={`size-6 rounded-full border-2 disabled:opacity-40 ${color === option && tool === "pen" ? "border-zoom-blue" : "border-white"}`} style={{ backgroundColor: option }} />
        ))}
        <span className="flex-1" />
        <button type="button" aria-label="Clear whiteboard" title="Clear for everyone" disabled={!canClear} onClick={onClear} className={toolButton}><Trash2 size={17} /></button>
        <button type="button" aria-label="Save whiteboard as image" onClick={download} className={toolButton}><Download size={17} /></button>
        <button type="button" aria-label="Close whiteboard" onClick={onClose} className={toolButton}><X size={18} /></button>
      </header>
      {!canDraw && <p className="bg-amber-50 px-3 py-1.5 text-xs text-amber-800">The host has turned off whiteboard editing for participants.</p>}
      <div ref={wrapperRef} className="relative min-h-0 flex-1">
        <canvas
          ref={canvasRef}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          className={`absolute inset-0 h-full w-full touch-none ${canDraw ? (tool === "eraser" ? "cursor-cell" : "cursor-crosshair") : "cursor-not-allowed"}`}
        />
      </div>
    </section>
  );
}
