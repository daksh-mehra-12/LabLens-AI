import React, { useRef, useState, useEffect, useCallback } from 'react';

export type HighlightTool = 'pen' | 'box';
export type HighlightColor = '#F59E0B' | '#0D9488' | '#E11D48';

export interface HighlightAnnotation {
  id: string;
  tool: HighlightTool;
  color: HighlightColor;
  /** Normalized coordinates (0..1 relative to canvas width/height) so annotations scale on resize */
  points: Array<{ x: number; y: number }>;
}

interface PdfHighlightCanvasProps {
  active: boolean;
  tool: HighlightTool;
  color: HighlightColor;
  annotations: HighlightAnnotation[];
  onAddAnnotation: (annotation: HighlightAnnotation) => void;
}

export const PdfHighlightCanvas: React.FC<PdfHighlightCanvasProps> = ({
  active,
  tool,
  color,
  annotations,
  onAddAnnotation,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [draftPoints, setDraftPoints] = useState<Array<{ x: number; y: number }>>([]);
  const isDrawingRef = useRef(false);
  const draftPointsRef = useRef<Array<{ x: number; y: number }>>([]);

  const drawSingleAnnotation = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      ann: { tool: HighlightTool; color: HighlightColor; points: Array<{ x: number; y: number }> }
    ) => {
      if (ann.points.length === 0) return;

      ctx.save();
      if (ann.tool === 'pen') {
        ctx.strokeStyle = ann.color;
        ctx.globalAlpha = 0.34;
        ctx.lineWidth = Math.max(14, width * 0.032);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.beginPath();
        const first = ann.points[0];
        ctx.moveTo(first.x * width, first.y * height);
        if (ann.points.length === 1) {
          ctx.lineTo(first.x * width + 0.5, first.y * height + 0.5);
        } else {
          for (let i = 1; i < ann.points.length; i++) {
            ctx.lineTo(ann.points[i].x * width, ann.points[i].y * height);
          }
        }
        ctx.stroke();
      } else {
        const start = ann.points[0];
        const end = ann.points[ann.points.length - 1];
        const x = Math.min(start.x, end.x) * width;
        const y = Math.min(start.y, end.y) * height;
        const w = Math.abs(end.x - start.x) * width;
        const h = Math.abs(end.y - start.y) * height;

        ctx.fillStyle = ann.color;
        ctx.globalAlpha = 0.22;
        ctx.fillRect(x, y, w, h);

        ctx.strokeStyle = ann.color;
        ctx.globalAlpha = 0.88;
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, w, h);
      }
      ctx.restore();
    },
    []
  );

  const renderCanvas = useCallback(
    (currentDraft: Array<{ x: number; y: number }>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);

      for (const ann of annotations) {
        drawSingleAnnotation(ctx, rect.width, rect.height, ann);
      }
      if (currentDraft.length > 0) {
        drawSingleAnnotation(ctx, rect.width, rect.height, {
          tool,
          color,
          points: currentDraft,
        });
      }
    },
    [annotations, color, drawSingleAnnotation, tool]
  );

  useEffect(() => {
    renderCanvas(draftPoints);
  }, [draftPoints, renderCanvas]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      renderCanvas(draftPointsRef.current);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [renderCanvas]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!active) return;
    e.preventDefault();
    const pt = getNormalizedPoint(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    draftPointsRef.current = [pt];
    setDraftPoints([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!active || !isDrawingRef.current) return;
    e.preventDefault();
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    if (tool === 'box') {
      const next = [draftPointsRef.current[0], pt];
      draftPointsRef.current = next;
      setDraftPoints(next);
    } else {
      const prev = draftPointsRef.current;
      const last = prev[prev.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.004) {
        const next = [...prev, pt];
        draftPointsRef.current = next;
        setDraftPoints(next);
      }
    }
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const pts = draftPointsRef.current;
    draftPointsRef.current = [];
    setDraftPoints([]);

    if (pts.length === 0) return;
    if (tool === 'box' && pts.length >= 2) {
      const dx = Math.abs(pts[pts.length - 1].x - pts[0].x);
      const dy = Math.abs(pts[pts.length - 1].y - pts[0].y);
      if (dx < 0.01 && dy < 0.01) return;
    }

    onAddAnnotation({
      id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      tool,
      color,
      points: pts,
    });
  };

  return (
    <canvas
      ref={canvasRef}
      data-testid="pdf-highlight-canvas"
      data-highlight-active={active ? 'true' : 'false'}
      data-annotation-count={annotations.length}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishStroke}
      onPointerCancel={finishStroke}
      className={`absolute inset-0 w-full h-full z-20 touch-none ${
        active ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
      }`}
      aria-label="Document highlight annotation canvas"
    />
  );
};
