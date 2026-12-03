import React, { useEffect, useRef } from 'react';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface ConstellationNode {
  baseX: number;
  baseY: number;
  baseZ: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  hue: 'cyan' | 'emerald' | 'sky';
  pulseOffset: number;
}

interface SignalPacket {
  fromIdx: number;
  toIdx: number;
  progress: number;
  speed: number;
  hue: 'cyan' | 'emerald';
}

interface BokehOrb {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  hue: 'cyan' | 'emerald' | 'sky';
  phase: number;
}

interface MicroDust {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  phase: number;
  hue: 'cyan' | 'emerald' | 'white';
}

interface FloatingBioCell {
  angle: number;
  orbitR: number;
  yOffset: number;
  zOffset: number;
  radius: number;
  speed: number;
  tilt: number;
  hue: 'cyan' | 'emerald';
}

interface HexNode {
  x: number;
  y: number;
  z: number;
  label?: string;
}

function createGlowSprite(
  innerColor: string,
  midColor: string,
  outerColor: string,
  size = 96
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.28, midColor);
  grad.addColorStop(0.62, outerColor);
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return c;
}

// Clinical ECG waveform generator (P-QRS-T morphology) normalized to [-0.35, 1.0]
function sampleEcgWave(phase: number): number {
  const p = ((phase % 1) + 1) % 1;
  // P wave
  if (p > 0.12 && p < 0.22) {
    return Math.sin(((p - 0.12) / 0.1) * Math.PI) * 0.16;
  }
  // Q dip
  if (p >= 0.26 && p < 0.285) {
    return -Math.sin(((p - 0.26) / 0.025) * Math.PI) * 0.18;
  }
  // R sharp peak
  if (p >= 0.285 && p < 0.325) {
    return Math.sin(((p - 0.285) / 0.04) * Math.PI) * 1.0;
  }
  // S dip
  if (p >= 0.325 && p < 0.355) {
    return -Math.sin(((p - 0.325) / 0.03) * Math.PI) * 0.32;
  }
  // T wave
  if (p > 0.44 && p < 0.6) {
    return Math.sin(((p - 0.44) / 0.16) * Math.PI) * 0.26;
  }
  return 0;
}

function rotate3D(p: Vec3, rotX: number, rotY: number, rotZ: number): Vec3 {
  // Rotate around Y
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const x1 = p.x * cosY - p.z * sinY;
  const z1 = p.x * sinY + p.z * cosY;

  // Rotate around X
  const cosX = Math.cos(rotX);
  const sinX = Math.sin(rotX);
  const y2 = p.y * cosX - z1 * sinX;
  const z2 = p.y * sinX + z1 * cosX;

  // Rotate around Z
  const cosZ = Math.cos(rotZ);
  const sinZ = Math.sin(rotZ);
  const x3 = x1 * cosZ - y2 * sinZ;
  const y3 = x1 * sinZ + y2 * cosZ;

  return { x: x3, y: y3, z: z2 };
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

export const DnaMedicalBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const softwareGpu = isSoftwareRenderer();

    // Pre-rendered volumetric additive glow sprites for silky 60fps bloom
    const cyanGlow = createGlowSprite(
      'rgba(220, 255, 255, 0.95)',
      'rgba(34, 211, 238, 0.55)',
      'rgba(6, 182, 212, 0.14)',
      64
    );
    const emeraldGlow = createGlowSprite(
      'rgba(225, 255, 245, 0.95)',
      'rgba(52, 211, 153, 0.52)',
      'rgba(16, 185, 129, 0.14)',
      64
    );
    const skyGlow = createGlowSprite(
      'rgba(224, 242, 254, 0.92)',
      'rgba(56, 189, 248, 0.48)',
      'rgba(14, 165, 233, 0.12)',
      64
    );
    const bokehCyan = createGlowSprite(
      'rgba(56, 235, 245, 0.24)',
      'rgba(20, 184, 166, 0.14)',
      'rgba(6, 95, 115, 0.04)',
      96
    );
    const bokehEmerald = createGlowSprite(
      'rgba(52, 211, 153, 0.22)',
      'rgba(16, 185, 129, 0.12)',
      'rgba(6, 78, 84, 0.04)',
      96
    );

    // Offscreen pre-rendered backdrop so full-viewport radial gradients aren't recomputed every frame
    const bgCanvas = document.createElement('canvas');
    const bgCtx = bgCanvas.getContext('2d', { alpha: false })!;

    let width = Math.max(window.innerWidth, 320);
    let height = Math.max(window.innerHeight, 320);
    let dpr = softwareGpu ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);

    const renderStaticBackdrop = () => {
      bgCanvas.width = Math.max(1, Math.floor(width));
      bgCanvas.height = Math.max(1, Math.floor(height));
      const bgGrad = bgCtx.createRadialGradient(
        width * 0.22,
        height * 0.48,
        20,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.88
      );
      bgGrad.addColorStop(0, '#072b3b');
      bgGrad.addColorStop(0.32, '#041a2a');
      bgGrad.addColorStop(0.68, '#030f1e');
      bgGrad.addColorStop(1, '#020712');
      bgCtx.fillStyle = bgGrad;
      bgCtx.fillRect(0, 0, width, height);

      const rightAura = bgCtx.createRadialGradient(
        width * 0.82,
        height * 0.44,
        10,
        width * 0.82,
        height * 0.44,
        width * 0.42
      );
      rightAura.addColorStop(0, 'rgba(14, 116, 144, 0.26)');
      rightAura.addColorStop(0.45, 'rgba(6, 78, 99, 0.12)');
      rightAura.addColorStop(1, 'rgba(2, 7, 18, 0)');
      bgCtx.fillStyle = rightAura;
      bgCtx.fillRect(0, 0, width, height);
    };

    const resize = () => {
      width = Math.max(window.innerWidth, 320);
      height = Math.max(window.innerHeight, 320);
      dpr = softwareGpu ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      renderStaticBackdrop();
    };
    resize();
    window.addEventListener('resize', resize);

    // Deterministic seeded PRNG for lush, balanced composition
    let seed = 42197;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // 1. RIGHT-SIDE 3D SYNAPTIC & DIAGNOSTIC CONSTELLATION NODES
    const nodeCount = 46;
    const nodes: ConstellationNode[] = [];
    for (let i = 0; i < nodeCount; i++) {
      const rx = 0.5 + rand() * 0.52;
      const ry = 0.05 + rand() * 0.86;
      const rz = (rand() - 0.5) * 380;
      const huePick = rand();
      nodes.push({
        baseX: rx,
        baseY: ry,
        baseZ: rz,
        x: 0,
        y: 0,
        z: rz,
        vx: (rand() - 0.5) * 0.00018,
        vy: (rand() - 0.5) * 0.00018,
        vz: (rand() - 0.5) * 0.22,
        radius: 1.6 + rand() * 2.8,
        hue: huePick < 0.52 ? 'cyan' : huePick < 0.82 ? 'sky' : 'emerald',
        pulseOffset: rand() * Math.PI * 2,
      });
    }

    // Traveling luminous neural packets
    const packets: SignalPacket[] = Array.from({ length: 12 }, (_, idx) => ({
      fromIdx: idx % nodeCount,
      toIdx: (idx * 7 + 3) % nodeCount,
      progress: rand(),
      speed: 0.006 + rand() * 0.011,
      hue: idx % 3 === 0 ? 'emerald' : 'cyan',
    }));

    // 2. LEFT-SIDE ORIGINAL 3D BIOMARKER HEXAGONAL CRYSTAL LATTICE (NOT DNA!)
    const hexNodes: HexNode[] = [];
    const hexEdges: Array<[number, number]> = [];
    const biomarkerLabels = ['HbA1c', 'O₂', 'HDL', 'Fe²⁺', 'TSH', 'LDL', 'VitD', 'CBC'];

    const ringCenters: Array<{ cx: number; cy: number; cz: number; r: number; rot: number }> = [
      { cx: 0, cy: 0, cz: 0, r: 66, rot: 0 },
      { cx: 96, cy: -56, cz: 26, r: 54, rot: 0.5 },
      { cx: -92, cy: -64, cz: -28, r: 52, rot: -0.4 },
      { cx: 88, cy: 68, cz: -24, r: 56, rot: 0.25 },
      { cx: -86, cy: 76, cz: 34, r: 50, rot: -0.35 },
      { cx: 6, cy: -124, cz: -14, r: 46, rot: 0.15 },
      { cx: -8, cy: 132, cz: 18, r: 46, rot: -0.2 },
    ];

    ringCenters.forEach((rc, rIdx) => {
      const startIdx = hexNodes.length;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + rc.rot;
        hexNodes.push({
          x: rc.cx + Math.cos(a) * rc.r,
          y: rc.cy + Math.sin(a) * rc.r,
          z: rc.cz + Math.sin(a * 2 + rIdx) * 18,
          label: k === 0 ? biomarkerLabels[rIdx % biomarkerLabels.length] : undefined,
        });
      }
      for (let k = 0; k < 6; k++) {
        hexEdges.push([startIdx + k, startIdx + ((k + 1) % 6)]);
      }
      if (rIdx > 0) {
        hexEdges.push([rIdx % 6, startIdx + ((rIdx + 3) % 6)]);
        hexEdges.push([(rIdx + 1) % 6, startIdx + ((rIdx + 2) % 6)]);
      }
    });

    // 3. FLOATING TRANSLUCENT BIO-VESICLES AROUND LEFT CORE
    const bioCells: FloatingBioCell[] = Array.from({ length: 14 }, (_, i) => ({
      angle: (i / 14) * Math.PI * 2,
      orbitR: 125 + (i % 5) * 42 + rand() * 24,
      yOffset: (rand() - 0.5) * 260,
      zOffset: (rand() - 0.5) * 180,
      radius: 6 + rand() * 11,
      speed: (0.14 + rand() * 0.22) * (i % 2 === 0 ? 1 : -1),
      tilt: rand() * Math.PI,
      hue: i % 3 === 0 ? 'emerald' : 'cyan',
    }));

    // 4. SOFT VOLUMETRIC BOKEH DEPTH ORBS
    const bokehOrbs: BokehOrb[] = Array.from({ length: 14 }, () => ({
      x: rand(),
      y: rand(),
      r: 36 + rand() * 88,
      vx: (rand() - 0.5) * 0.00012,
      vy: (rand() - 0.5) * 0.0001,
      alpha: 0.2 + rand() * 0.34,
      hue: rand() > 0.4 ? 'cyan' : 'emerald',
      phase: rand() * Math.PI * 2,
    }));

    // 5. LUMINOUS MICRO-DUST SPARKS
    const dustParticles: MicroDust[] = Array.from({ length: 52 }, () => {
      const p = rand();
      return {
        x: rand(),
        y: rand(),
        r: 0.9 + rand() * 2.1,
        vy: -(0.00008 + rand() * 0.00022),
        vx: (rand() - 0.5) * 0.00012,
        alpha: 0.25 + rand() * 0.65,
        phase: rand() * Math.PI * 2,
        hue: p < 0.55 ? 'cyan' : p < 0.85 ? 'emerald' : 'white',
      };
    });

    // Smooth interactive cursor parallax
    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0, clientX: -999, clientY: -999 };
    const onPointerMove = (e: PointerEvent) => {
      pointer.targetX = (e.clientX / Math.max(width, 1)) * 2 - 1;
      pointer.targetY = (e.clientY / Math.max(height, 1)) * 2 - 1;
      pointer.clientX = e.clientX;
      pointer.clientY = e.clientY;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    let rafId = 0;
    let timerId = 0;
    let disposed = false;
    const startTime = performance.now();
    let lastNow = startTime;
    let slowFrames = 0;

    const drawFrame = (now: number) => {
      if (disposed) return;
      const frameDelta = now - lastNow;
      lastNow = now;
      const frameStart = performance.now();
      const t = (now - startTime) * 0.001 * (reducedMotion ? 0.12 : 1);

      pointer.x += (pointer.targetX - pointer.x) * 0.04;
      pointer.y += (pointer.targetY - pointer.y) * 0.04;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // ─── LAYER 1: PRE-RENDERED OBSIDIAN-BIOTECH STUDIO GRADIENT ───
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(bgCanvas, 0, 0, width, height);

      // Subtle clinical precision grid micro-texture (batched single path)
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.032)';
      ctx.lineWidth = 1;
      const gridStep = 64;
      const offsetX = ((-pointer.x * 14) % gridStep + gridStep) % gridStep;
      const offsetY = ((-pointer.y * 14) % gridStep + gridStep) % gridStep;
      ctx.beginPath();
      for (let gx = offsetX; gx < width; gx += gridStep) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
      }
      for (let gy = offsetY; gy < height; gy += gridStep) {
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
      }
      ctx.stroke();

      // Switch to additive luminescence for glowing holographic biotech elements
      ctx.globalCompositeOperation = 'lighter';

      // ─── LAYER 2: SOFT DEPTH-OF-FIELD BOKEH ORBS ───
      for (const b of bokehOrbs) {
        b.x = (b.x + b.vx + 1) % 1;
        b.y = (b.y + b.vy + 1) % 1;
        const bx = b.x * width - pointer.x * 24;
        const by = b.y * height - pointer.y * 18;
        const pulse = 0.85 + Math.sin(t * 0.7 + b.phase) * 0.15;
        const rad = b.r * pulse;
        ctx.globalAlpha = b.alpha;
        ctx.drawImage(b.hue === 'cyan' ? bokehCyan : bokehEmerald, bx - rad, by - rad, rad * 2, rad * 2);
      }
      ctx.globalAlpha = 1;

      // ─── LAYER 3: LEFT HERO — 3D BIOMARKER ORBITAL APERTURE & HEXAGONAL CRYSTAL MATRIX ───
      const heroScale = Math.min(width / 1440, height / 900, 1.15);
      const scaleFactor = Math.max(0.68, heroScale);
      const leftCx = width < 768 ? width * 0.22 : width * 0.19 - pointer.x * 16;
      const leftCy = height * 0.49 - pointer.y * 14;
      const focal = 620;

      const coreHaloR = 230 * scaleFactor;
      ctx.globalAlpha = 0.55;
      ctx.drawImage(
        bokehCyan,
        leftCx - coreHaloR,
        leftCy - coreHaloR,
        coreHaloR * 2,
        coreHaloR * 2
      );
      ctx.globalAlpha = 1;

      // 3A. Concentric 3D Tilted Diagnostic Gyro-Rings (batched strokes)
      const ringConfigs = [
        { radius: 225 * scaleFactor, rx: 1.08 + pointer.y * 0.14, ry: t * 0.28 + pointer.x * 0.2, rz: -0.32, color: 'rgba(34, 211, 238, 0.44)', ticks: 40, width: 1.4 },
        { radius: 178 * scaleFactor, rx: 0.72 - pointer.y * 0.12, ry: -t * 0.36 + 0.8, rz: 0.48, color: 'rgba(52, 211, 153, 0.4)', ticks: 32, width: 1.2 },
        { radius: 132 * scaleFactor, rx: 1.28, ry: t * 0.52 + 1.6, rz: -0.18, color: 'rgba(125, 211, 252, 0.48)', ticks: 24, width: 1.1 },
      ];

      ringConfigs.forEach((rc, ringIdx) => {
        const segs = 64;
        ctx.beginPath();
        for (let s = 0; s <= segs; s++) {
          const a = (s / segs) * Math.PI * 2;
          const pt = rotate3D(
            { x: Math.cos(a) * rc.radius, y: Math.sin(a) * rc.radius, z: 0 },
            rc.rx,
            rc.ry,
            rc.rz
          );
          const persp = focal / (focal + pt.z + 220);
          const sx = leftCx + pt.x * persp;
          const sy = leftCy + pt.y * persp;
          if (s === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.strokeStyle = rc.color;
        ctx.lineWidth = rc.width;
        ctx.stroke();

        // Batched precision micro-ticks
        ctx.beginPath();
        for (let k = 0; k < rc.ticks; k += 2) {
          const a = (k / rc.ticks) * Math.PI * 2;
          const pIn = rotate3D(
            { x: Math.cos(a) * (rc.radius - 5 * scaleFactor), y: Math.sin(a) * (rc.radius - 5 * scaleFactor), z: 0 },
            rc.rx,
            rc.ry,
            rc.rz
          );
          const pOut = rotate3D(
            { x: Math.cos(a) * (rc.radius + 5 * scaleFactor), y: Math.sin(a) * (rc.radius + 5 * scaleFactor), z: 0 },
            rc.rx,
            rc.ry,
            rc.rz
          );
          const persp1 = focal / (focal + pIn.z + 220);
          const persp2 = focal / (focal + pOut.z + 220);
          ctx.moveTo(leftCx + pIn.x * persp1, leftCy + pIn.y * persp1);
          ctx.lineTo(leftCx + pOut.x * persp2, leftCy + pOut.y * persp2);
        }
        ctx.strokeStyle = ringIdx === 1 ? 'rgba(52, 211, 153, 0.36)' : 'rgba(103, 232, 249, 0.36)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Orbiting bright photon bead
        const beadA = t * (0.9 + ringIdx * 0.35) * (ringIdx % 2 === 0 ? 1 : -1);
        const beadPt = rotate3D(
          { x: Math.cos(beadA) * rc.radius, y: Math.sin(beadA) * rc.radius, z: 0 },
          rc.rx,
          rc.ry,
          rc.rz
        );
        const beadPersp = focal / (focal + beadPt.z + 220);
        const bx = leftCx + beadPt.x * beadPersp;
        const by = leftCy + beadPt.y * beadPersp;
        const glowR = 16 * beadPersp;
        ctx.drawImage(ringIdx === 1 ? emeraldGlow : cyanGlow, bx - glowR, by - glowR, glowR * 2, glowR * 2);
      });

      // 3B. Rotating 3D Molecular Hexagonal Biomarker Crystal Lattice
      const latticeRotY = t * 0.24 + pointer.x * 0.35;
      const latticeRotX = Math.sin(t * 0.32) * 0.22 - pointer.y * 0.25;
      const latticeRotZ = -0.28 + Math.cos(t * 0.2) * 0.08;

      const projectedHex = hexNodes.map((hn) => {
        const r = rotate3D(
          { x: hn.x * scaleFactor, y: hn.y * scaleFactor, z: hn.z * scaleFactor },
          latticeRotX,
          latticeRotY,
          latticeRotZ
        );
        const persp = focal / (focal + r.z + 200);
        return {
          sx: leftCx + r.x * persp,
          sy: leftCy + r.y * persp,
          z: r.z,
          persp,
          label: hn.label,
        };
      });

      // Batched glowing hexagonal chemical bonds (front & back depth passes)
      ctx.beginPath();
      for (const [aIdx, bIdx] of hexEdges) {
        const a = projectedHex[aIdx];
        const b = projectedHex[bIdx];
        if ((a.z + b.z) * 0.5 >= 0) {
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
        }
      }
      ctx.strokeStyle = 'rgba(45, 226, 230, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.beginPath();
      for (const [aIdx, bIdx] of hexEdges) {
        const a = projectedHex[aIdx];
        const b = projectedHex[bIdx];
        if ((a.z + b.z) * 0.5 < 0) {
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
        }
      }
      ctx.strokeStyle = 'rgba(56, 242, 230, 0.68)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Luminous molecular vertex atoms + crisp clinical biomarker tags
      ctx.font = `600 ${Math.round(10 * scaleFactor)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      projectedHex.forEach((p, idx) => {
        const pulse = 0.8 + Math.sin(t * 2.2 + idx * 0.7) * 0.2;
        const glowSize = (idx % 6 === 0 ? 17 : 10) * p.persp * pulse;
        ctx.drawImage(
          idx % 4 === 0 ? emeraldGlow : cyanGlow,
          p.sx - glowSize,
          p.sy - glowSize,
          glowSize * 2,
          glowSize * 2
        );

        if (p.label && p.z < 90) {
          const textAlpha = Math.max(0.28, Math.min(0.85, 0.65 - p.z / 260));
          ctx.fillStyle = `rgba(186, 250, 255, ${textAlpha.toFixed(2)})`;
          ctx.fillText(p.label, p.sx + 9 * p.persp, p.sy + 3);
        }
      });

      // 3C. Swirling Bioluminescent Micro-Cells / Translucent Vesicles
      for (const cell of bioCells) {
        const a = cell.angle + t * cell.speed;
        const raw: Vec3 = {
          x: Math.cos(a) * cell.orbitR * scaleFactor,
          y: cell.yOffset * scaleFactor + Math.sin(t * 0.9 + cell.angle) * 14,
          z: Math.sin(a) * cell.orbitR * 0.65 * scaleFactor + cell.zOffset * 0.4,
        };
        const r = rotate3D(raw, 0.25 - pointer.y * 0.15, pointer.x * 0.2, -0.35);
        const persp = focal / (focal + r.z + 240);
        const sx = leftCx + r.x * persp;
        const sy = leftCy + r.y * persp;
        const rad = cell.radius * persp * scaleFactor;
        const depthAlpha = Math.max(0.15, Math.min(0.75, 0.55 - r.z / 380));

        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(cell.tilt + t * 0.4);
        ctx.scale(1, 0.72);
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.strokeStyle =
          cell.hue === 'emerald'
            ? `rgba(52, 211, 153, ${depthAlpha.toFixed(2)})`
            : `rgba(56, 224, 245, ${depthAlpha.toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.55, 0, Math.PI * 2);
        ctx.fillStyle =
          cell.hue === 'emerald'
            ? `rgba(52, 211, 153, ${(depthAlpha * 0.35).toFixed(2)})`
            : `rgba(34, 211, 238, ${(depthAlpha * 0.35).toFixed(2)})`;
        ctx.fill();
        ctx.restore();
      }

      // ─── LAYER 4: RIGHT HERO — 3D SYNAPTIC & BIOMARKER CONSTELLATION NETWORK ───
      const projectedNodes = nodes.map((n) => {
        n.baseX += n.vx;
        n.baseY += n.vy;
        n.baseZ += n.vz;
        if (n.baseX < 0.46 || n.baseX > 1.04) n.vx *= -1;
        if (n.baseY < 0.04 || n.baseY > 0.92) n.vy *= -1;
        if (n.baseZ < -200 || n.baseZ > 200) n.vz *= -1;

        const persp = 560 / (560 + n.baseZ + 240);
        const px =
          n.baseX * width +
          Math.sin(t * 0.55 + n.pulseOffset) * 14 * persp +
          pointer.x * (n.baseZ * 0.075);
        const py =
          n.baseY * height +
          Math.cos(t * 0.48 + n.pulseOffset) * 12 * persp +
          pointer.y * (n.baseZ * 0.06);

        return { sx: px, sy: py, z: n.baseZ, persp, node: n };
      });

      const maxLinkDist = Math.min(205, width * 0.155);
      const maxLinkDistSq = maxLinkDist * maxLinkDist;

      // Batched constellation edges & crystalline energy facets
      const cyanLinks: Array<[number, number, number, number]> = [];
      const emeraldLinks: Array<[number, number, number, number]> = [];

      ctx.beginPath();
      for (let i = 0; i < projectedNodes.length; i++) {
        const a = projectedNodes[i];
        const neighbors: number[] = [];
        for (let j = i + 1; j < projectedNodes.length; j++) {
          const b = projectedNodes[j];
          const dx = a.sx - b.sx;
          const dy = a.sy - b.sy;
          const distSq = dx * dx + dy * dy;
          if (distSq < maxLinkDistSq) {
            if (a.node.hue === 'emerald') {
              emeraldLinks.push([a.sx, a.sy, b.sx, b.sy]);
            } else {
              cyanLinks.push([a.sx, a.sy, b.sx, b.sy]);
            }
            if (neighbors.length < 2 && distSq < maxLinkDistSq * 0.52) {
              neighbors.push(j);
            }
          }
        }
        if (neighbors.length === 2) {
          const n1 = projectedNodes[neighbors[0]];
          const n2 = projectedNodes[neighbors[1]];
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(n1.sx, n1.sy);
          ctx.lineTo(n2.sx, n2.sy);
          ctx.closePath();
        }
      }
      ctx.fillStyle = 'rgba(34, 211, 238, 0.032)';
      ctx.fill();

      ctx.beginPath();
      for (const [x1, y1, x2, y2] of cyanLinks) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = 0.95;
      ctx.stroke();

      ctx.beginPath();
      for (const [x1, y1, x2, y2] of emeraldLinks) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.28)';
      ctx.lineWidth = 0.95;
      ctx.stroke();

      // Live luminous neural data packets racing across edges
      for (const pkt of packets) {
        pkt.progress += pkt.speed * (reducedMotion ? 0.15 : 1);
        if (pkt.progress >= 1) {
          pkt.progress = 0;
          pkt.fromIdx = pkt.toIdx;
          const origin = projectedNodes[pkt.fromIdx];
          let bestIdx = (pkt.fromIdx + 1) % projectedNodes.length;
          let bestD = Infinity;
          for (let k = 0; k < projectedNodes.length; k++) {
            if (k === pkt.fromIdx) continue;
            const cand = projectedNodes[k];
            const d = Math.hypot(origin.sx - cand.sx, origin.sy - cand.sy);
            if (d > 28 && d < maxLinkDist && d < bestD && Math.sin(t * 13 + k) > -0.3) {
              bestD = d;
              bestIdx = k;
            }
          }
          pkt.toIdx = bestIdx;
        }
        const pA = projectedNodes[pkt.fromIdx];
        const pB = projectedNodes[pkt.toIdx];
        if (Math.hypot(pA.sx - pB.sx, pA.sy - pB.sy) < maxLinkDist * 1.35) {
          const px = pA.sx + (pB.sx - pA.sx) * pkt.progress;
          const py = pA.sy + (pB.sy - pA.sy) * pkt.progress;
          const r = 10;
          ctx.drawImage(pkt.hue === 'emerald' ? emeraldGlow : cyanGlow, px - r, py - r, r * 2, r * 2);
        }
      }

      // Constellation glowing star-nodes
      for (const pn of projectedNodes) {
        const cursorDist = Math.hypot(pn.sx - pointer.clientX, pn.sy - pointer.clientY);
        const hoverBoost = cursorDist < 140 ? 1 + (1 - cursorDist / 140) * 1.15 : 1;
        const pulse = (0.78 + Math.sin(t * 2.1 + pn.node.pulseOffset) * 0.22) * hoverBoost;
        const glowR = pn.node.radius * 4.6 * pn.persp * pulse;
        const sprite =
          pn.node.hue === 'emerald'
            ? emeraldGlow
            : pn.node.hue === 'sky'
            ? skyGlow
            : cyanGlow;
        ctx.drawImage(sprite, pn.sx - glowR, pn.sy - glowR, glowR * 2, glowR * 2);
      }

      // ─── LAYER 5: FLOATING BIOLUMINESCENT MICRO-DUST PARTICLES ───
      for (const d of dustParticles) {
        d.y = (d.y + d.vy + 1) % 1;
        d.x = (d.x + d.vx + 1) % 1;
        const dx = d.x * width + Math.sin(t * 0.8 + d.phase) * 8;
        const dy = d.y * height;
        const twinkle = 0.45 + Math.sin(t * 2.5 + d.phase) * 0.55;
        const rad = d.r * (0.85 + twinkle * 0.45);
        ctx.globalAlpha = d.alpha * twinkle;
        ctx.drawImage(
          d.hue === 'emerald' ? emeraldGlow : cyanGlow,
          dx - rad * 3.5,
          dy - rad * 3.5,
          rad * 7,
          rad * 7
        );
      }
      ctx.globalAlpha = 1;

      // ─── LAYER 6: LIVE SWEEPING CLINICAL ECG PULSE HORIZON (BOTTOM) ───
      const ecgY = height * 0.915;
      const ecgAmp = Math.min(34, height * 0.042);
      const sweepX = ((t * 145) % (width + 180)) - 90;
      const trailLen = Math.min(460, width * 0.42);
      const wavePeriodPx = 220;

      ctx.beginPath();
      for (let x = 0; x <= width; x += 4) {
        const v = sampleEcgWave(x / wavePeriodPx);
        const y = ecgY - v * ecgAmp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.14)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      const segStart = Math.max(0, Math.floor(sweepX - trailLen));
      const segEnd = Math.min(width, Math.floor(sweepX));
      if (segEnd > segStart) {
        const ecgGrad = ctx.createLinearGradient(segStart, ecgY, segEnd, ecgY);
        ecgGrad.addColorStop(0, 'rgba(16, 185, 129, 0)');
        ecgGrad.addColorStop(0.55, 'rgba(34, 211, 238, 0.45)');
        ecgGrad.addColorStop(0.92, 'rgba(103, 232, 249, 0.92)');
        ecgGrad.addColorStop(1, 'rgba(236, 254, 255, 1)');

        ctx.beginPath();
        for (let x = segStart; x <= segEnd; x += 3) {
          const v = sampleEcgWave(x / wavePeriodPx);
          const y = ecgY - v * ecgAmp;
          if (x === segStart) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = ecgGrad;
        ctx.lineWidth = 2.0;
        ctx.stroke();

        const headY = ecgY - sampleEcgWave(segEnd / wavePeriodPx) * ecgAmp;
        ctx.drawImage(cyanGlow, segEnd - 18, headY - 18, 36, 36);
      }

      ctx.globalCompositeOperation = 'source-over';
      const drawElapsed = performance.now() - frameStart;
      // Smooth 60fps on hardware GPUs; automatically yields compositor frames when CPU/software rasterization backpressure occurs
      if (drawElapsed > 8 || (frameDelta > 34 && frameDelta < 500)) {
        slowFrames = Math.min(slowFrames + 1, 10);
      } else if (slowFrames > 0) {
        slowFrames -= 1;
      }

      if (softwareGpu || slowFrames >= 2 || reducedMotion) {
        const delayMs = reducedMotion
          ? 240
          : softwareGpu
          ? 160
          : Math.min(220, Math.max(90, Math.round(Math.max(drawElapsed, frameDelta) * 1.4)));
        timerId = window.setTimeout(() => {
          if (!disposed) {
            lastNow = performance.now();
            rafId = window.requestAnimationFrame(drawFrame);
          }
        }, delayMs);
      } else {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-0 overflow-hidden pointer-events-none bg-[#020712]"
      aria-hidden="true"
    >
      <canvas
        ref={canvasRef}
        data-testid="live-medical-wallpaper"
        className="block w-full h-full"
      />
    </div>
  );
};
