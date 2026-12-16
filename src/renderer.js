// src/renderer.js — Zero-DOM Diegetic 3D Isometric Renderer (Kiln-Hertz: Spine Breaker)

import { state, COS30, SIN30, SUN, clamp, lerp } from './state.js';

let canvas = null;
let ctx = null;

// --- Color Cache & Helpers ---
const colorCache = new Map();
function parseHex(hex) {
  if (!hex || typeof hex !== 'string') return [128, 128, 128];
  let c = colorCache.get(hex);
  if (!c) {
    if (hex.startsWith('rgb')) {
      const m = hex.match(/\d+/g);
      c = m ? [Number(m[0]) || 128, Number(m[1]) || 128, Number(m[2]) || 128] : [128, 128, 128];
    } else {
      let h = hex.startsWith('#') ? hex.slice(1) : hex;
      if (h.length === 3) {
        h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      }
      c = [
        parseInt(h.slice(0, 2), 16) || 0,
        parseInt(h.slice(2, 4), 16) || 0,
        parseInt(h.slice(4, 6), 16) || 0,
      ];
    }
    colorCache.set(hex, c);
  }
  return c;
}

function shadeHex(hex, factor, alpha = 1) {
  const [r, g, b] = parseHex(hex);
  const rr = clamp(Math.round(r * factor), 0, 255);
  const gg = clamp(Math.round(g * factor), 0, 255);
  const bb = clamp(Math.round(b * factor), 0, 255);
  if (alpha >= 0.999) return `rgb(${rr},${gg},${bb})`;
  return `rgba(${rr},${gg},${bb},${alpha.toFixed(3)})`;
}

function mixHex(hexA, hexB, t) {
  const k = clamp(t, 0, 1);
  const [r1, g1, b1] = parseHex(hexA);
  const [r2, g2, b2] = parseHex(hexB);
  const r = Math.round(r1 + (r2 - r1) * k);
  const g = Math.round(g1 + (g2 - g1) * k);
  const b = Math.round(b1 + (b2 - b1) * k);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function parseShockwaveRgb(color) {
  if (!color) return '255, 224, 102';
  if (color.startsWith('#')) {
    const [r, g, b] = parseHex(color);
    return `${r}, ${g}, ${b}`;
  }
  return color;
}

// --- Cached Gradients (Created only in resizeRenderer) ---
let gradCache = null;

function rebuildGradients() {
  if (!ctx || typeof ctx.createLinearGradient !== 'function') {
    gradCache = null;
    return;
  }
  const W = state.view.W;
  const H = state.view.H;
  const maxDim = Math.max(W, H);

  // Act I: Cold Piezo-Obsidian Salt Flats
  const bg1 = ctx.createLinearGradient(0, 0, W, H);
  bg1.addColorStop(0, '#363d45');
  bg1.addColorStop(0.5, '#495057');
  bg1.addColorStop(1, '#58636e');

  // Act II: Purple-Black Magnetized Salt Storm
  const bg2 = ctx.createLinearGradient(0, 0, W, H);
  bg2.addColorStop(0, '#191124');
  bg2.addColorStop(0.55, '#2b1e38');
  bg2.addColorStop(1, '#412860');

  // Act III: Crimson-Gold Obsidian Mirror Sea
  const bg3 = ctx.createLinearGradient(0, 0, W, H);
  bg3.addColorStop(0, '#24100d');
  bg3.addColorStop(0.52, '#4a1e13');
  bg3.addColorStop(1, '#7a3818');

  // Act I Atmospheric Corner Glows
  const ur1 = ctx.createRadialGradient(W * 0.94, H * 0.06, 20, W * 0.94, H * 0.06, maxDim * 0.5);
  ur1.addColorStop(0, 'rgba(186, 230, 253, 0.24)');
  ur1.addColorStop(1, 'rgba(186, 230, 253, 0)');

  const ll1 = ctx.createRadialGradient(W * 0.06, H * 0.94, 20, W * 0.06, H * 0.94, maxDim * 0.5);
  ll1.addColorStop(0, 'rgba(52, 58, 64, 0.34)');
  ll1.addColorStop(1, 'rgba(52, 58, 64, 0)');

  // Act II Storm Vignette & Chromatic Pressure
  const ur2 = ctx.createRadialGradient(W * 0.94, H * 0.08, 15, W * 0.94, H * 0.08, maxDim * 0.54);
  ur2.addColorStop(0, 'rgba(132, 94, 247, 0.30)');
  ur2.addColorStop(1, 'rgba(95, 61, 196, 0)');

  const earplugVig = ctx.createRadialGradient(W * 0.5, H * 0.5, maxDim * 0.18, W * 0.5, H * 0.5, maxDim * 0.65);
  earplugVig.addColorStop(0, 'rgba(24, 12, 42, 0)');
  earplugVig.addColorStop(0.65, 'rgba(72, 34, 128, 0.42)');
  earplugVig.addColorStop(1, 'rgba(14, 6, 24, 0.88)');

  // Act III Pale Corona Eclipse Reflection + Mirror Sea Glow
  const eclipseCorona = ctx.createRadialGradient(W * 0.86, H * 0.14, maxDim * 0.03, W * 0.86, H * 0.14, maxDim * 0.44);
  eclipseCorona.addColorStop(0, 'rgba(12, 8, 10, 0.92)');
  eclipseCorona.addColorStop(0.11, 'rgba(12, 8, 10, 0.85)');
  eclipseCorona.addColorStop(0.16, 'rgba(255, 243, 191, 0.72)');
  eclipseCorona.addColorStop(0.28, 'rgba(255, 146, 43, 0.35)');
  eclipseCorona.addColorStop(1, 'rgba(255, 107, 107, 0)');

  const ll3 = ctx.createRadialGradient(W * 0.08, H * 0.92, 20, W * 0.08, H * 0.92, maxDim * 0.52);
  ll3.addColorStop(0, 'rgba(255, 169, 77, 0.26)');
  ll3.addColorStop(1, 'rgba(166, 30, 30, 0)');

  // Act III Vacuum Silence Spotlight
  const vacuumVig = ctx.createRadialGradient(W * 0.52, H * 0.48, maxDim * 0.14, W * 0.52, H * 0.48, maxDim * 0.62);
  vacuumVig.addColorStop(0, 'rgba(4, 4, 10, 0)');
  vacuumVig.addColorStop(0.55, 'rgba(4, 4, 12, 0.52)');
  vacuumVig.addColorStop(1, 'rgba(2, 2, 8, 0.92)');

  // Overdrive / Harmonic Lock screen edge aura
  const overdriveVig = ctx.createRadialGradient(W * 0.5, H * 0.5, maxDim * 0.25, W * 0.5, H * 0.5, maxDim * 0.7);
  overdriveVig.addColorStop(0, 'rgba(77, 171, 247, 0)');
  overdriveVig.addColorStop(1, 'rgba(77, 171, 247, 0.28)');

  const harmonicVig = ctx.createRadialGradient(W * 0.5, H * 0.5, maxDim * 0.24, W * 0.5, H * 0.5, maxDim * 0.7);
  harmonicVig.addColorStop(0, 'rgba(240, 101, 149, 0)');
  harmonicVig.addColorStop(1, 'rgba(240, 101, 149, 0.26)');

  // Player damage flash soft red edge vignette
  const damageVig = ctx.createRadialGradient(W * 0.5, H * 0.5, maxDim * 0.22, W * 0.5, H * 0.5, maxDim * 0.68);
  damageVig.addColorStop(0, 'rgba(255, 45, 45, 0)');
  damageVig.addColorStop(0.62, 'rgba(255, 45, 45, 0.18)');
  damageVig.addColorStop(1, 'rgba(255, 45, 45, 0.62)');

  gradCache = {
    W,
    H,
    bg1,
    bg2,
    bg3,
    ur1,
    ll1,
    ur2,
    earplugVig,
    eclipseCorona,
    ll3,
    vacuumVig,
    overdriveVig,
    harmonicVig,
    damageVig,
  };
}

// --- Public Lifecycle & Projection ---
let anchorX = 0.54;
let anchorY = 0.48;

export function initRenderer(targetCanvas) {
  canvas = targetCanvas || null;
  ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  resizeRenderer();
}

export function resizeRenderer() {
  const hasWindow = typeof window !== 'undefined';
  const DPR = Math.min((hasWindow ? window.devicePixelRatio : 1) || 1, 2);
  const W = (hasWindow && window.innerWidth) || (canvas && canvas.clientWidth) || state.view.W || 1280;
  const H = (hasWindow && window.innerHeight) || (canvas && canvas.clientHeight) || state.view.H || 720;

  state.view.DPR = DPR;
  state.view.W = W;
  state.view.H = H;
  if (W < 640) {
    anchorX = 0.46;
    anchorY = 0.52;
    state.view.scale = clamp(W / 58, 6.2, 8.2);
  } else {
    anchorX = 0.54;
    anchorY = 0.48;
    state.view.scale = clamp(W / 80, 7.2, 10.8);
  }
  state.view.offscreenX = Math.ceil((Math.hypot(W, H) / state.view.scale) * 0.68) + 28;

  if (canvas) {
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
  }
  rebuildGradients();
}

export function project(x, y, z = 0) {
  const dx = x - state.cam.x;
  const dy = y - state.cam.y;
  const { W, H, scale } = state.view;
  const sx = W * anchorX + (dx - dy) * COS30 * scale;
  const sy = H * anchorY - (dx + dy) * SIN30 * scale - z * scale;
  return [sx, sy];
}

export function unproject(sx, sy, z = 0) {
  const { W, H, scale } = state.view;
  const u = (sx - W * anchorX) / (COS30 * scale);
  const v = (H * anchorY - z * scale - sy) / (SIN30 * scale);
  const dx = (u + v) * 0.5;
  const dy = (v - u) * 0.5;
  return [state.cam.x + dx, state.cam.y + dy];
}

// --- Pooled Painter's Render Queue ---
const renderQueue = [];
const queuePool = [];
let queueCount = 0;

function resetQueue() {
  queueCount = 0;
}

function queueDraw(depth, fn) {
  let item = queuePool[queueCount];
  if (!item) {
    item = { depth: 0, fn: null };
    queuePool.push(item);
  }
  item.depth = depth;
  item.fn = fn;
  renderQueue[queueCount] = item;
  queueCount++;
}

function flushQueue() {
  renderQueue.length = queueCount;
  renderQueue.sort((a, b) => b.depth - a.depth);
  for (let i = 0; i < queueCount; i++) {
    renderQueue[i].fn();
  }
}

// --- 3D Isometric Cube & Rotated Box Primitives ---
const CUBE_VERTS = [
  [-0.5, -0.5, -0.5],
  [ 0.5, -0.5, -0.5],
  [ 0.5,  0.5, -0.5],
  [-0.5,  0.5, -0.5],
  [-0.5, -0.5,  0.5],
  [ 0.5, -0.5,  0.5],
  [ 0.5,  0.5,  0.5],
  [-0.5,  0.5,  0.5],
];

const CUBE_FACES = [
  { idx: [4, 5, 6, 7], n: [ 0,  0,  1] },
  { idx: [0, 3, 2, 1], n: [ 0,  0, -1] },
  { idx: [0, 1, 5, 4], n: [ 0, -1,  0] },
  { idx: [2, 3, 7, 6], n: [ 0,  1,  0] },
  { idx: [1, 2, 6, 5], n: [ 1,  0,  0] },
  { idx: [3, 0, 4, 7], n: [-1,  0,  0] },
];

function rotPoint(x, y, z, cr, sr, cp, sp, cy, sy) {
  const y1 = y * cr - z * sr;
  const z1 = y * sr + z * cr;
  const x1 = x;
  const x2 = x1 * cp + z1 * sp;
  const z2 = -x1 * sp + z1 * cp;
  const y2 = y1;
  const x3 = x2 * cy - y2 * sy;
  const y3 = x2 * sy + y2 * cy;
  const z3 = z2;
  return [x3, y3, z3];
}

function drawShadow(cx, cy, z, lx, ly, yaw = 0) {
  const h = Math.max(0, z);
  const shrink = clamp(1 - h * 0.055, 0.32, 1);
  const alpha = clamp(0.32 - h * 0.026, 0.06, 0.32);
  const hlx = lx * 0.52 * shrink;
  const hly = ly * 0.52 * shrink;
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const ox = h * 0.18;
  const oy = h * 0.12;

  const corners = [
    [-hlx, -hly],
    [hlx, -hly],
    [hlx, hly],
    [-hlx, hly],
  ];
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const rx = corners[i][0] * cyaw - corners[i][1] * syaw + cx + ox;
    const ry = corners[i][0] * syaw + corners[i][1] * cyaw + cy + oy;
    const [sx, sy] = project(rx, ry, 0.01);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.fillStyle = state.act === 2
    ? `rgba(14, 8, 26, ${(alpha * 1.1).toFixed(3)})`
    : state.act === 3
      ? `rgba(18, 6, 4, ${(alpha * 1.1).toFixed(3)})`
      : `rgba(16, 22, 30, ${alpha.toFixed(3)})`;
  ctx.fill();
}

function drawBox(cx, cy, cz, lx, ly, lz, hex, alpha = 1, stroke = true, strokeColor = null) {
  const x0 = cx - lx * 0.5, x1 = cx + lx * 0.5;
  const y0 = cy - ly * 0.5, y1 = cy + ly * 0.5;
  const z0 = cz - lz * 0.5, z1 = cz + lz * 0.5;

  const p000 = project(x0, y0, z0);
  const p100 = project(x1, y0, z0);
  const p010 = project(x0, y1, z0);
  const p001 = project(x0, y0, z1);
  const p101 = project(x1, y0, z1);
  const p011 = project(x0, y1, z1);
  const p111 = project(x1, y1, z1);

  const strokeStyle = stroke ? (strokeColor || `rgba(14, 16, 20, ${(0.28 * alpha).toFixed(3)})`) : null;
  ctx.lineWidth = 0.85;

  ctx.beginPath();
  ctx.moveTo(p000[0], p000[1]);
  ctx.lineTo(p010[0], p010[1]);
  ctx.lineTo(p011[0], p011[1]);
  ctx.lineTo(p001[0], p001[1]);
  ctx.closePath();
  ctx.fillStyle = shadeHex(hex, 0.62, alpha);
  ctx.fill();
  if (strokeStyle) { ctx.strokeStyle = strokeStyle; ctx.stroke(); }

  ctx.beginPath();
  ctx.moveTo(p000[0], p000[1]);
  ctx.lineTo(p100[0], p100[1]);
  ctx.lineTo(p101[0], p101[1]);
  ctx.lineTo(p001[0], p001[1]);
  ctx.closePath();
  ctx.fillStyle = shadeHex(hex, 0.84, alpha);
  ctx.fill();
  if (strokeStyle) { ctx.strokeStyle = strokeStyle; ctx.stroke(); }

  ctx.beginPath();
  ctx.moveTo(p001[0], p001[1]);
  ctx.lineTo(p101[0], p101[1]);
  ctx.lineTo(p111[0], p111[1]);
  ctx.lineTo(p011[0], p011[1]);
  ctx.closePath();
  ctx.fillStyle = shadeHex(hex, 1.1, alpha);
  ctx.fill();
  if (strokeStyle) { ctx.strokeStyle = strokeStyle; ctx.stroke(); }
}

function drawRotatedBox(cx, cy, cz, lx, ly, lz, roll, pitch, yaw, hex, alpha = 1, stroke = true, strokeColor = null) {
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cyw = Math.cos(yaw), syw = Math.sin(yaw);

  const pts = new Array(8);
  for (let i = 0; i < 8; i++) {
    const v = CUBE_VERTS[i];
    const [rx, ry, rz] = rotPoint(v[0] * lx, v[1] * ly, v[2] * lz, cr, sr, cp, sp, cyw, syw);
    pts[i] = project(cx + rx, cy + ry, cz + rz);
  }

  const strokeStyle = stroke ? (strokeColor || `rgba(14, 16, 20, ${(0.3 * alpha).toFixed(3)})`) : null;
  ctx.lineWidth = 0.85;

  for (let f = 0; f < 6; f++) {
    const face = CUBE_FACES[f];
    const a = pts[face.idx[0]];
    const b = pts[face.idx[1]];
    const c = pts[face.idx[2]];
    const d = pts[face.idx[3]];

    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (cross >= 0) continue;

    const [nx, ny, nz] = rotPoint(face.n[0], face.n[1], face.n[2], cr, sr, cp, sp, cyw, syw);
    const dot = nx * SUN[0] + ny * SUN[1] + nz * SUN[2];
    const shade = clamp(0.68 + dot * 0.42, 0.45, 1.16);

    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(c[0], c[1]);
    ctx.lineTo(d[0], d[1]);
    ctx.closePath();
    ctx.fillStyle = shadeHex(hex, shade, alpha);
    ctx.fill();
    if (strokeStyle) { ctx.strokeStyle = strokeStyle; ctx.stroke(); }
  }
}

function drawVehiclePart(v, ox, oy, oz, lx, ly, lz, hex, extraYaw = 0, alpha = 1, stroke = true, strokeColor = null) {
  const roll = v.roll || 0;
  const pitch = v.pitch || 0;
  const yaw = v.yaw || 0;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cyw = Math.cos(yaw), syw = Math.sin(yaw);
  const [rx, ry, rz] = rotPoint(ox, oy, oz, cr, sr, cp, sp, cyw, syw);
  drawRotatedBox(
    v.x + rx,
    v.y + ry,
    v.z + rz,
    lx, ly, lz,
    roll, pitch, yaw + extraYaw,
    hex, alpha, stroke, strokeColor
  );
}

// Helper: draw 3D line in world space
function drawWorldLine(ax, ay, az, bx, by, bz, color, width = 2) {
  const p0 = project(ax, ay, az);
  const p1 = project(bx, by, bz);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.lineTo(p1[0], p1[1]);
  ctx.stroke();
}

// Helper: draw world-space ground ring
function drawGroundCircle(cx, cy, z, radius, strokeColor, lineWidth = 2, fillColor = null, segs = 22) {
  ctx.beginPath();
  for (let k = 0; k <= segs; k++) {
    const a = (k / segs) * Math.PI * 2;
    const [sx, sy] = project(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, z);
    if (k === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  if (fillColor) {
    ctx.fillStyle = fillColor;
    ctx.fill();
  }
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

// --- Stage 1: Ground, Mirror Sea, Piezo Beat-Strips ---
function drawGround() {
  const { W, H, scale, offscreenX } = state.view;
  const act = state.act;

  // Cached background gradient per Act
  if (gradCache) {
    ctx.fillStyle = act === 3 ? gradCache.bg3 : act === 2 ? gradCache.bg2 : gradCache.bg1;
  } else {
    ctx.fillStyle = act === 3 ? '#4a1e13' : act === 2 ? '#2b1e38' : '#495057';
  }
  ctx.fillRect(0, 0, W, H);

  // Act III Eclipse Pale Corona reflection on sky/salt-horizon
  if (act === 3 && gradCache) {
    ctx.fillStyle = gradCache.eclipseCorona;
    ctx.fillRect(0, 0, W, H);
  }

  // Continuous obsidian salt highway far past screen edges
  const roadStart = state.cam.x - offscreenX - 60;
  const roadEnd = state.cam.x + offscreenX + 60;

  const r0 = project(roadStart, -9.2, 0);
  const r1 = project(roadEnd, -9.2, 0);
  const r2 = project(roadEnd, 9.2, 0);
  const r3 = project(roadStart, 9.2, 0);

  ctx.beginPath();
  ctx.moveTo(r0[0], r0[1]);
  ctx.lineTo(r1[0], r1[1]);
  ctx.lineTo(r2[0], r2[1]);
  ctx.lineTo(r3[0], r3[1]);
  ctx.closePath();
  ctx.fillStyle = act === 3 ? '#1a1114' : act === 2 ? '#22182e' : '#343a40';
  ctx.fill();

  // Act III mirror-sea specular reflection bands on road surface
  if (act === 3) {
    const shimmer = 0.08 + 0.04 * Math.sin(state.time * 3.1);
    ctx.fillStyle = `rgba(255, 190, 92, ${shimmer.toFixed(3)})`;
    const m0 = project(roadStart, -2.8, 0.005);
    const m1 = project(roadEnd, -2.8, 0.005);
    const m2 = project(roadEnd, 2.8, 0.005);
    const m3 = project(roadStart, 2.8, 0.005);
    ctx.beginPath();
    ctx.moveTo(m0[0], m0[1]);
    ctx.lineTo(m1[0], m1[1]);
    ctx.lineTo(m2[0], m2[1]);
    ctx.lineTo(m3[0], m3[1]);
    ctx.closePath();
    ctx.fill();
  }

  // Road shoulders
  ctx.strokeStyle = act === 3
    ? 'rgba(255, 192, 72, 0.55)'
    : act === 2
      ? 'rgba(132, 94, 247, 0.48)'
      : 'rgba(165, 216, 255, 0.40)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(r0[0], r0[1]);
  ctx.lineTo(r1[0], r1[1]);
  ctx.moveTo(r3[0], r3[1]);
  ctx.lineTo(r2[0], r2[1]);
  ctx.stroke();

  // Cracked road patches
  const patchColor = act === 3 ? '#120b0d' : act === 2 ? '#181022' : '#262b30';
  const patches = state.scenery.roadPatches;
  for (let i = 0; i < patches.length; i++) {
    const p = patches[i];
    if (p.x < roadStart || p.x > roadEnd) continue;
    const a = project(p.x - p.lx * 0.5, p.y - p.ly * 0.5, 0);
    const b = project(p.x + p.lx * 0.5, p.y - p.ly * 0.5, 0);
    const c = project(p.x + p.lx * 0.5, p.y + p.ly * 0.5, 0);
    const d = project(p.x - p.lx * 0.5, p.y + p.ly * 0.5, 0);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(c[0], c[1]);
    ctx.lineTo(d[0], d[1]);
    ctx.closePath();
    ctx.fillStyle = shadeHex(patchColor, p.shade || 0.9, 0.58);
    ctx.fill();
  }

  // Centerline "Piezo Beat-Strips" (壓電骨紋脈衝線)
  const beatPhase = state.beat.phase || 0;
  const beatPulse = Math.pow(Math.max(0, Math.cos(beatPhase * Math.PI * 2)), 2);
  const inWindow = !!state.beat.beatWindow;
  const isLocked = !!state.beat.isHarmonicLocked;

  const stripBaseColor = isLocked
    ? `rgba(240, 101, 149, ${(inWindow ? 0.95 : 0.45 + beatPulse * 0.35).toFixed(3)})`
    : act === 3
      ? `rgba(255, 212, 59, ${(inWindow ? 0.95 : 0.32 + beatPulse * 0.42).toFixed(3)})`
      : `rgba(77, 171, 247, ${(inWindow ? 0.95 : 0.32 + beatPulse * 0.42).toFixed(3)})`;

  const roadScroll = state.scenery.roadScroll || 0;
  const dashStart = Math.floor(roadStart / 10) * 10 - roadScroll;

  ctx.lineCap = 'round';
  for (let x = dashStart; x < roadEnd; x += 10) {
    const p0 = project(x, 0, 0.02);
    const p1 = project(x + 4.4, 0, 0.02);

    // Outer piezo glow on beat window or strong pulse
    if (inWindow || beatPulse > 0.35) {
      ctx.strokeStyle = isLocked
        ? 'rgba(240, 101, 149, 0.42)'
        : act === 3
          ? 'rgba(255, 190, 60, 0.38)'
          : 'rgba(102, 217, 232, 0.38)';
      ctx.lineWidth = Math.max(4, scale * (inWindow ? 0.56 : 0.36));
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.stroke();
    }

    // Core strip
    ctx.strokeStyle = stripBaseColor;
    ctx.lineWidth = Math.max(1.8, scale * (inWindow ? 0.28 : 0.20));
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.stroke();

    // Piezo bone-chevron ribs pulsing outward during the downbeat window!
    if (inWindow) {
      const midX = x + 2.2;
      const ribTip = project(midX + 1.1, 0, 0.02);
      const ribL = project(midX - 0.6, -1.65, 0.02);
      const ribR = project(midX - 0.6,  1.65, 0.02);
      ctx.strokeStyle = isLocked ? '#fff0f6' : (act === 3 ? '#fff3bf' : '#e7f5ff');
      ctx.lineWidth = Math.max(1.3, scale * 0.14);
      ctx.beginPath();
      ctx.moveTo(ribL[0], ribL[1]);
      ctx.lineTo(ribTip[0], ribTip[1]);
      ctx.lineTo(ribR[0], ribR[1]);
      ctx.stroke();
    }
  }
  ctx.lineCap = 'butt';

  // Custom beat.pulseStrips (if populated externally)
  const extraStrips = state.beat.pulseStrips;
  if (extraStrips && extraStrips.length > 0) {
    for (let i = 0; i < extraStrips.length; i++) {
      const st = extraStrips[i];
      const sx = typeof st === 'number' ? st : st.x;
      const sy = typeof st === 'number' ? 0 : (st.y || 0);
      const p0 = project(sx - 1.5, sy, 0.03);
      const p1 = project(sx + 1.5, sy, 0.03);
      ctx.strokeStyle = isLocked ? '#f06595' : '#fff3bf';
      ctx.lineWidth = Math.max(2.5, scale * 0.28);
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.stroke();
    }
  }
}

// --- Stage 2: Ground Layer Effects (Telegraphs, Shockwaves, Snap-Cone Crosshair) ---
function drawGroundEffects() {
  // 1. Live Module Ground Beacons
  const mods = state.liveModules;
  for (let i = 0; i < mods.length; i++) {
    const m = mods[i];
    const pulse = 0.5 + 0.5 * Math.sin(state.time * 5 + (m.pulsePhase || 0));
    const col = m.kind === 'cryo'
      ? `rgba(102, 217, 232, ${(0.35 + pulse * 0.35).toFixed(3)})`
      : m.kind === 'coil'
        ? `rgba(177, 151, 252, ${(0.35 + pulse * 0.35).toFixed(3)})`
        : `rgba(255, 169, 77, ${(0.35 + pulse * 0.35).toFixed(3)})`;
    drawGroundCircle(m.x, m.y, 0.04, 1.9 + pulse * 0.45, col, 2.0, null, 18);
  }

  // 2. Boss Ground Telegraphs
  const boss = state.boss;
  if (boss) {
    if (boss.kind === 'pendulum') {
      const bx = boss.x || 0;
      const by = boss.y || 0;
      const swing = boss.bellAngle !== undefined
        ? boss.bellAngle
        : (boss.swingAngle !== undefined ? boss.swingAngle : Math.sin(state.time * 3.2) * 0.7);
      const isWindup = boss.state === 'windup' || (boss.telegraphTimer || 0) > 0 || boss.phase === 'swing' || boss.phase === 'telegraph';
      const isPunish = boss.state === 'punish' || !!boss.chainRed || (boss.punishTimer || 0) > 0 || boss.phase === 'punish' || !!boss.bellStuck;

      // Fan-shaped slam shadow under gantry / target slam point
      if (isWindup) {
        const timer = boss.state === 'windup' ? (boss.stateTimer ?? 1.4) : (boss.telegraphTimer || 0.7);
        const intensity = clamp(1 - timer / 1.4, 0.25, 1);
        const centerX = boss.slamX !== undefined ? boss.slamX : (bx - 2.0);
        const centerY = boss.slamY !== undefined ? boss.slamY : (by + Math.sin(swing) * 3.5);
        const fanRadius = boss.slamRadius || 9.5;
        const segs = 18;
        ctx.beginPath();
        const origin = project(bx, by, 0.03);
        ctx.moveTo(origin[0], origin[1]);
        for (let k = 0; k <= segs; k++) {
          const ang = -0.95 + (k / segs) * 1.9 + Math.PI;
          const [fx, fy] = project(centerX + Math.cos(ang) * fanRadius, centerY + Math.sin(ang) * fanRadius * 0.85, 0.03);
          ctx.lineTo(fx, fy);
        }
        ctx.closePath();
        ctx.fillStyle = `rgba(180, 20, 40, ${(0.24 + intensity * 0.38).toFixed(3)})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(255, 77, 77, ${(0.55 + intensity * 0.45).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.stroke();

        drawGroundCircle(centerX, centerY, 0.035, fanRadius * 0.65, `rgba(255, 107, 107, ${(0.45 + intensity * 0.4).toFixed(3)})`, 2.0, null, 20);
      }

      // Punish window impact ring around stuck bell
      if (isPunish) {
        const pulse = 0.5 + 0.5 * Math.sin(state.time * 16);
        const ringX = boss.bellX !== undefined ? boss.bellX : (bx - 1.5);
        const ringY = boss.bellY !== undefined ? boss.bellY : by;
        drawGroundCircle(
          ringX, ringY, 0.05, 5.2 + pulse * 0.6,
          `rgba(255, 65, 65, ${(0.65 + pulse * 0.35).toFixed(3)})`,
          3.2,
          'rgba(255, 40, 40, 0.18)',
          24
        );
      }
    } else if (boss.kind === 'queen') {
      const segs = boss.segments || [];
      const headSeg = segs[0] || boss;
      const isBeamCharge = boss.state === 'beam_charge' || boss.phase === 'beam_telegraph' || (boss.telegraphTimer || 0) > 0;
      const isBeamFire = boss.state === 'beam_fire' || boss.phase === 'beam';
      const anyWingOpen = segs.some((s) => !!s.wingOpen);
      const wingsOpen = !!(isBeamCharge || isBeamFire || anyWingOpen || boss.wingsOpen);

      if (wingsOpen && segs.length > 3) {
        // Phase 1: 3 converging rainbow focus laser lines from segments 3..7
        const rainbow = ['#ff6b6b', '#ffd43b', '#4dabf7'];
        const beamTargets = Array.isArray(boss.beamTargets) && boss.beamTargets.length > 0
          ? boss.beamTargets
          : [-5.5, 0.0, 5.5];
        for (let b = 0; b < 3; b++) {
          const srcIdx = Math.min(segs.length - 1, 3 + b * 2);
          const s = segs[srcIdx];
          if (!s) continue;
          const targetY = beamTargets[b % beamTargets.length];
          const p0 = project(s.x, s.y, (s.z || 1.2) + 1.0);
          const p1 = project(headSeg.x - 28, targetY, 0.06);
          ctx.strokeStyle = rainbow[b];
          ctx.lineWidth = isBeamFire ? 5.6 : 2.3;
          ctx.globalAlpha = isBeamFire ? 0.92 : 0.72;
          ctx.beginPath();
          ctx.moveTo(p0[0], p0[1]);
          ctx.lineTo(p1[0], p1[1]);
          ctx.stroke();

          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = isBeamFire ? 2.2 : 1.0;
          ctx.beginPath();
          ctx.moveTo(p0[0], p0[1]);
          ctx.lineTo(p1[0], p1[1]);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Phase 2: Vacuum silence contracting blood-red radar frequency ring
      const vac = state.beat.vacuumSilence || 0;
      const isSilence = vac > 0 || boss.state === 'silence_charge' || !!boss.radarExposed || boss.phase === 'silence' || boss.phase === 'radar';
      if (isSilence) {
        const rOuter = boss.radarRingRadius !== undefined ? boss.radarRingRadius : lerp(18, 2.2, (state.time * 1.4) % 1);
        const rInner = Math.max(1.2, rOuter * 0.52);
        drawGroundCircle(headSeg.x, headSeg.y, 0.08, rOuter, 'rgba(255, 42, 85, 0.88)', 3.2, null, 28);
        drawGroundCircle(headSeg.x, headSeg.y, 0.08, rInner, 'rgba(255, 135, 135, 0.92)', 2.1, null, 24);
      }
    }
  }

  // 3. Shockwaves
  const waves = state.shockwaves;
  for (let i = 0; i < waves.length; i++) {
    const s = waves[i];
    const maxLife = s.maxLife || 0.45;
    const t = clamp((s.life || 0) / maxLife, 0, 1);
    const radius = s.radius !== undefined ? s.radius : lerp(0.8, s.maxRadius || 9, 1 - Math.pow(1 - t, 2));
    const alpha = (1 - t) * 0.82;
    const rgb = parseShockwaveRgb(s.color);
    drawGroundCircle(
      s.x, s.y, 0.05, radius,
      `rgba(${rgb}, ${alpha.toFixed(3)})`,
      Math.max(1.5, (1 - t) * 5.0),
      null,
      24
    );
  }

  // 4. Snap-Cone Magnetic Crosshair (世界座標磁吸準星)
  const mx = state.input.worldMouseX;
  const my = state.input.worldMouseY;
  if (Number.isFinite(mx) && Number.isFinite(my)) {
    drawGroundCircle(mx, my, 0.06, 0.55, 'rgba(220, 240, 255, 0.45)', 1.4, null, 12);
    const target = state.input.hoverTarget;
    if (target && Number.isFinite(target.x) && Number.isFinite(target.y)) {
      const kind = state.input.hoverKind;
      const baseCol = state.beat.isHarmonicLocked
        ? '#f06595'
        : kind === 'liveModule'
          ? '#3bc9db'
          : kind === 'bossPart'
            ? '#ffd43b'
            : kind === 'wreck'
              ? '#ffa94d'
              : '#ff6b6b';

      const r = Math.max(target.lx || 2.4, target.ly || 1.6) * 0.7 + 0.95;
      const rot = state.time * 4.5;
      const tz = (target.z || 0.5) * 0.25 + 0.1;

      // Dashed magnetic snap beam from cursor to locked target
      const pm = project(mx, my, 0.08);
      const pt = project(target.x, target.y, tz);
      ctx.save();
      ctx.strokeStyle = shadeHex(baseCol, 1.0, 0.55);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(pm[0], pm[1]);
      ctx.lineTo(pt[0], pt[1]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Rotating segmented electromagnetic lock-on arc around target
      for (let arc = 0; arc < 3; arc++) {
        const a0 = rot + arc * ((Math.PI * 2) / 3);
        const a1 = a0 + 1.25;
        ctx.beginPath();
        for (let k = 0; k <= 6; k++) {
          const ang = lerp(a0, a1, k / 6);
          const [ax, ay] = project(target.x + Math.cos(ang) * r, target.y + Math.sin(ang) * r, tz);
          if (k === 0) ctx.moveTo(ax, ay);
          else ctx.lineTo(ax, ay);
        }
        ctx.strokeStyle = baseCol;
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

// --- Helper: Frost Spikes & Molten Cracks ---
function drawFrostCrystals(entity, frostAmount) {
  const f = clamp(frostAmount, 0, 1);
  if (f <= 0.03) return;
  const lx = entity.lx || 4.0;
  const ly = entity.ly || 2.2;
  const lz = entity.lz || 1.6;
  const pulse = f > 0.72 ? 0.85 + 0.15 * Math.sin(state.time * 18) : 1.0;

  // Climb from all 4 wheels upward along chassis
  const wheelPts = [
    [-lx * 0.34, -ly * 0.52],
    [ lx * 0.34, -ly * 0.52],
    [-lx * 0.34,  ly * 0.52],
    [ lx * 0.34,  ly * 0.52],
  ];
  const crystalColor = f > 0.75 ? '#e3fafc' : '#99e9f2';
  const countPerWheel = f > 0.65 ? 3 : f > 0.3 ? 2 : 1;
  for (let w = 0; w < wheelPts.length; w++) {
    const wx = wheelPts[w][0];
    const wy = wheelPts[w][1];
    for (let c = 0; c < countPerWheel; c++) {
      const h = (0.45 + f * 1.45 + c * 0.25) * pulse;
      const spreadY = wy * (1.02 - c * 0.14);
      const spreadX = wx + (c - 1) * 0.32;
      const oz = -lz * 0.35 + f * (0.28 + c * 0.24);
      drawVehiclePart(
        entity,
        spreadX, spreadY, oz,
        0.24 + f * 0.14, 0.24 + f * 0.12, h,
        crystalColor,
        (w + c) * 0.45,
        0.88,
        true,
        'rgba(255,255,255,0.65)'
      );
    }
  }

  // Front plow frost crust & roof spikes when critical
  if (f > 0.4) {
    const spikeCount = f > 0.78 ? 4 : 2;
    for (let s = 0; s < spikeCount; s++) {
      const sx = lx * (0.45 - s * 0.26);
      const sy = (s % 2 === 0 ? 1 : -1) * ly * 0.36;
      drawVehiclePart(
        entity,
        sx, sy, lz * 0.45 + f * 0.35,
        0.26, 0.26, 0.5 + f * 0.9,
        '#c5f6fa',
        s * 0.7,
        0.85,
        true,
        'rgba(255,255,255,0.6)'
      );
    }
  }
}

function drawBrittleIceShell(entity) {
  const lx = entity.lx || 2.5;
  const ly = entity.ly || 1.5;
  const lz = entity.lz || 1.1;
  // Translucent sharp cyan ice prisms enclosing brittle vehicle
  drawVehiclePart(entity, 0, 0, 0.08, lx * 1.08, ly * 1.1, lz * 1.12, '#74c0fc', 0.08, 0.42, true, '#e7f5ff');
  drawVehiclePart(entity, lx * 0.28, -ly * 0.32, lz * 0.42, 0.42, 0.42, 0.85, '#a5d8ff', 0.5, 0.78, true, '#ffffff');
  drawVehiclePart(entity, -lx * 0.24, ly * 0.3, lz * 0.45, 0.38, 0.38, 0.92, '#d0ebff', -0.4, 0.78, true, '#ffffff');
}

function drawMoltenCracks(entity, temp) {
  if (temp < 0.45) return;
  const lx = entity.lx || 3.2;
  const ly = entity.ly || 2.0;
  const lz = entity.lz || 1.4;
  const hot = clamp((temp - 0.45) / 0.55, 0, 1);
  const crackHex = hot > 0.72 ? '#fff9db' : '#ff6b6b';
  const zTop = lz * 0.5 + 0.06;
  const p0 = project(entity.x - lx * 0.32, entity.y - ly * 0.24, entity.z + zTop);
  const p1 = project(entity.x, entity.y + ly * 0.16, entity.z + zTop);
  const p2 = project(entity.x + lx * 0.32, entity.y - ly * 0.18, entity.z + zTop);
  ctx.strokeStyle = crackHex;
  ctx.lineWidth = 1.4 + hot * 1.8;
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.lineTo(p1[0], p1[1]);
  ctx.lineTo(p2[0], p2[1]);
  ctx.stroke();
}

// --- Stage 3: Queue Scenery, Spine, Enemies, Boss, Tethers ---
function queueScenery() {
  const minX = state.cam.x - state.view.offscreenX - 10;
  const maxX = state.cam.x + state.view.offscreenX + 10;
  const props = state.scenery.props;
  const act = state.act;

  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (p.x < minX || p.x > maxX) continue;
    const depth = p.x + p.y - p.lz * 0.1;
    queueDraw(depth, () => {
      if (p.kind === 'pebble') {
        const col = act === 3 ? '#593325' : act === 2 ? '#3d2c52' : (p.color || '#6c757d');
        drawBox(p.x, p.y, p.lz * 0.5, p.lx, p.ly, p.lz, col, 1, false);
      } else if (p.kind === 'post') {
        drawShadow(p.x, p.y, 0.2, p.lx, p.ly, 0);
        const postCol = act === 3 ? '#3b241d' : act === 2 ? '#2b213a' : (p.color || '#495057');
        drawBox(p.x, p.y, p.lz * 0.5, p.lx, p.ly, p.lz, postCol, 1, true);
        // Piezo tip beacon on roadside pylons
        const tipCol = state.beat.beatWindow
          ? (act === 3 ? '#ffd43b' : '#74c0fc')
          : (act === 3 ? '#c92a2a' : act === 2 ? '#7950f2' : '#495057');
        drawBox(p.x, p.y, p.lz + 0.15, p.lx * 0.8, p.ly * 0.8, 0.26, tipCol, 1, false);
      } else if (p.kind === 'rock') {
        drawShadow(p.x, p.y, 0.2, p.lx, p.ly, 0);
        const col = act === 3 ? '#592e20' : act === 2 ? '#342447' : (p.color || '#4a5568');
        drawBox(p.x, p.y, p.lz * 0.5, p.lx, p.ly, p.lz, col, 1, true);
        if (p.topBlock) {
          const topCol = act === 3 ? '#753c27' : act === 2 ? '#45305e' : '#64748b';
          drawBox(
            p.x + p.lx * 0.08,
            p.y - p.ly * 0.06,
            p.lz + p.lz * 0.26,
            p.lx * 0.56,
            p.ly * 0.56,
            p.lz * 0.52,
            topCol,
            1,
            true
          );
        }
      } else if (p.kind === 'wreck') {
        drawShadow(p.x, p.y, 0.2, p.lx, p.ly, p.yaw || 0);
        drawRotatedBox(p.x, p.y, p.lz * 0.45, p.lx, p.ly, p.lz, p.roll || 0, 0.06, p.yaw || 0, p.color || '#2e3440', 1, true);
      }
    });
  }

  // Salt Pillars (Act II Bell Obstacles / Tectonic Spires)
  const pillars = state.saltPillars;
  for (let i = 0; i < pillars.length; i++) {
    const sp = pillars[i];
    if (sp.x < minX || sp.x > maxX) continue;
    const lx = sp.lx || 1.8;
    const ly = sp.ly || 1.8;
    const lz = sp.lz || 4.8;
    const z = sp.z !== undefined ? sp.z : lz * 0.5;
    queueDraw(sp.x + sp.y - z * 0.15, () => {
      drawShadow(sp.x, sp.y, z - lz * 0.5, lx, ly, sp.yaw || 0);
      drawRotatedBox(sp.x, sp.y, z, lx, ly, lz, 0.06, -0.04, sp.yaw || 0.3, '#a5d8ff', 0.92, true, '#ffffff');
      drawRotatedBox(sp.x + 0.15, sp.y - 0.1, z + lz * 0.35, lx * 0.55, ly * 0.55, lz * 0.55, -0.08, 0.06, (sp.yaw || 0) + 0.7, '#e7f5ff', 0.9, true);
    });
  }
}

function queueSpine() {
  const spine = state.spine;
  if (!spine || spine.length === 0) return;

  const isLocked = !!state.beat.isHarmonicLocked;
  const N = spine.length - 1;

  // Hitch couplers between spine segments
  for (let i = 0; i < spine.length - 1; i++) {
    const a = spine[i];
    const b = spine[i + 1];
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const mz = 0.68;
    const yaw = Math.atan2(a.y - b.y, a.x - b.x);
    const hitchColor = isLocked ? '#f06595' : (N >= 6 ? '#ffd43b' : N >= 3 ? '#ff6b6b' : '#2b3035');
    queueDraw(mx + my - mz * 0.15, () => {
      drawRotatedBox(mx, my, mz, 1.45, 0.42, 0.34, 0, 0, yaw, hitchColor, 1, true);
      if (isLocked) {
        drawWorldLine(a.x, a.y, a.z + 0.55, b.x, b.y, b.z + 0.55, '#fff0f6', 2.4);
      }
    });
  }

  for (let i = 0; i < spine.length; i++) {
    const seg = spine[i];
    const isHead = seg.kind === 'head' || i === 0;
    const meltRatio = clamp((seg.meltTimer || 0) / 8.0, 0, 1);
    const isCriticalMelt = !isHead && meltRatio > 0.55 && Math.sin(state.time * 34) > 0;

    // Violent jitter when approaching 8s overheat meltdown
    const jitterX = !isHead && seg.meltTimer > 0 ? Math.sin(state.time * 58 + i) * 0.13 * meltRatio : 0;
    const jitterY = !isHead && seg.meltTimer > 0 ? Math.cos(state.time * 67 + i) * 0.13 * meltRatio : 0;

    const sx = seg.x + jitterX;
    const sy = seg.y + jitterY;
    const drawSeg = (jitterX || jitterY) ? { ...seg, x: sx, y: sy } : seg;
    const depth = sx + sy - seg.z * 0.15;

    queueDraw(depth, () => {
      drawShadow(sx, sy, seg.z - seg.lz * 0.5, seg.lx, seg.ly, seg.yaw || 0);

      // 4 Heavy Wheels
      const wx = seg.lx * 0.34;
      const wy = seg.ly * 0.52;
      const wz = -seg.lz * 0.36;
      const wheelSize = isHead ? 0.88 : 0.74;
      drawVehiclePart(drawSeg, -wx, -wy, wz, wheelSize, 0.34, wheelSize, '#1a1d21');
      drawVehiclePart(drawSeg,  wx, -wy, wz, wheelSize, 0.34, wheelSize, '#1a1d21');
      drawVehiclePart(drawSeg, -wx,  wy, wz, wheelSize, 0.34, wheelSize, '#1a1d21');
      drawVehiclePart(drawSeg,  wx,  wy, wz, wheelSize, 0.34, wheelSize, '#1a1d21');

      if (isHead) {
        // --- Kiln-Head (鍛脊赫茲號車頭) ---
        let bodyCol = seg.hitFlash > 0 ? '#ffffff' : '#2b3035';
        if (isLocked) bodyCol = mixHex(bodyCol, '#f06595', 0.45);
        else if (state.overdriveTimer > 0) bodyCol = mixHex(bodyCol, '#4dabf7', 0.35);

        drawRotatedBox(sx, sy, seg.z, seg.lx, seg.ly, seg.lz, seg.roll || 0, seg.pitch || 0, seg.yaw || 0, bodyCol, 1, true);

        // White-hot Icebreaker Plow at nose
        const plowCol = state.overdriveTimer > 0 ? '#e7f5ff' : (seg.temp < -0.2 ? '#99e9f2' : '#ffec99');
        drawVehiclePart(drawSeg, seg.lx * 0.54, 0, -0.26, 0.72, seg.ly * 1.14, 0.96, plowCol);

        // Nuclear Vacuum-Tube Cab Core
        const coreCol = isLocked ? '#f06595' : (state.overdriveTimer > 0 ? '#74c0fc' : '#3bc9db');
        drawVehiclePart(drawSeg, -0.25, 0, seg.lz * 0.5 + 0.38, 1.9, seg.ly * 0.82, 0.78, coreCol);

        // Rear Arc-Welding Jaws
        drawVehiclePart(drawSeg, -seg.lx * 0.52, -0.42, 0.1, 0.55, 0.35, 0.65, '#ff922b');
        drawVehiclePart(drawSeg, -seg.lx * 0.52,  0.42, 0.1, 0.55, 0.35, 0.65, '#ff922b');

        // Broadcast Antenna + Charge Capacitor Arc
        const antTopZ = seg.lz * 0.5 + 1.45;
        drawVehiclePart(drawSeg, -0.45, 0, seg.lz * 0.5 + 1.0, 0.24, 0.24, 0.9, '#adb5bd');
        if ((seg.charge || 0) > 0.15 || isLocked) {
          const chCol = isLocked || seg.charge >= 0.65 ? '#f06595' : '#4dabf7';
          const pulseR = 0.45 + (seg.charge || 0.5) * 0.7 + 0.2 * Math.sin(state.time * 18);
          drawGroundCircle(sx - 0.45, sy, seg.z + antTopZ, pulseR, chCol, 2.0, null, 12);
        }

        // Indicator 1A: Kiln-Head Exhaust Plume (Blue-white Overdrive vs Orange Normal vs Black Backfire)
        const dirX = Math.cos(seg.yaw || 0);
        const dirY = Math.sin(seg.yaw || 0);
        const exhaustBaseX = sx - dirX * (seg.lx * 0.55);
        const exhaustBaseY = sy - dirY * (seg.lx * 0.55);
        const exhaustZ = seg.z + 0.25;
        if (state.backfireTimer > 0) {
          // Choking black backfire smoke clouds
          for (let k = 0; k < 3; k++) {
            const dist = 0.8 + k * 1.1 + ((state.time * 8 + k) % 1) * 0.7;
            drawBox(
              exhaustBaseX - dirX * dist,
              exhaustBaseY - dirY * dist + Math.sin(state.time * 12 + k) * 0.35,
              exhaustZ + k * 0.35,
              0.75 + k * 0.35, 0.75 + k * 0.35, 0.75 + k * 0.35,
              k % 2 === 0 ? '#181a1d' : '#343a40',
              0.78,
              false
            );
          }
        } else if (state.overdriveTimer > 0) {
          // Blazing blue-white supersonic ion jet
          const jetLen = 3.8 + Math.sin(state.time * 42) * 0.8;
          drawRotatedBox(
            exhaustBaseX - dirX * (jetLen * 0.45),
            exhaustBaseY - dirY * (jetLen * 0.45),
            exhaustZ,
            jetLen, 1.05, 0.75,
            0, 0, seg.yaw || 0,
            '#4dabf7', 0.78, false
          );
          drawRotatedBox(
            exhaustBaseX - dirX * (jetLen * 0.32),
            exhaustBaseY - dirY * (jetLen * 0.32),
            exhaustZ + 0.05,
            jetLen * 0.75, 0.5, 0.42,
            0, 0, seg.yaw || 0,
            '#ffffff', 0.95, false
          );
        } else {
          // Normal furnace flame scaled by speedRatio
          const flameLen = 1.1 + clamp(state.speedRatio, 0, 1) * 1.6 + Math.sin(state.time * 32) * 0.3;
          drawRotatedBox(
            exhaustBaseX - dirX * (flameLen * 0.45),
            exhaustBaseY - dirY * (flameLen * 0.45),
            exhaustZ,
            flameLen, 0.65, 0.48,
            0, 0, seg.yaw || 0,
            '#ff922b', 0.85, false
          );
          drawRotatedBox(
            exhaustBaseX - dirX * (flameLen * 0.28),
            exhaustBaseY - dirY * (flameLen * 0.28),
            exhaustZ,
            flameLen * 0.55, 0.34, 0.28,
            0, 0, seg.yaw || 0,
            '#fff3bf', 0.92, false
          );
        }

        // Indicator 1B: Climbing Salt-Frost Crystals when head.temp < 0
        if (seg.temp < 0) {
          drawFrostCrystals(drawSeg, -seg.temp);
        }
      } else {
        // --- Living Spine Modules (Cryo / Turbine / Coil) ---
        // Thermal Cascade base chassis color: Cold Iron -> Red-Hot -> White-Hot Corona
        let chassisCol = '#3d444c';
        if (seg.temp >= 0.85) {
          chassisCol = isCriticalMelt ? '#ffffff' : mixHex('#ff6b6b', '#fff9db', clamp((seg.temp - 0.85) / 0.15, 0, 1));
        } else if (seg.temp >= 0.45) {
          chassisCol = mixHex('#495057', '#e03131', clamp((seg.temp - 0.45) / 0.4, 0, 1));
        }
        if (seg.hitFlash > 0) chassisCol = '#ffffff';
        if (isLocked) chassisCol = mixHex(chassisCol, '#f06595', 0.42);

        drawRotatedBox(sx, sy, seg.z, seg.lx, seg.ly, seg.lz * 0.55, seg.roll || 0, seg.pitch || 0, seg.yaw || 0, chassisCol, 1, true);

        // Distinct living module upper assembly
        if (seg.kind === 'cryo') {
          // Cryo-Brine Vat: translucent cyan-blue tank columns + frost caps
          drawVehiclePart(drawSeg, -0.55, 0, seg.lz * 0.48, 1.05, seg.ly * 0.78, 1.15, '#3bc9db', 0, 0.82, true, '#e3fafc');
          drawVehiclePart(drawSeg,  0.65, 0, seg.lz * 0.48, 1.05, seg.ly * 0.78, 1.15, '#66d9e8', 0, 0.82, true, '#e3fafc');
          drawVehiclePart(drawSeg, 0, 0, seg.lz * 1.08, 2.35, seg.ly * 0.56, 0.25, '#e3fafc');
        } else if (seg.kind === 'coil') {
          // Hertz-Coil Bell: rotating silver-violet Tesla copper bell + jumping arc lightning
          const spinYaw = state.time * 4.5 + i;
          drawVehiclePart(drawSeg, 0, 0, seg.lz * 0.52, 1.45, 1.45, 1.1, '#7950f2', spinYaw);
          drawVehiclePart(drawSeg, 0, 0, seg.lz * 1.08, 1.75, 1.75, 0.34, '#e5dbff', -spinYaw * 1.4);
          // Jumping zigzag lightning
          const arcA = project(sx, sy, seg.z + seg.lz * 1.25);
          const arcB = project(
            sx + Math.cos(state.time * 24 + i) * 1.1,
            sy + Math.sin(state.time * 29 + i) * 1.1,
            seg.z + seg.lz * 0.45
          );
          const midX = (arcA[0] + arcB[0]) * 0.5 + Math.sin(state.time * 70 + i) * 10;
          const midY = (arcA[1] + arcB[1]) * 0.5 + Math.cos(state.time * 65 + i) * 8;
          ctx.strokeStyle = isLocked ? '#fff0f6' : '#d0bfff';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(arcA[0], arcA[1]);
          ctx.lineTo(midX, midY);
          ctx.lineTo(arcB[0], arcB[1]);
          ctx.stroke();
        } else {
          // Pyro-Turbine Pod: twin orange-red jet nacelles + fiery exhaust
          drawVehiclePart(drawSeg, 0, -seg.ly * 0.28, seg.lz * 0.48, 2.25, 0.78, 0.78, '#fd7e14');
          drawVehiclePart(drawSeg, 0,  seg.ly * 0.28, seg.lz * 0.48, 2.25, 0.78, 0.78, '#fd7e14');
          drawVehiclePart(drawSeg, -1.25, -seg.ly * 0.28, seg.lz * 0.48, 0.7, 0.48, 0.48, '#fff3bf', 0, 0.9, false);
          drawVehiclePart(drawSeg, -1.25,  seg.ly * 0.28, seg.lz * 0.48, 0.7, 0.48, 0.48, '#fff3bf', 0, 0.9, false);
        }

        drawMoltenCracks(drawSeg, seg.temp || 0);
        if ((seg.brittle || 0) >= 0.6) {
          drawBrittleIceShell(drawSeg);
        }

        if (i > 0 && seg.maxHp > 0 && seg.hp < seg.maxHp) {
          const ratio = clamp(seg.hp / seg.maxHp, 0, 1);
          const [bx, by] = project(sx, sy, seg.z + (seg.lz || 1.7) * 0.5 + 1.35);
          const barW = 30;
          const barH = 3.2;
          const x0 = bx - barW * 0.5;
          const y0 = by - barH * 0.5;
          ctx.fillStyle = 'rgba(10, 14, 18, 0.78)';
          ctx.fillRect(x0 - 1, y0 - 1, barW + 2, barH + 2);
          ctx.fillStyle = ratio < 0.35 ? '#66d9e8' : '#20c997';
          ctx.fillRect(x0, y0, Math.max(2, barW * ratio), barH);
        }
      }
    });
  }
}

function queueLiveModules() {
  const mods = state.liveModules;
  for (let i = 0; i < mods.length; i++) {
    const m = mods[i];
    const bobZ = (m.z || 0.7) + Math.sin(state.time * 4 + (m.pulsePhase || i)) * 0.14;
    const drawM = { ...m, z: bobZ };
    queueDraw(m.x + m.y - bobZ * 0.15, () => {
      drawShadow(m.x, m.y, bobZ - (m.lz || 1.2) * 0.5, m.lx || 2.5, m.ly || 1.6, m.yaw || 0);
      if (m.kind === 'cryo') {
        drawRotatedBox(m.x, m.y, bobZ, m.lx || 2.5, m.ly || 1.6, m.lz || 1.3, 0, 0, m.yaw || 0, '#3bc9db', 0.88, true, '#e3fafc');
        drawVehiclePart(drawM, 0, 0, (m.lz || 1.3) * 0.5 + 0.15, (m.lx || 2.5) * 0.6, (m.ly || 1.6) * 0.6, 0.35, '#e3fafc');
      } else if (m.kind === 'coil') {
        const spin = state.time * 3.5 + i;
        drawRotatedBox(m.x, m.y, bobZ, m.lx || 2.5, m.ly || 1.6, m.lz || 1.3, 0, 0, m.yaw || 0, '#7950f2', 1, true);
        drawVehiclePart(drawM, 0, 0, (m.lz || 1.3) * 0.55, 1.15, 1.15, 0.45, '#e5dbff', spin);
      } else {
        drawRotatedBox(m.x, m.y, bobZ, m.lx || 2.5, m.ly || 1.6, m.lz || 1.2, 0, 0, m.yaw || 0, '#fd7e14', 1, true);
        drawVehiclePart(drawM, -0.6, 0, 0.2, 0.8, (m.ly || 1.6) * 0.7, 0.55, '#ffd43b');
      }
    });
  }
}

function queueEnemies() {
  const minX = state.cam.x - state.view.offscreenX - 14;
  const enemies = state.enemies;

  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.x < minX) continue;
    const depth = e.x + e.y - e.z * 0.15;

    queueDraw(depth, () => {
      const isMirage = e.kind === 'mirage';
      const alpha = isMirage ? 0.36 + 0.14 * Math.sin(state.time * 18 + i) : 1.0;

      drawShadow(e.x, e.y, e.z - e.lz * 0.5, e.lx, e.ly, e.yaw || 0);

      let bodyCol = '#c92a2a';
      if (e.kind === 'anchor') bodyCol = '#5f3dc4';
      else if (e.kind === 'kettle') bodyCol = Math.sin(state.time * 28 + i) > 0 ? '#ffffff' : '#ff3b3b';
      else if (isMirage) bodyCol = '#b197fc';
      else if (e.kind === 'bastion') bodyCol = '#495057';
      else if (e.kind === 'cutter') bodyCol = '#e03131';

      if (e.hitFlash > 0) bodyCol = '#ffffff';
      else if ((e.stunTimer || 0) > 0) bodyCol = '#f06595';
      else if ((e.slowTimer || 0) > 0) bodyCol = '#748ffc';

      // Wheels (skip dark solid look for mirage ghost)
      if (!isMirage) {
        const wx = e.lx * 0.32, wy = e.ly * 0.52, wz = -e.lz * 0.34;
        drawVehiclePart(e, -wx, -wy, wz, 0.62, 0.28, 0.62, '#1d2024');
        drawVehiclePart(e,  wx, -wy, wz, 0.62, 0.28, 0.62, '#1d2024');
        drawVehiclePart(e, -wx,  wy, wz, 0.62, 0.28, 0.62, '#1d2024');
        drawVehiclePart(e,  wx,  wy, wz, 0.62, 0.28, 0.62, '#1d2024');
      }

      drawRotatedBox(
        e.x, e.y, e.z,
        e.lx, e.ly, e.lz,
        e.roll || 0, e.pitch || 0, e.yaw || 0,
        bodyCol, alpha, true,
        isMirage ? 'rgba(208, 191, 255, 0.7)' : null
      );

      if (e.kind === 'cutter') {
        // Front serrated saw-plow
        drawVehiclePart(e, e.lx * 0.52, 0, -0.1, 0.55, e.ly * 1.15, 0.7, '#adb5bd');
      } else if (e.kind === 'bastion') {
        // Heavy golden-steel frontal armor shield + roof salt mortar turret
        drawVehiclePart(e, e.lx * 0.54, 0, 0.08, 0.68, e.ly * 1.24, e.lz * 1.08, '#fcc419');
        drawVehiclePart(e, -0.2, 0, e.lz * 0.5 + 0.38, 1.35, 1.15, 0.65, '#868e96');
      } else if (e.kind === 'anchor') {
        // Twin-Hive roof ring antenna
        drawVehiclePart(e, 0, 0, e.lz * 0.5 + 0.35, 0.9, 0.9, 0.55, '#343a40');
        drawVehiclePart(e, 0, 0, e.lz * 0.5 + 0.85, 0.32, 0.32, 0.65, (e.telegraphTimer || 0) > 0 ? '#f06595' : '#9775fa');

        // Magenta concentric telegraph antenna arcs
        if ((e.telegraphTimer || 0) > 0) {
          const ringPhase = (state.time * 3.2) % 1;
          const r1 = 0.8 + ringPhase * 2.6;
          const r2 = 0.8 + ((ringPhase + 0.5) % 1) * 2.6;
          drawGroundCircle(e.x, e.y, e.z + e.lz * 0.5 + 1.1, r1, '#f06595', 2.4, null, 18);
          drawGroundCircle(e.x, e.y, e.z + e.lz * 0.5 + 1.1, r2, '#fff0f6', 1.6, null, 18);
        }
      } else if (e.kind === 'kettle') {
        // Volatile red-white pressurized boiler dome
        const domeCol = Math.sin(state.time * 28 + i) > 0 ? '#ff3b3b' : '#ffffff';
        drawVehiclePart(e, 0, 0, e.lz * 0.5 + 0.35, e.lx * 0.62, e.ly * 0.68, 0.75, domeCol);
      }

      if ((e.temp || 0) >= 0.75) {
        drawMoltenCracks(e, e.temp);
      }
      if ((e.brittle || 0) >= 0.6) {
        drawBrittleIceShell(e);
      }

      if (!isMirage && e.maxHp > 0 && e.hp < e.maxHp) {
        const ratio = clamp(e.hp / e.maxHp, 0, 1);
        const lowHp = ratio < 0.48;
        const barZ = e.z + (e.lz || 1.0) * 0.5 + (e.kind === 'anchor' || e.kind === 'kettle' ? 1.35 : 0.92);
        const [bx, by] = project(e.x, e.y, barZ);
        const barW = 34;
        const barH = 4.2;
        const x0 = bx - barW * 0.5;
        const y0 = by - barH * 0.5;
        ctx.fillStyle = 'rgba(10, 12, 16, 0.82)';
        ctx.fillRect(x0 - 1, y0 - 1, barW + 2, barH + 2);
        ctx.fillStyle = lowHp
          ? (Math.sin(state.time * 16 + i) > 0 ? '#ffd43b' : '#ffa94d')
          : '#ff4d4d';
        ctx.fillRect(x0, y0, Math.max(2, barW * ratio), barH);
        if (lowHp) {
          ctx.strokeStyle = 'rgba(255, 243, 191, 0.85)';
          ctx.lineWidth = 0.9;
          ctx.strokeRect(x0 - 1, y0 - 1, barW + 2, barH + 2);
        }
      }
    });
  }
}

function queueBoss() {
  const boss = state.boss;
  if (!boss) return;

  if (boss.kind === 'pendulum') {
    const bx = boss.x || 0;
    const by = boss.y || 0;
    const bz = boss.z || 1.2;
    const yaw = boss.yaw || 0;
    const swing = boss.bellAngle !== undefined
      ? boss.bellAngle
      : (boss.swingAngle !== undefined ? boss.swingAngle : Math.sin(state.time * 3.2) * 0.65);
    const isPunish = boss.state === 'punish' || !!boss.chainRed || (boss.punishTimer || 0) > 0 || boss.phase === 'punish' || !!boss.bellStuck;
    const trackBroken = !!boss.trackBroken;

    queueDraw(bx + by - bz * 0.15, () => {
      // Twin heavy armored crawler tracks (left & right flank)
      const trackOffset = boss.trackSpan || 4.8;
      const trackL = { x: bx, y: by - trackOffset, z: bz, roll: 0, pitch: 0, yaw };
      const trackR = { x: bx, y: by + trackOffset, z: bz, roll: 0, pitch: 0, yaw };

      drawShadow(trackL.x, trackL.y, 0.5, 6.4, 2.6, yaw);
      drawShadow(trackR.x, trackR.y, 0.5, 6.4, 2.6, yaw);

      const hullCol = (boss.hitFlash || 0) > 0 ? '#ffffff' : '#2b2d42';
      const brokenRoll = trackBroken ? -0.25 : 0;
      const brokenPitch = trackBroken ? 0.14 : 0;
      const trackLZ = trackBroken ? bz - 0.25 : bz;
      const trackLCol = (boss.hitFlash || 0) > 0 ? '#ffffff' : (trackBroken ? '#1b191c' : '#2b2d42');
      drawRotatedBox(trackL.x, trackL.y, trackLZ, 6.4, 2.5, 2.1, brokenRoll, brokenPitch, yaw, trackLCol, 1, true, trackBroken ? '#ff6b6b' : null);
      drawRotatedBox(trackR.x, trackR.y, trackR.z, 6.4, 2.5, 2.1, 0, 0, yaw, hullCol, 1, true);

      // Damaged single-side track smoke & ember sparks after Bell Shatter
      if (trackBroken) {
        for (let k = 0; k < 3; k++) {
          const phase = (state.time * 2.2 + k * 0.33) % 1;
          const smX = trackL.x - phase * 2.4;
          const smY = trackL.y + Math.sin(state.time * 7 + k * 2.1) * 0.45;
          const smZ = bz + 1.2 + phase * 3.0;
          const smSz = 0.65 + phase * 0.85;
          drawBox(smX, smY, smZ, smSz, smSz, smSz, k === 0 ? '#ff922b' : '#2b2d42', (1 - phase) * 0.72, false);
        }
      }

      // Steel Gantry Archway pillars & overhead crossbeam
      drawRotatedBox(trackL.x, trackL.y, (trackBroken ? bz + 2.55 : bz + 2.8), 1.4, 1.4, 3.8, brokenRoll * 0.6, 0, yaw, trackBroken ? '#343a40' : '#495057', 1, true);
      drawRotatedBox(trackR.x, trackR.y, bz + 2.8, 1.4, 1.4, 3.8, 0, 0, yaw, '#495057', 1, true);
      drawRotatedBox(bx, by, bz + 4.9, 1.8, trackOffset * 2 + 1.8, 1.2, brokenRoll * 0.35, 0, yaw, '#343a40', 1, true);

      // Suspended 100-ton Rusted Church Bell (prefer authoritative bellX/bellY/bellZ)
      const bellX = boss.bellX !== undefined ? boss.bellX : (bx - 0.3);
      const bellY = boss.bellY !== undefined ? boss.bellY : (by + (isPunish ? 0 : Math.sin(swing) * 3.1));
      const bellZ = boss.bellZ !== undefined ? boss.bellZ : (isPunish ? 0.85 : (bz + 2.3 - Math.cos(swing) * 1.1));

      // Tension Chains (Red-Hot during punish window!)
      const chainCol = isPunish ? '#ff3b3b' : '#adb5bd';
      const chainWidth = isPunish ? 4.2 : 2.5;
      drawWorldLine(bx, by - 1.4, bz + 4.6, bellX, bellY - 0.6, bellZ + 1.0, chainCol, chainWidth);
      drawWorldLine(bx, by + 1.4, bz + 4.6, bellX, bellY + 0.6, bellZ + 1.0, chainCol, chainWidth);
      if (isPunish) {
        drawWorldLine(bx, by - 1.4, bz + 4.6, bellX, bellY - 0.6, bellZ + 1.0, '#fff0f6', 1.4);
        drawWorldLine(bx, by + 1.4, bz + 4.6, bellX, bellY + 0.6, bellZ + 1.0, '#fff0f6', 1.4);
      }

      drawShadow(bellX, bellY, bellZ, 2.6, 2.6, 0);
      const bellCol = (boss.brittle || 0) >= 0.6 ? '#74c0fc' : (isPunish ? '#c92a2a' : '#8d5524');
      const bellRoll = isPunish ? 0.12 : swing * 0.4;
      drawRotatedBox(bellX, bellY, bellZ + 0.6, 2.1, 2.1, 1.8, bellRoll, 0, yaw, bellCol, 1, true);
      drawRotatedBox(bellX, bellY, bellZ - 0.35, 2.7, 2.7, 0.65, bellRoll, 0, yaw, '#b07d4f', 1, true);
    });
  } else if (boss.kind === 'queen') {
    const segs = boss.segments || [];
    const wingsOpen = !!(
      boss.state === 'beam_charge' ||
      boss.state === 'beam_fire' ||
      segs.some((s) => !!s.wingOpen) ||
      boss.wingsOpen ||
      boss.phase === 'beam_telegraph' ||
      boss.phase === 'beam' ||
      (boss.telegraphTimer || 0) > 0
    );
    const isRadarExposed = !!(boss.radarExposed || boss.state === 'silence_charge');
    const isRadarBroken = !!(boss.radarBroken || boss.state === 'paralyzed');

    // Couplers between Queen segments
    for (let i = 0; i < segs.length - 1; i++) {
      const a = segs[i];
      const b = segs[i + 1];
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      queueDraw(mx + my - 0.6, () => {
        drawWorldLine(a.x, a.y, (a.z || 1.2) + 0.4, b.x, b.y, (b.z || 1.2) + 0.4, '#ffd43b', 3.0);
      });
    }

    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const isHead = i === 0;
      const lx = s.lx || (isHead ? 4.4 : 3.4);
      const ly = s.ly || (isHead ? 2.8 : 2.4);
      const lz = s.lz || (isHead ? 2.4 : 1.9);
      const z = s.z !== undefined ? s.z : lz * 0.5 + 0.25;
      const segObj = { ...s, lx, ly, lz, z };
      const depth = s.x + s.y - z * 0.15;

      queueDraw(depth, () => {
        drawShadow(s.x, s.y, z - lz * 0.5, lx, ly, s.yaw || 0);

        // Obsidian mirror polyhedral body
        let hullCol = (s.hitFlash || 0) > 0 ? '#ffffff' : '#1b1e26';
        if ((s.armorBroken || s.broken) && !isHead) hullCol = '#5f3dc4'; // Exposed purple crystal spine!
        drawRotatedBox(s.x, s.y, z, lx, ly, lz, s.roll || 0, s.pitch || 0, s.yaw || 0, hullCol, 1, true, '#ffd43b');

        // Mirror specular crest
        drawVehiclePart(segObj, 0, 0, lz * 0.5 + 0.22, lx * 0.68, ly * 0.68, 0.42, (s.armorBroken || s.broken) ? '#b197fc' : '#495057', 0.785);

        if (isHead) {
          // Pipe-Organ Radar Altar
          if (isRadarBroken) {
            // Shattered / Paralyzed Radar Altar with sputtering sparks
            for (let p = -1; p <= 1; p++) {
              drawVehiclePart(segObj, -0.6, p * 0.65, lz * 0.5 + 0.65, 0.34, 0.34, 0.9 - Math.abs(p) * 0.2, '#495057', p * 0.35);
            }
            drawVehiclePart(segObj, 0.45, -0.22, lz * 0.5 + 0.65, 0.85, 0.36, 0.65, '#343a40', 0.55, 1, true, '#862e9c');
            drawVehiclePart(segObj, 0.72, 0.28, lz * 0.5 + 0.58, 0.7, 0.34, 0.55, '#5f3dc4', -0.75, 1, true, '#ff8787');
            drawWorldLine(s.x + 0.2, s.y - 0.3, z + lz * 0.5 + 0.9, s.x + 0.85, s.y + 0.35, z + lz * 0.5 + 0.7, '#ffd43b', 2.2);
            for (let k = 0; k < 4; k++) {
              const phase = (state.time * 4.5 + k * 0.25) % 1;
              const ang = k * 1.57 + state.time * 7.5;
              const spDist = phase * 1.8;
              const spX = s.x + 0.55 + Math.cos(ang) * spDist;
              const spY = s.y + Math.sin(ang) * spDist;
              const spZ = z + lz * 0.5 + 0.9 + Math.sin(phase * Math.PI) * 1.5;
              drawBox(spX, spY, spZ, 0.26, 0.26, 0.26, k % 2 === 0 ? '#ffd43b' : '#ff8787', 1 - phase * 0.85, false);
            }
          } else if (isRadarExposed) {
            // Phase 2 Exposed Radar: flashing blood-red alert spin & pulsing halo
            const flashOn = Math.sin(state.time * 32) > 0;
            const radarSpin = state.time * 12.0;
            const pipeCol = flashOn ? '#ff6b6b' : '#ffd43b';
            for (let p = -1; p <= 1; p++) {
              drawVehiclePart(segObj, -0.6, p * 0.65, lz * 0.5 + 0.95, 0.36, 0.36, 1.5 - Math.abs(p) * 0.25, pipeCol);
            }
            const dishCol = flashOn ? '#ff2a55' : '#fff5f5';
            drawVehiclePart(segObj, 0.55, 0, lz * 0.5 + 1.25, 1.85, 0.44, 1.35, dishCol, radarSpin, 1, true, '#ffd43b');
            const haloR = 1.35 + 0.35 * Math.sin(state.time * 24);
            drawGroundCircle(s.x + 0.55, s.y, z + lz * 0.5 + 1.3, haloR, '#ff2a55', 2.4, 'rgba(255, 42, 85, 0.28)', 14);
          } else {
            const radarSpin = state.time * 3.8;
            for (let p = -1; p <= 1; p++) {
              drawVehiclePart(segObj, -0.6, p * 0.65, lz * 0.5 + 0.9, 0.34, 0.34, 1.4 - Math.abs(p) * 0.25, '#ffd43b');
            }
            drawVehiclePart(segObj, 0.55, 0, lz * 0.5 + 1.05, 1.4, 0.38, 1.1, '#ff2a55', radarSpin);
          }
        } else if (s.wingOpen || (wingsOpen && i >= 3 && i <= 7)) {
          // Deployed White-Hot Prism Mirror Wings (segments 3..7)
          const wingCol = boss.state === 'beam_fire' ? '#ffffff' : '#fff9db';
          drawVehiclePart(segObj, 0, -ly * 0.85, 0.25, lx * 0.75, 1.65, 0.24, wingCol, -0.25, 1, true, '#ffd43b');
          drawVehiclePart(segObj, 0,  ly * 0.85, 0.25, lx * 0.75, 1.65, 0.24, wingCol,  0.25, 1, true, '#ffd43b');
        }

        if ((s.temp || 0) >= 0.75) drawMoltenCracks(segObj, s.temp);
        if ((s.brittle || 0) >= 0.6) drawBrittleIceShell(segObj);
      });
    }
  }

  // Detachable Boss Parts (for Falcon-mode orbital part-ripping)
  const parts = boss.parts;
  if (parts && parts.length > 0) {
    for (let i = 0; i < parts.length; i++) {
      const pt = parts[i];
      if (pt.ripped || pt.detached) continue;
      const pz = pt.z !== undefined ? pt.z : 1.4;
      const col = pt.kind === 'cryo' ? '#3bc9db' : pt.kind === 'coil' ? '#9775fa' : '#fd7e14';
      queueDraw(pt.x + pt.y - pz * 0.15, () => {
        drawRotatedBox(pt.x, pt.y, pz, pt.lx || 1.4, pt.ly || 1.2, pt.lz || 1.0, 0, 0, pt.yaw || 0, col, 1, true, '#ffd43b');
      });
    }
  }
}

function queueWrecks() {
  const minX = state.cam.x - state.view.offscreenX - 14;
  const wrecks = state.wrecks;
  for (let i = 0; i < wrecks.length; i++) {
    const w = wrecks[i];
    if (w.x < minX) continue;
    const lx = w.lx || 2.6;
    const ly = w.ly || 1.6;
    const lz = w.lz || 1.1;
    const z = w.z !== undefined ? w.z : lz * 0.5;
    const wreckObj = { ...w, lx, ly, lz, z };
    queueDraw(w.x + w.y - z * 0.15, () => {
      drawShadow(w.x, w.y, z, lx, ly, w.yaw || 0);
      let col = w.color || '#2b2421';
      if ((w.temp || 0) >= 0.85) col = '#fff3bf';
      else if ((w.temp || 0) >= 0.65) col = '#ff6b6b';
      drawRotatedBox(w.x, w.y, z, lx, ly, lz, w.roll || 0, w.pitch || 0, w.yaw || 0, col, 1, true);
      if ((w.temp || 0) >= 0.65) drawMoltenCracks(wreckObj, w.temp);
      if ((w.brittle || 0) >= 0.6) drawBrittleIceShell(wreckObj);
    });
  }
}

function resolveAnchorPoint(node) {
  if (!node) return null;
  if (Number.isFinite(node.x) && Number.isFinite(node.y)) {
    return { x: node.x, y: node.y, z: (node.z !== undefined ? node.z : 0.7) + 0.65 };
  }
  return null;
}

function queueTethersAndHarpoons() {
  const isLocked = !!state.beat.isHarmonicLocked;
  const tethers = state.tethers;

  for (let i = 0; i < tethers.length; i++) {
    const t = tethers[i];
    const pA = resolveAnchorPoint(t.a);
    const pB = resolveAnchorPoint(t.b);
    if (!pA || !pB) continue;

    const depth = (pA.x + pB.x) * 0.5 + (pA.y + pB.y) * 0.5 - 1.4;
    const tension = t.tension || 0;
    const isRazor = tension >= 0.75;

    queueDraw(depth, () => {
      const segs = 14;
      const dx = pB.x - pA.x;
      const dy = pB.y - pA.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;

      const sag = tension < 0.45 ? (1 - tension / 0.45) * 1.05 : 0;
      const vibAmp = tension >= 0.45 ? clamp((tension - 0.35) * 0.28, 0.04, 0.32) : 0;

      const pts = new Array(segs + 1);
      for (let k = 0; k <= segs; k++) {
        const u = k / segs;
        const env = Math.sin(u * Math.PI);
        const vib = vibAmp > 0 ? Math.sin(u * Math.PI * 5 + state.time * 58 + i) * env * vibAmp : 0;
        const wx = lerp(pA.x, pB.x, u) + nx * vib;
        const wy = lerp(pA.y, pB.y, u) + ny * vib;
        const wz = Math.max(0.15, lerp(pA.z, pB.z, u) - env * sag);
        pts[k] = project(wx, wy, wz);
      }

      const drawPath = () => {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k <= segs; k++) ctx.lineTo(pts[k][0], pts[k][1]);
        ctx.stroke();
      };

      ctx.lineCap = 'round';
      if (isLocked) {
        // Superconducting Magenta Neon Resonance!
        ctx.strokeStyle = 'rgba(240, 101, 149, 0.48)';
        ctx.lineWidth = 8.5;
        drawPath();
        ctx.strokeStyle = '#f06595';
        ctx.lineWidth = 4.2;
        drawPath();
        ctx.strokeStyle = '#fff0f6';
        ctx.lineWidth = 1.8;
        drawPath();
      } else if (isRazor) {
        // Blinding Orange-White Plasma Razor Wire!
        ctx.strokeStyle = 'rgba(255, 146, 43, 0.52)';
        ctx.lineWidth = 7.5;
        drawPath();
        ctx.strokeStyle = '#ffd43b';
        ctx.lineWidth = 3.6;
        drawPath();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        drawPath();
      } else if (t.mode === 'bolas') {
        ctx.strokeStyle = 'rgba(77, 171, 247, 0.55)';
        ctx.lineWidth = 5.5;
        drawPath();
        ctx.strokeStyle = '#fff3bf';
        ctx.lineWidth = 2.2;
        drawPath();
      } else if (t.mode === 'reel') {
        ctx.strokeStyle = 'rgba(59, 201, 219, 0.55)';
        ctx.lineWidth = 4.2;
        drawPath();
        ctx.strokeStyle = '#c5f6fa';
        ctx.lineWidth = 1.6;
        drawPath();
      } else {
        // Slack / warming iron cable
        const warmCol = mixHex('#868e96', '#ffa94d', clamp(tension / 0.75, 0, 1));
        ctx.strokeStyle = 'rgba(20, 22, 26, 0.75)';
        ctx.lineWidth = 3.6;
        drawPath();
        ctx.strokeStyle = warmCol;
        ctx.lineWidth = 1.8;
        drawPath();
      }
      ctx.lineCap = 'butt';
    });
  }

  // Enemy iron harpoons
  const harpoons = state.harpoons;
  for (let i = 0; i < harpoons.length; i++) {
    const h = harpoons[i];
    const pA = resolveAnchorPoint(h.src || h.a);
    const pB = resolveAnchorPoint(h.dst || h.b);
    if (!pA || !pB) continue;
    const depth = (pA.x + pB.x) * 0.5 + (pA.y + pB.y) * 0.5 - 1.2;
    queueDraw(depth, () => {
      const s0 = project(pA.x, pA.y, pA.z);
      const s1 = project(pB.x, pB.y, pB.z);
      ctx.strokeStyle = 'rgba(30, 32, 36, 0.9)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(s0[0], s0[1]);
      ctx.lineTo(s1[0], s1[1]);
      ctx.stroke();

      ctx.strokeStyle = '#ff8787';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(s0[0], s0[1]);
      ctx.lineTo(s1[0], s1[1]);
      ctx.stroke();
      ctx.setLineDash([]);
    });
  }
}

function queueParticlesAndDebris() {
  const particles = state.particles;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const maxLife = p.maxLife || 0.5;
    const t = clamp((p.life || 0) / maxLife, 0, 1);
    const a = (p.alpha !== undefined ? p.alpha : 0.65) * (1 - t);
    if (a <= 0.02) continue;
    const sz = p.size || 0.4;
    const z = p.z !== undefined ? p.z : 0.3;
    queueDraw(p.x + p.y - z * 0.2, () => {
      drawBox(p.x, p.y, z, sz, sz, sz, p.color || '#d0ebff', a, !!p.stroke);
    });
  }

  const debris = state.debris;
  const vac = state.beat.vacuumSilence || 0;
  for (let i = 0; i < debris.length; i++) {
    const d = debris[i];
    const z = d.z !== undefined ? d.z : 0.4;
    queueDraw(d.x + d.y - z * 0.2, () => {
      drawShadow(d.x, d.y, z, d.lx || 0.5, d.ly || 0.4, d.yaw || 0);
      drawRotatedBox(
        d.x, d.y, z,
        d.lx || 0.5, d.ly || 0.4, d.lz || 0.35,
        d.roll || 0, d.pitch || 0, d.yaw || 0,
        d.color || '#495057',
        1,
        true,
        vac > 0.2 ? 'rgba(255, 224, 150, 0.7)' : null
      );
    });
  }

  const flashes = state.muzzleFlashes;
  for (let i = 0; i < flashes.length; i++) {
    const mf = flashes[i];
    const a = 1 - clamp((mf.life || 0) / (mf.maxLife || 0.08), 0, 1);
    const sz = mf.size || 0.6;
    const z = mf.z !== undefined ? mf.z : 0.8;
    queueDraw(mf.x + mf.y - z * 0.3, () => {
      drawBox(mf.x, mf.y, z, sz, sz, sz, mf.color || '#fff3bf', a, false);
    });
  }
}

function queueBullets() {
  const bullets = state.bullets;
  if (!Array.isArray(bullets) || bullets.length === 0) return;

  const minX = state.cam.x - state.view.offscreenX - 16;
  const maxX = state.cam.x + state.view.offscreenX + 16;

  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i];
    if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
    if (b.x < minX || b.x > maxX) continue;

    const bz = Number.isFinite(b.z) ? b.z : 0.85;
    const vx = Number.isFinite(b.vx) ? b.vx : (b.friendly ? -40 : 40);
    const vy = Number.isFinite(b.vy) ? b.vy : 0;
    const vz = Number.isFinite(b.vz) ? b.vz : 0;
    const spd = Math.hypot(vx, vy, vz);
    const dx = spd > 0.01 ? vx / spd : (b.friendly ? -1 : 1);
    const dy = spd > 0.01 ? vy / spd : 0;
    const dz = spd > 0.01 ? vz / spd : 0;
    const tracerLen = clamp(spd * 0.045, 1.5, 3.0);

    const tx = b.x - dx * tracerLen;
    const ty = b.y - dy * tracerLen;
    const tz = Math.max(0.08, bz - dz * tracerLen);
    const isFriendly = !!b.friendly;
    const col = b.color || (isFriendly ? '#66d9e8' : '#ff4d4d');
    const glowCol = shadeHex(col, 1.0, 0.45);

    queueDraw(b.x + b.y - bz * 0.25, () => {
      const pHead = project(b.x, b.y, bz);
      const pTail = project(tx, ty, tz);

      ctx.lineCap = 'round';
      ctx.strokeStyle = glowCol;
      ctx.lineWidth = isFriendly ? 6.5 : 7.2;
      ctx.beginPath();
      ctx.moveTo(pTail[0], pTail[1]);
      ctx.lineTo(pHead[0], pHead[1]);
      ctx.stroke();

      ctx.strokeStyle = col;
      ctx.lineWidth = isFriendly ? 3.2 : 3.6;
      ctx.beginPath();
      ctx.moveTo(pTail[0], pTail[1]);
      ctx.lineTo(pHead[0], pHead[1]);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pTail[0], pTail[1]);
      ctx.lineTo(pHead[0], pHead[1]);
      ctx.stroke();
      ctx.lineCap = 'butt';
    });
  }
}

// --- Stage 4: Foreground Atmosphere & Act Overlays ---
function drawAtmosphere() {
  const { W, H } = state.view;
  const act = state.act;
  const windLines = state.scenery.windLines;

  // Wind streaks (Act I ice sheen, Act II violet storm slashes, Act III ember streaks)
  ctx.lineWidth = act === 2 ? 1.8 : 1.3;
  for (let i = 0; i < windLines.length; i++) {
    const w = windLines[i];
    const x0 = w.x * W;
    const y0 = w.y * H;
    const a = (w.alpha || 0.1) * (act === 2 ? 1.85 : 1.0);
    ctx.strokeStyle = act === 3
      ? `rgba(255, 212, 130, ${a.toFixed(3)})`
      : act === 2
        ? `rgba(177, 151, 252, ${a.toFixed(3)})`
        : `rgba(215, 242, 255, ${a.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 - w.len * COS30, y0 + w.len * SIN30);
    ctx.stroke();
  }

  // Cached corner glows per Act
  if (gradCache) {
    if (act === 1) {
      ctx.fillStyle = gradCache.ur1;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = gradCache.ll1;
      ctx.fillRect(0, 0, W, H);
    } else if (act === 2) {
      ctx.fillStyle = gradCache.ur2;
      ctx.fillRect(0, 0, W, H);
    } else {
      ctx.fillStyle = gradCache.ll3;
      ctx.fillRect(0, 0, W, H);
    }

    // Overdrive supersonic cyan rim glow
    if (state.overdriveTimer > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(state.overdriveTimer / 1.5, 0.25, 0.85);
      ctx.fillStyle = gradCache.overdriveVig;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // Harmonic Lock magenta rim glow
    if (state.beat.isHarmonicLocked) {
      ctx.save();
      ctx.globalAlpha = 0.65 + 0.25 * Math.sin(state.time * 14);
      ctx.fillStyle = gradCache.harmonicVig;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // Act II Earplug Mode oppressive chromatic vignette
    const ear = clamp(state.beat.earplugMode || 0, 0, 1);
    if (ear > 0.02) {
      ctx.save();
      ctx.globalAlpha = ear;
      ctx.fillStyle = gradCache.earplugVig;
      ctx.fillRect(0, 0, W, H);
      // Chromatic aberration edge slivers
      ctx.strokeStyle = `rgba(95, 61, 196, ${(ear * 0.45).toFixed(3)})`;
      ctx.lineWidth = 4;
      ctx.strokeRect(3, 3, W - 6, H - 6);
      ctx.strokeStyle = `rgba(255, 60, 120, ${(ear * 0.28).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(7, 5, W - 14, H - 10);
      ctx.restore();
    }

    // Act III Vacuum Silence dark spotlight & floating zero-G motes
    const vac = clamp(state.beat.vacuumSilence || 0, 0, 1);
    if (vac > 0.02) {
      ctx.save();
      ctx.globalAlpha = vac;
      ctx.fillStyle = gradCache.vacuumVig;
      ctx.fillRect(0, 0, W, H);
      // Suspended shimmering dust/gravel motes frozen in zero-G
      for (let m = 0; m < 28; m++) {
        const mx = ((m * 197 + 43) % 100) * 0.01 * W + Math.sin(state.time * 0.7 + m) * 6;
        const my = ((m * 313 + 17) % 100) * 0.01 * H + Math.cos(state.time * 0.5 + m * 2) * 5;
        const sparkle = 0.35 + 0.55 * Math.abs(Math.sin(state.time * 4.5 + m));
        ctx.fillStyle = m % 3 === 0
          ? `rgba(255, 135, 135, ${(sparkle * vac).toFixed(3)})`
          : `rgba(255, 243, 191, ${(sparkle * vac).toFixed(3)})`;
        ctx.fillRect(mx, my, 2.6, 2.6);
      }
      ctx.restore();
    }
  }

  // Player damage hit flash red border vignette
  const dmgFlash = clamp(state.damageFlash || 0, 0, 1);
  if (dmgFlash > 0.01) {
    const alpha = clamp(dmgFlash * 1.15, 0, 0.85);
    ctx.save();
    if (gradCache && gradCache.damageVig) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = gradCache.damageVig;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = `rgba(255, 45, 45, ${(alpha * 0.22).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.strokeStyle = `rgba(255, 45, 45, ${(alpha * 0.65).toFixed(3)})`;
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, W - 8, H - 8);
    ctx.restore();
  }
}

// --- Stage 5: Minimal Diegetic End State Overlay (Zero Clutter) ---
function drawEndOverlay() {
  if (!state.gameOver && !state.victory) return;
  const { W, H } = state.view;
  const cx = W * 0.5;
  const cy = H * 0.46;
  const isWin = !!state.victory;

  ctx.save();
  ctx.fillStyle = isWin ? 'rgba(18, 10, 8, 0.56)' : 'rgba(10, 16, 24, 0.68)';
  ctx.fillRect(0, 0, W, H);

  // Geometric Emblem
  ctx.save();
  ctx.translate(cx, cy - 28);
  ctx.lineWidth = 3;
  if (isWin) {
    // Shattered Pale Corona Sun emblem
    ctx.strokeStyle = '#ffd43b';
    ctx.beginPath();
    ctx.arc(0, 0, 42, 0.25, Math.PI * 1.15);
    ctx.stroke();
    ctx.strokeStyle = '#ff922b';
    ctx.beginPath();
    ctx.arc(0, 0, 42, Math.PI + 0.3, Math.PI * 2 - 0.15);
    ctx.stroke();
    ctx.strokeStyle = '#4dabf7';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-54, 18);
    ctx.lineTo(54, -18);
    ctx.stroke();
  } else {
    // Frozen Salt-Crystal Spike emblem
    ctx.strokeStyle = '#99e9f2';
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 44, Math.sin(a) * 44);
      ctx.stroke();
    }
    ctx.fillStyle = '#e3fafc';
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isWin ? '#fff3bf' : '#e3fafc';
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(isWin ? 'CORONA SHATTERED' : 'SALT-FROZEN STALL', cx, cy + 44);

  // Pulsing minimal restart ring prompt
  const pulse = 0.6 + 0.4 * Math.sin(state.time * 4.5);
  ctx.fillStyle = `rgba(255, 255, 255, ${(0.65 + pulse * 0.3).toFixed(3)})`;
  ctx.font = '600 14px system-ui, -apple-system, sans-serif';
  ctx.fillText('[ R ]  /  CLICK', cx, cy + 84);
  ctx.restore();
}

function drawPopups() {
  if (!Array.isArray(state.popups) || state.popups.length === 0) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 13px system-ui, -apple-system, "Noto Sans TC", sans-serif';
  for (let i = 0; i < state.popups.length; i++) {
    const p = state.popups[i];
    const [sx, sy] = project(p.x, p.y, p.z || 1.6);
    const alpha = clamp(1 - (p.life / (p.maxLife || 0.95)), 0, 1);
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(10, 14, 22, 0.85)';
    ctx.strokeText(p.text, sx, sy);
    ctx.fillStyle = p.color || '#fff3bf';
    ctx.fillText(p.text, sx, sy);
  }
  ctx.restore();
}

// --- Main Render Entrypoint ---
export function renderScene(dt = 0) {
  if (!ctx) return;

  if (!gradCache || gradCache.W !== state.view.W || gradCache.H !== state.view.H) {
    rebuildGradients();
  }

  const { DPR } = state.view;
  ctx.save();
  ctx.scale(DPR, DPR);

  // Subtle physical shake on heavy impacts (hitStop / thermal shock / shatter)
  const shake = state.cam.shake || 0;
  if (shake > 0.001) {
    const sx = Math.sin(state.time * 97 + dt * 13) * shake * 6;
    const sy = Math.cos(state.time * 113 + dt * 17) * shake * 4;
    ctx.translate(sx, sy);
  }

  drawGround();
  drawGroundEffects();

  resetQueue();
  queueScenery();
  queueSpine();
  queueLiveModules();
  queueEnemies();
  queueBoss();
  queueWrecks();
  queueTethersAndHarpoons();
  queueBullets();
  queueParticlesAndDebris();
  flushQueue();

  drawPopups();
  drawAtmosphere();
  drawEndOverlay();

  ctx.restore();
}
