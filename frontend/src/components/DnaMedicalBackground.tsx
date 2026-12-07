import React, { useEffect, useRef } from 'react';
import lockscreenArtwork from '../assets/lockscreen_sculpture.jpg';

interface AmbientBloom {
  x: number;
  y: number;
  radius: number;
  phase: number;
  speedX: number;
  speedY: number;
  tint: 'teal' | 'ice' | 'emerald';
}

interface BokehMote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  phase: number;
  depth: number;
  tint: 'teal' | 'ice' | 'white';
}

function createBloomSprite(stops: Array<[number, string]>, size = 256): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function isSoftwareRenderer(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl') || probe.getContext('experimental-webgl');
    if (!gl) return true;
    const dbg = (gl as WebGLRenderingContext).getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const renderer = String(
        (gl as WebGLRenderingContext).getParameter(dbg.UNMASKED_RENDERER_WEBGL) || ''
      );
      if (/swiftshader|llvmpipe|software|mesa offscreen|microsoft basic/i.test(renderer)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Single signature studio-lit live lock screen backdrop.
 * Combines the bespoke 3D smoked-glass helix sculpture artwork with subtle,
 * pointer-reactive volumetric caustics and depth-of-field ambient bokeh motes.
 */
export const DnaMedicalBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const artworkRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const softwareGpu = isSoftwareRenderer();

    const bloomTeal = createBloomSprite([
      [0, 'rgba(244, 244, 245, 0.12)'],
      [0.42, 'rgba(212, 212, 216, 0.05)'],
      [0.78, 'rgba(113, 113, 122, 0.015)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ]);
    const bloomIce = createBloomSprite([
      [0, 'rgba(231, 229, 228, 0.10)'],
      [0.45, 'rgba(168, 162, 158, 0.045)'],
      [0.8, 'rgba(68, 64, 60, 0.012)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ]);
    const bloomEmerald = createBloomSprite([
      [0, 'rgba(16, 185, 129, 0.065)'],
      [0.48, 'rgba(52, 211, 153, 0.025)'],
      [0.82, 'rgba(39, 39, 42, 0.01)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ]);

    let width = Math.max(window.innerWidth, 320);
    let height = Math.max(window.innerHeight, 320);
    let dpr = softwareGpu ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = Math.max(window.innerWidth, 320);
      height = Math.max(window.innerHeight, 320);
      dpr = softwareGpu ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();

    let targetPtrX = 0;
    let targetPtrY = 0;
    let ptrX = 0;
    let ptrY = 0;

    const handlePointerMove = (e: PointerEvent) => {
      targetPtrX = (e.clientX / Math.max(width, 1) - 0.5) * 2;
      targetPtrY = (e.clientY / Math.max(height, 1) - 0.5) * 2;
    };
    const handlePointerLeave = () => {
      targetPtrX = 0;
      targetPtrY = 0;
    };

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave);

    let seed = 7319;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const blooms: AmbientBloom[] = [
      { x: 0.34, y: 0.32, radius: 0.48, phase: 0.4, speedX: 0.22, speedY: 0.16, tint: 'teal' },
      { x: 0.24, y: 0.72, radius: 0.44, phase: 2.1, speedX: 0.18, speedY: 0.21, tint: 'emerald' },
      { x: 0.48, y: 0.52, radius: 0.42, phase: 3.9, speedX: 0.15, speedY: 0.17, tint: 'ice' },
    ];

    const moteCount = softwareGpu ? 34 : 58;
    const motes: BokehMote[] = Array.from({ length: moteCount }, () => {
      const pick = rand();
      return {
        x: rand(),
        y: rand(),
        r: 0.75 + rand() * 2.1,
        vx: (rand() - 0.5) * 0.006,
        vy: -0.004 - rand() * 0.01,
        alpha: 0.14 + rand() * 0.42,
        phase: rand() * Math.PI * 2,
        depth: 0.25 + rand() * 0.75,
        tint: pick < 0.48 ? 'teal' : pick < 0.8 ? 'ice' : 'white',
      };
    });

    let rafId = 0;
    let timerId = 0;
    let disposed = false;
    let simTime = 1.8;
    let lastTs = performance.now();

    const scheduleNext = () => {
      if (disposed || reducedMotion) return;
      if (softwareGpu) {
        timerId = window.setTimeout(() => {
          if (!disposed) {
            rafId = requestAnimationFrame(drawFrame);
          }
        }, 75);
      } else {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const drawFrame = (now: number) => {
      if (disposed) return;

      if (document.hidden) {
        lastTs = now;
        scheduleNext();
        return;
      }

      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      if (!reducedMotion) {
        simTime += dt;
      }

      ptrX += (targetPtrX - ptrX) * 0.05;
      ptrY += (targetPtrY - ptrY) * 0.05;

      // Subtle living parallax + slow cinematic breathe on the studio sculpture artwork
      const img = artworkRef.current;
      if (img && !reducedMotion) {
        const breathScale = 1.045 + Math.sin(simTime * 0.22) * 0.014;
        const shiftX = -ptrX * 14 + Math.sin(simTime * 0.16) * 5;
        const shiftY = -ptrY * 10 + Math.cos(simTime * 0.14) * 4;
        img.style.transform = `translate3d(${shiftX.toFixed(2)}px, ${shiftY.toFixed(2)}px, 0) scale(${breathScale.toFixed(4)})`;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // 1. Soft breathing studio light blooms over the smoked glass sculpture
      const maxDim = Math.min(Math.max(width, height), 1180);
      for (const b of blooms) {
        const bx = (b.x + Math.sin(simTime * b.speedX + b.phase) * 0.045) * width + ptrX * 18;
        const by = (b.y + Math.cos(simTime * b.speedY + b.phase) * 0.04) * height + ptrY * 14;
        const sz = b.radius * maxDim * (0.94 + Math.sin(simTime * 0.28 + b.phase) * 0.07);
        const sprite =
          b.tint === 'teal' ? bloomTeal : b.tint === 'emerald' ? bloomEmerald : bloomIce;
        ctx.drawImage(sprite, bx - sz * 0.5, by - sz * 0.5, sz, sz);
      }

      // 2. Delicate depth-of-field pearl/silver bokeh motes
      for (const m of motes) {
        if (!reducedMotion) {
          m.x = (m.x + m.vx * dt + 1) % 1;
          m.y = (m.y + m.vy * dt + 1) % 1;
        }
        const mx = m.x * width + ptrX * (16 * m.depth);
        const my = m.y * height + ptrY * (12 * m.depth);
        const shimmer = 0.5 + 0.5 * Math.sin(simTime * 1.45 + m.phase);
        const a = m.alpha * shimmer;

        ctx.beginPath();
        ctx.arc(mx, my, m.r * (0.7 + m.depth * 0.5), 0, Math.PI * 2);
        if (m.tint === 'teal') {
          ctx.fillStyle = `rgba(228, 228, 231, ${(a * 0.72).toFixed(3)})`;
        } else if (m.tint === 'ice') {
          ctx.fillStyle = `rgba(214, 211, 205, ${(a * 0.65).toFixed(3)})`;
        } else {
          ctx.fillStyle = `rgba(250, 250, 250, ${(a * 0.78).toFixed(3)})`;
        }
        ctx.fill();
      }

      scheduleNext();
    };

    rafId = requestAnimationFrame(drawFrame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (timerId) window.clearTimeout(timerId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, []);

  return (
    <div
      data-testid="live-medical-wallpaper"
      className="fixed inset-0 z-0 overflow-hidden pointer-events-none select-none bg-[#0A0A0B]"
      aria-hidden="true"
    >
      {/* Bespoke studio-lit 3D smoked-glass sculpture graded to architectural graphite with subtle clinical depth */}
      <img
        ref={artworkRef}
        src={lockscreenArtwork}
        alt=""
        className="w-full h-full object-cover object-center opacity-[0.86] grayscale-[56%] saturate-[0.74] contrast-[1.08] brightness-[0.87] will-change-transform"
        style={{ transform: 'scale(1.045)' }}
      />

      {/* Measured neutral carbon scrim for crisp editorial & form legibility */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#0A0A0B]/70 via-[#0A0A0B]/28 to-[#0A0A0B]/92" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0B]/88 via-transparent to-[#0A0A0B]/50" />

      {/* Live studio light blooms & suspended silver bokeh motes */}
      <canvas ref={canvasRef} className="absolute inset-0 block w-full h-full" />
    </div>
  );
};
