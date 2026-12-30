import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Eraser, PaintBucket, Paintbrush, Trash2, Undo2 } from 'lucide-react';
import { BRUSH_SIZES, SKETCH_PALETTE, type SketchOp, type StrokeSeg } from './types';

export const CANVAS_W = 960;
export const CANVAS_H = 540;

export interface SketchCanvasHandle {
  applyRemoteOp: (op: SketchOp) => void;
  applyRemoteUndo: (sid: number) => void;
  applyRemoteClear: () => void;
  replaceOps: (ops: SketchOp[]) => void;
}

interface SketchCanvasProps {
  isArtist: boolean;
  interactive: boolean;
  onEmitOp: (op: SketchOp) => void;
  onEmitUndo: (sid: number) => void;
  onEmitClear: () => void;
  onBrushStrokeTick?: () => void;
}

function hexToRgba(hex: string): [number, number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b, 255];
}

const PALETTE_RGBA = SKETCH_PALETTE.map(hexToRgba);

function drawSegment(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  colorIdx: number,
  size: number
): void {
  const color = SKETCH_PALETTE[colorIdx] ?? SKETCH_PALETTE[0];
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, Math.min(40, size));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (x0 === x1 && y0 === y1) {
    ctx.beginPath();
    ctx.arc(x0, y0, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

/** Fast scanline stack flood fill with subtle anti-alias tolerance */
function floodFill(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  colorIdx: number
): void {
  const sx = Math.max(0, Math.min(CANVAS_W - 1, Math.round(startX)));
  const sy = Math.max(0, Math.min(CANVAS_H - 1, Math.round(startY)));
  const img = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
  const data = img.data;
  const targetOffset = (sy * CANVAS_W + sx) * 4;
  const tr = data[targetOffset];
  const tg = data[targetOffset + 1];
  const tb = data[targetOffset + 2];

  const [fr, fg, fb, fa] = PALETTE_RGBA[colorIdx] ?? PALETTE_RGBA[0];
  if (Math.abs(tr - fr) <= 4 && Math.abs(tg - fg) <= 4 && Math.abs(tb - fb) <= 4) return;

  const tol = 46;
  const visited = new Uint8Array(CANVAS_W * CANVAS_H);
  const matches = (x: number, y: number): boolean => {
    const idx = y * CANVAS_W + x;
    if (visited[idx]) return false;
    const o = idx * 4;
    return (
      Math.abs(data[o] - tr) + Math.abs(data[o + 1] - tg) + Math.abs(data[o + 2] - tb) <= tol
    );
  };

  const stack: number[] = [sx, sy];
  while (stack.length > 0) {
    const y = stack.pop()!;
    let x = stack.pop()!;
    while (x > 0 && matches(x - 1, y)) x--;
    let spanUp = false;
    let spanDown = false;
    while (x < CANVAS_W && matches(x, y)) {
      const idx = y * CANVAS_W + x;
      visited[idx] = 1;
      const o = idx * 4;
      data[o] = fr;
      data[o + 1] = fg;
      data[o + 2] = fb;
      data[o + 3] = fa;

      if (y > 0) {
        const upMatch = matches(x, y - 1);
        if (upMatch && !spanUp) {
          stack.push(x, y - 1);
          spanUp = true;
        } else if (!upMatch) {
          spanUp = false;
        }
      }
      if (y < CANVAS_H - 1) {
        const downMatch = matches(x, y + 1);
        if (downMatch && !spanDown) {
          stack.push(x, y + 1);
          spanDown = true;
        } else if (!downMatch) {
          spanDown = false;
        }
      }
      x++;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function clearPaper(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
}

function replayAllOps(ctx: CanvasRenderingContext2D, ops: SketchOp[]): void {
  clearPaper(ctx);
  for (const op of ops) {
    if (op.k === 'c') {
      clearPaper(ctx);
    } else if (op.k === 'f') {
      floodFill(ctx, op.x, op.y, op.c);
    } else if (op.k === 's') {
      for (const seg of op.segs) {
        drawSegment(ctx, seg[0], seg[1], seg[2], seg[3], seg[4], seg[5]);
      }
    }
  }
}

export const SketchCanvas = React.forwardRef<SketchCanvasHandle, SketchCanvasProps>(
  ({ isArtist, interactive, onEmitOp, onEmitUndo, onEmitClear, onBrushStrokeTick }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const opsRef = useRef<SketchOp[]>([]);
    const strokeSidStackRef = useRef<number[]>([]);
    const nextSidRef = useRef(1);
    const activeSidRef = useRef<number | null>(null);
    const drawingRef = useRef(false);
    const lastPtRef = useRef<[number, number] | null>(null);
    const pendingSegsRef = useRef<StrokeSeg[]>([]);
    const flushTimerRef = useRef<number | null>(null);

    const [tool, setTool] = useState<'brush' | 'fill' | 'eraser'>('brush');
    const [colorIdx, setColorIdx] = useState<number>(0);
    const [brushSize, setBrushSize] = useState<number>(BRUSH_SIZES[1]);
    const [canUndo, setCanUndo] = useState(false);

    // Initialize crisp white easel on mount
    useEffect(() => {
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) clearPaper(ctx);
    }, []);

    const flushPending = useCallback(() => {
      if (pendingSegsRef.current.length === 0 || activeSidRef.current === null) return;
      const segs = pendingSegsRef.current.splice(0, pendingSegsRef.current.length);
      const op: SketchOp = { k: 's', sid: activeSidRef.current, segs };
      opsRef.current.push(op);
      onEmitOp(op);
    }, [onEmitOp]);

    useImperativeHandle(ref, () => ({
      applyRemoteOp: (op: SketchOp) => {
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
        opsRef.current.push(op);
        if (op.k === 'c') {
          clearPaper(ctx);
        } else if (op.k === 'f') {
          floodFill(ctx, op.x, op.y, op.c);
        } else if (op.k === 's') {
          for (const seg of op.segs) {
            drawSegment(ctx, seg[0], seg[1], seg[2], seg[3], seg[4], seg[5]);
          }
        }
      },
      applyRemoteUndo: (sid: number) => {
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
        opsRef.current = opsRef.current.filter((o) => !(o.k !== 'c' && o.sid === sid));
        replayAllOps(ctx, opsRef.current);
      },
      applyRemoteClear: () => {
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
        opsRef.current = [];
        strokeSidStackRef.current = [];
        setCanUndo(false);
        clearPaper(ctx);
      },
      replaceOps: (ops: SketchOp[]) => {
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
        opsRef.current = [...ops];
        replayAllOps(ctx, opsRef.current);
      }
    }));

    const handleUndo = useCallback(() => {
      if (!isArtist || !interactive) return;
      const lastSid = strokeSidStackRef.current.pop();
      setCanUndo(strokeSidStackRef.current.length > 0);
      if (lastSid === undefined) return;
      const ctx = canvasRef.current?.getContext('2d');
      opsRef.current = opsRef.current.filter((o) => !(o.k !== 'c' && o.sid === lastSid));
      if (ctx) replayAllOps(ctx, opsRef.current);
      onEmitUndo(lastSid);
    }, [isArtist, interactive, onEmitUndo]);

    const handleClear = useCallback(() => {
      if (!isArtist || !interactive) return;
      const ctx = canvasRef.current?.getContext('2d');
      opsRef.current = [];
      strokeSidStackRef.current = [];
      setCanUndo(false);
      if (ctx) clearPaper(ctx);
      onEmitClear();
    }, [isArtist, interactive, onEmitClear]);

    // Artist keyboard shortcuts
    useEffect(() => {
      if (!isArtist || !interactive) return;
      const onKey = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        const k = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && k === 'z') {
          e.preventDefault();
          handleUndo();
        } else if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) {
          return;
        } else if (k === 'b') {
          setTool('brush');
        } else if (k === 'f') {
          setTool('fill');
        } else if (k === 'e') {
          setTool('eraser');
        } else if (k >= '1' && k <= '4') {
          setBrushSize(BRUSH_SIZES[Number(k) - 1]);
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [isArtist, interactive, handleUndo]);

    useEffect(() => {
      return () => {
        if (flushTimerRef.current !== null) {
          window.clearInterval(flushTimerRef.current);
          flushTimerRef.current = null;
        }
      };
    }, []);

    const toCanvasPt = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = Math.max(0, Math.min(CANVAS_W, Math.round(((e.clientX - rect.left) / rect.width) * CANVAS_W)));
      const y = Math.max(0, Math.min(CANVAS_H, Math.round(((e.clientY - rect.top) / rect.height) * CANVAS_H)));
      return [x, y];
    };

    const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!isArtist || !interactive || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const ctx = canvasRef.current?.getContext('2d');
      if (!ctx) return;
      const [x, y] = toCanvasPt(e);

      const sid = nextSidRef.current++;
      activeSidRef.current = sid;
      strokeSidStackRef.current.push(sid);
      if (strokeSidStackRef.current.length > 24) strokeSidStackRef.current.shift();
      setCanUndo(true);

      const effectiveColor = tool === 'eraser' ? 11 : colorIdx;

      if (tool === 'fill') {
        floodFill(ctx, x, y, effectiveColor);
        const op: SketchOp = { k: 'f', sid, x, y, c: effectiveColor };
        opsRef.current.push(op);
        onEmitOp(op);
        activeSidRef.current = null;
        return;
      }

      drawingRef.current = true;
      lastPtRef.current = [x, y];
      drawSegment(ctx, x, y, x, y, effectiveColor, brushSize);
      pendingSegsRef.current.push([x, y, x, y, effectiveColor, brushSize]);
      onBrushStrokeTick?.();

      if (flushTimerRef.current === null) {
        flushTimerRef.current = window.setInterval(flushPending, 50);
      }
    };

    const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!drawingRef.current || !isArtist || !interactive) return;
      const ctx = canvasRef.current?.getContext('2d');
      if (!ctx || !lastPtRef.current) return;
      const [x, y] = toCanvasPt(e);
      const [lx, ly] = lastPtRef.current;
      // Skip sub-2.5px micro-jitter to cut WebSocket bandwidth while keeping smooth curves
      if (Math.hypot(x - lx, y - ly) < 2.5) return;
      const effectiveColor = tool === 'eraser' ? 11 : colorIdx;
      drawSegment(ctx, lx, ly, x, y, effectiveColor, brushSize);
      pendingSegsRef.current.push([lx, ly, x, y, effectiveColor, brushSize]);
      lastPtRef.current = [x, y];
    };

    const endStroke = useCallback(() => {
      if (!drawingRef.current) return;
      drawingRef.current = false;
      lastPtRef.current = null;
      flushPending();
      activeSidRef.current = null;
      if (flushTimerRef.current !== null) {
        window.clearInterval(flushTimerRef.current);
        flushTimerRef.current = null;
      }
    }, [flushPending]);

    useEffect(() => {
      window.addEventListener('blur', endStroke);
      return () => window.removeEventListener('blur', endStroke);
    }, [endStroke]);

    return (
      <div className="pq-easel-wrap">
        <div className="pq-easel-frame">
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className={`pq-easel-canvas ${isArtist && interactive ? (tool === 'fill' ? 'is-fill' : 'is-draw') : ''}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endStroke}
            onPointerCancel={endStroke}
            onPointerLeave={endStroke}
          />
          {!isArtist && (
            <div className="pq-easel-live-badge">
              <span className="pq-live-dot" />
              LIVE EASEL
            </div>
          )}
        </div>

        {isArtist && (
          <div className="pq-toolbar">
            {/* Color Palette */}
            <div className="pq-palette">
              {SKETCH_PALETTE.map((hex, idx) => (
                <button
                  key={hex}
                  type="button"
                  title={idx === 11 ? 'White / Eraser' : `Color ${idx + 1}`}
                  className={`pq-swatch ${colorIdx === idx && tool !== 'eraser' ? 'is-active' : ''}`}
                  style={{
                    background: hex,
                    border: idx === 11 ? '2px solid #94A3B8' : undefined
                  }}
                  onClick={() => {
                    setColorIdx(idx);
                    if (tool === 'eraser') setTool('brush');
                  }}
                />
              ))}
            </div>

            {/* Tools */}
            <div className="pq-tool-group">
              <button
                type="button"
                className={`pq-tool-btn ${tool === 'brush' ? 'is-active' : ''}`}
                title="Brush (B)"
                onClick={() => setTool('brush')}
              >
                <Paintbrush size={15} />
              </button>
              <button
                type="button"
                className={`pq-tool-btn ${tool === 'fill' ? 'is-active' : ''}`}
                title="Flood Fill Bucket (F)"
                onClick={() => setTool('fill')}
              >
                <PaintBucket size={15} />
              </button>
              <button
                type="button"
                className={`pq-tool-btn ${tool === 'eraser' ? 'is-active' : ''}`}
                title="Eraser (E)"
                onClick={() => setTool('eraser')}
              >
                <Eraser size={15} />
              </button>
            </div>

            {/* Brush Sizes */}
            <div className="pq-tool-group">
              {BRUSH_SIZES.map((sz, idx) => (
                <button
                  key={sz}
                  type="button"
                  className={`pq-size-btn ${brushSize === sz ? 'is-active' : ''}`}
                  title={`Brush size ${idx + 1}`}
                  onClick={() => setBrushSize(sz)}
                >
                  <span
                    className="pq-size-dot"
                    style={{
                      width: Math.max(5, Math.min(20, sz * 0.72)),
                      height: Math.max(5, Math.min(20, sz * 0.72))
                    }}
                  />
                </button>
              ))}
            </div>

            {/* Actions */}
            <div className="pq-tool-group">
              <button
                type="button"
                className="pq-tool-btn"
                title="Undo Stroke (Ctrl+Z)"
                disabled={!canUndo || !interactive}
                onClick={handleUndo}
              >
                <Undo2 size={15} />
              </button>
              <button
                type="button"
                className="pq-tool-btn is-danger"
                title="Clear Canvas"
                disabled={!interactive}
                onClick={handleClear}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
);
SketchCanvas.displayName = 'SketchCanvas';
