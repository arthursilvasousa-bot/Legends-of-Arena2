import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SRC_PORTRAIT = 'public/assets/aistudio/images__1__6246efc3.jpg';
const SRC_SHEET1 = 'public/assets/aistudio/Folha_de_Sprites_do_Tesla_Neon_e2311453.png';
const SRC_GUARD = 'public/assets/aistudio/Her_i_Dourado_em_Guarda_Pixelada_c9d9addf.png';
const SRC_SPECIALS = 'public/assets/aistudio/Sprite_Sheet_de_Ataques_El_tricos_ee8f6793.png';

const OUT_DIR = 'public/assets/tesla';
const ANIM_DIR = path.join(OUT_DIR, 'animations');
const FX_DIR = path.join(OUT_DIR, 'fx');

if (fs.existsSync(OUT_DIR)) {
  for (const entry of fs.readdirSync(OUT_DIR)) {
    fs.rmSync(path.join(OUT_DIR, entry), { recursive: true, force: true });
  }
}
fs.mkdirSync(ANIM_DIR, { recursive: true });
fs.mkdirSync(FX_DIR, { recursive: true });

const W = 1536;
const H = 1024;

function loadRgba(filePath) {
  return execFileSync('convert', [filePath, '-depth', '8', 'rgba:-'], {
    maxBuffer: 64 * 1024 * 1024,
  });
}

const sheet1Buf = loadRgba(SRC_SHEET1);
const guardBuf = loadRgba(SRC_GUARD);
const specialsBuf = loadRgba(SRC_SPECIALS);

function getPx(buf, x, y) {
  if (x < 0 || y < 0 || x >= W || y >= H) return [0, 0, 0, 0];
  const i = (y * W + x) * 4;
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
}

// Sheet 1 dark studio backdrop + dark-slate floor shadow puddles
function isSheet1BgColor(r, g, b) {
  const maxc = Math.max(r, g, b);
  const minc = Math.min(r, g, b);
  const sat = maxc - minc;
  return (maxc <= 46 && sat <= 22) || (maxc <= 54 && sat <= 18 && r <= 44 && g <= 46);
}

// Extract an entire row of Sheet 1 cleanly using 2D 8-connected components
// (eliminates all horizontal divider bars, floor shadows, and overlapping limb clipping)
function extractSheet1RowComponents(y1, y2, excludeFn = null) {
  const bh = y2 - y1 + 1;
  const total = W * bh;
  const rawRgba = new Uint8ClampedArray(total * 4);
  const bgMask = new Uint8Array(total);

  for (let y = y1; y <= y2; y++) {
    for (let x = 0; x < W; x++) {
      if (excludeFn && excludeFn(x, y)) continue;
      const [r, g, b, a] = getPx(sheet1Buf, x, y);
      const idx = (y - y1) * W + x;
      rawRgba[idx * 4] = r;
      rawRgba[idx * 4 + 1] = g;
      rawRgba[idx * 4 + 2] = b;
      rawRgba[idx * 4 + 3] = a;
    }
  }

  // BFS flood-fill from row border pixels matching dark studio backdrop / floor shadow
  const q = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const trySeed = (lx, ly) => {
    if (lx < 0 || ly < 0 || lx >= W || ly >= bh) return;
    const idx = ly * W + lx;
    if (bgMask[idx]) return;
    const i4 = idx * 4;
    if (rawRgba[i4 + 3] === 0 || isSheet1BgColor(rawRgba[i4], rawRgba[i4 + 1], rawRgba[i4 + 2])) {
      bgMask[idx] = 1;
      q[tail++] = idx;
    }
  };
  for (let lx = 0; lx < W; lx++) {
    trySeed(lx, 0);
    trySeed(lx, bh - 1);
  }
  for (let ly = 0; ly < bh; ly++) {
    trySeed(0, ly);
    trySeed(W - 1, ly);
  }
  while (head < tail) {
    const cur = q[head++];
    const cx = cur % W;
    const cy = (cur - cx) / W;
    for (const [nx, ny] of [
      [cx - 1, cy],
      [cx + 1, cy],
      [cx, cy - 1],
      [cx, cy + 1],
    ]) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= bh) continue;
      const nIdx = ny * W + nx;
      if (bgMask[nIdx]) continue;
      const ni = nIdx * 4;
      if (rawRgba[ni + 3] === 0 || isSheet1BgColor(rawRgba[ni], rawRgba[ni + 1], rawRgba[ni + 2])) {
        bgMask[nIdx] = 1;
        q[tail++] = nIdx;
      }
    }
  }

  // Also clear enclosed interior background pockets >= 14px (e.g., triangles between legs/arms)
  // while leaving 1-3px dark armor outlines intact.
  const pocketVis = new Uint8Array(total);
  for (let idx = 0; idx < total; idx++) {
    if (bgMask[idx] || pocketVis[idx]) continue;
    const i4 = idx * 4;
    if (!isSheet1BgColor(rawRgba[i4], rawRgba[i4 + 1], rawRgba[i4 + 2])) continue;
    let ph = 0;
    let pt = 0;
    pocketVis[idx] = 1;
    q[pt++] = idx;
    const pocketPixels = [];
    while (ph < pt) {
      const cur = q[ph++];
      pocketPixels.push(cur);
      const cx = cur % W;
      const cy = (cur - cx) / W;
      for (const [nx, ny] of [
        [cx - 1, cy],
        [cx + 1, cy],
        [cx, cy - 1],
        [cx, cy + 1],
      ]) {
        if (nx < 0 || ny < 0 || nx >= W || ny >= bh) continue;
        const nIdx = ny * W + nx;
        if (bgMask[nIdx] || pocketVis[nIdx]) continue;
        const ni = nIdx * 4;
        if (isSheet1BgColor(rawRgba[ni], rawRgba[ni + 1], rawRgba[ni + 2])) {
          pocketVis[nIdx] = 1;
          q[pt++] = nIdx;
        }
      }
    }
    if (pocketPixels.length >= 14) {
      for (const pIdx of pocketPixels) bgMask[pIdx] = 1;
    }
  }

  // Decontaminate dark-indigo halo pixels touching bgMask & mark foreground
  const fg = new Uint8Array(total);
  for (let idx = 0; idx < total; idx++) {
    const i4 = idx * 4;
    if (bgMask[idx]) {
      rawRgba[i4] = 0;
      rawRgba[i4 + 1] = 0;
      rawRgba[i4 + 2] = 0;
      rawRgba[i4 + 3] = 0;
      continue;
    }
    const r = rawRgba[i4];
    const g = rawRgba[i4 + 1];
    const b = rawRgba[i4 + 2];
    const cx = idx % W;
    const cy = (idx - cx) / W;
    let touchesBg = false;
    for (let dy = -1; dy <= 1 && !touchesBg; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= bh || bgMask[ny * W + nx]) {
          touchesBg = true;
          break;
        }
      }
    }
    const maxc = Math.max(r, g, b);
    if (touchesBg && maxc < 68 && b >= r) {
      if (maxc <= 46) {
        rawRgba[i4] = 0;
        rawRgba[i4 + 1] = 0;
        rawRgba[i4 + 2] = 0;
        rawRgba[i4 + 3] = 0;
      } else {
        const t = (maxc - 46) / 22;
        const na = Math.round(t * 225);
        rawRgba[i4] = Math.min(255, Math.max(0, Math.round((r - 16) / Math.max(0.28, t))));
        rawRgba[i4 + 1] = Math.min(255, Math.max(0, Math.round((g - 20) / Math.max(0.28, t))));
        rawRgba[i4 + 2] = Math.min(255, Math.max(0, Math.round((b - 28) / Math.max(0.28, t))));
        rawRgba[i4 + 3] = na;
      }
    }
    if (rawRgba[i4 + 3] > 24) fg[idx] = 1;
  }

  // Group foreground pixels into 8-connected components (radius 2px bridges tiny anti-alias gaps)
  const vis = new Uint8Array(total);
  const comps = [];
  for (let idx = 0; idx < total; idx++) {
    if (!fg[idx] || vis[idx]) continue;
    let ch = 0;
    let ct = 0;
    vis[idx] = 1;
    q[ct++] = idx;
    const pixels = [];
    let minX = W;
    let maxX = 0;
    let minY = bh;
    let maxY = 0;
    while (ch < ct) {
      const cur = q[ch++];
      pixels.push(cur);
      const cx = cur % W;
      const cy = (cur - cx) / W;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= bh) continue;
          const n = ny * W + nx;
          if (fg[n] && !vis[n]) {
            vis[n] = 1;
            q[ct++] = n;
          }
        }
      }
    }
    comps.push({
      pixels,
      count: pixels.length,
      minX,
      maxX,
      minY,
      maxY,
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
    });
  }

  const majors = comps.filter((c) => c.count >= 150).sort((a, b) => a.minX - b.minX);
  const minors = comps.filter((c) => c.count >= 8 && c.count < 150);

  // Attach small detached sparks within 14px of a major component box
  for (const m of minors) {
    let best = null;
    let bestDist = 15;
    for (const maj of majors) {
      const dx = Math.max(0, maj.minX - m.maxX, m.minX - maj.maxX);
      const dy = Math.max(0, maj.minY - m.maxY, m.minY - maj.maxY);
      const d = Math.hypot(dx, dy);
      if (d < bestDist) {
        bestDist = d;
        best = maj;
      }
    }
    if (best) {
      for (const p of m.pixels) best.pixels.push(p);
      best.minX = Math.min(best.minX, m.minX);
      best.maxX = Math.max(best.maxX, m.maxX);
      best.minY = Math.min(best.minY, m.minY);
      best.maxY = Math.max(best.maxY, m.maxY);
    }
  }

  // Materialize each major component into a clean padded frame RGBA buffer
  return majors.map((maj) => {
    const pad = 2;
    const fx1 = Math.max(0, maj.minX - pad);
    const fy1 = Math.max(0, maj.minY - pad);
    const fx2 = Math.min(W - 1, maj.maxX + pad);
    const fy2 = Math.min(bh - 1, maj.maxY + pad);
    const fw = fx2 - fx1 + 1;
    const fh = fy2 - fy1 + 1;
    const out = new Uint8ClampedArray(fw * fh * 4);
    for (const idx of maj.pixels) {
      const sx = idx % W;
      const sy = (idx - sx) / W;
      const di = ((sy - fy1) * fw + (sx - fx1)) * 4;
      const si = idx * 4;
      out[di] = rawRgba[si];
      out[di + 1] = rawRgba[si + 1];
      out[di + 2] = rawRgba[si + 2];
      out[di + 3] = rawRgba[si + 3];
    }
    return { bw: fw, bh: fh, rgba: out, sheetY1: y1 + fy1, sheetY2: y1 + fy2 };
  });
}

// Decontaminate low-alpha white-matte haze on Sheet 2 while preserving bright white plasma cores (a >= 175)
function cleanWhiteMattePixel(r, g, b, a, isFx = false) {
  const maxc = Math.max(r, g, b);
  const minc = Math.min(r, g, b);
  const sat = maxc - minc;

  // Strip ONLY faint outer neutral-white haze from imperfectly removed white canvas (never solid white plasma cores!)
  if (sat <= 20 && minc >= 218 && a < 165) {
    return [0, 0, 0, 0];
  }

  // Gently un-matte semi-transparent edges without crushing cyan glow to black
  if (a < 225 && a > 14) {
    const af = a / 255;
    if (b >= r + 12) {
      const nb = Math.min(255, Math.max(b, Math.round(180 + 75 * af)));
      const ng = Math.min(255, Math.max(g * 0.85, Math.round((g - (1 - af) * 140) / Math.max(0.35, af))));
      const nr = Math.max(0, Math.min(255, Math.round((r - (1 - af) * 210) / Math.max(0.4, af))));
      return [nr, ng, nb, a];
    }
    const nr = Math.max(0, Math.min(255, Math.round((r - (1 - af) * 210) / Math.max(0.35, af))));
    const ng = Math.max(0, Math.min(255, Math.round((g - (1 - af) * 210) / Math.max(0.35, af))));
    const nb = Math.max(0, Math.min(255, Math.round((b - (1 - af) * 210) / Math.max(0.35, af))));
    return [nr, ng, nb, a];
  }

  // Keep cyan FX glow vibrant rather than milky white-blue
  if (isFx && b >= r + 24 && minc >= 160 && a < 242) {
    const nr = Math.max(0, Math.round(r * 0.65));
    const ng = Math.min(255, Math.round(g * 0.96));
    const nb = 255;
    return [nr, ng, nb, a];
  }

  return [r, g, b, a];
}

function extractTransparentBox(buf, box, opts = {}) {
  const [x1, y1, x2, y2] = box;
  const bw = x2 - x1 + 1;
  const bh = y2 - y1 + 1;
  const total = bw * bh;
  const rgba = new Uint8ClampedArray(total * 4);
  const fg = new Uint8Array(total);
  const {
    exclude = null,
    keepOnly = null,
    alphaTransform = null,
    dropOrphans = 'tiny',
    stripFloorShadow = false,
    unmatteWhite = false,
    isFx = false,
  } = opts;

  for (let y = y1; y <= y2; y++) {
    for (let x = x1; x <= x2; x++) {
      if (exclude && exclude(x, y)) continue;
      let [r, g, b, a] = getPx(buf, x, y);
      if (a <= 20) continue;

      if (stripFloorShadow) {
        const maxc = Math.max(r, g, b);
        const minc = Math.min(r, g, b);
        const sat = maxc - minc;
        // Soft purple-gray floor shadow ellipses beneath Sheet 2 boots & bottom border artifacts
        if (a <= 135 && sat <= 34 && maxc <= 135) continue;
        if (y >= 994 && a < 210) continue;
      }

      if (exclude && exclude(x, y, r, g, b, a)) continue;
      if (keepOnly && !keepOnly(x, y, r, g, b, a)) continue;

      if (unmatteWhite) {
        [r, g, b, a] = cleanWhiteMattePixel(r, g, b, a, isFx);
        if (a <= 16) continue;
      }

      const na = alphaTransform ? alphaTransform(x, y, r, g, b, a) : a;
      if (na <= 14) continue;
      const idx = (y - y1) * bw + (x - x1);
      rgba[idx * 4] = r;
      rgba[idx * 4 + 1] = g;
      rgba[idx * 4 + 2] = b;
      rgba[idx * 4 + 3] = na;
      fg[idx] = 1;
    }
  }
  return cleanupOrphans({ bw, bh, rgba }, fg, dropOrphans);
}

function cleanupOrphans(frame, fg, mode) {
  if (!mode) return frame;
  const { bw, bh, rgba } = frame;
  const total = bw * bh;
  const vis = new Uint8Array(total);
  const q = new Int32Array(total);
  const comps = [];
  for (let i = 0; i < total; i++) {
    if (!fg[i] || vis[i]) continue;
    let head = 0;
    let tail = 0;
    vis[i] = 1;
    q[tail++] = i;
    const pixels = [];
    let minLx = bw;
    let maxLx = 0;
    let minLy = bh;
    let maxLy = 0;
    while (head < tail) {
      const cur = q[head++];
      pixels.push(cur);
      const cx = cur % bw;
      const cy = (cur - cx) / bw;
      if (cx < minLx) minLx = cx;
      if (cx > maxLx) maxLx = cx;
      if (cy < minLy) minLy = cy;
      if (cy > maxLy) maxLy = cy;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
          const n = ny * bw + nx;
          if (fg[n] && !vis[n]) {
            vis[n] = 1;
            q[tail++] = n;
          }
        }
      }
    }
    comps.push({ pixels, count: pixels.length, minLx, maxLx, minLy, maxLy });
  }
  const maxCount = Math.max(0, ...comps.map((c) => c.count));
  for (const c of comps) {
    if (c.count === maxCount) continue;
    if (mode === 'single' || (mode === 'tiny' && c.count < 18)) {
      for (const idx of c.pixels) {
        rgba[idx * 4] = 0;
        rgba[idx * 4 + 1] = 0;
        rgba[idx * 4 + 2] = 0;
        rgba[idx * 4 + 3] = 0;
      }
    }
  }
  return frame;
}

function resizeFrameRgba(frame, scale) {
  const newW = Math.max(2, Math.round(frame.bw * scale));
  const newH = Math.max(2, Math.round(frame.bh * scale));
  const resized = execFileSync(
    'convert',
    [
      '-size',
      `${frame.bw}x${frame.bh}`,
      '-depth',
      '8',
      'rgba:-',
      '-filter',
      'Lanczos',
      '-resize',
      `${newW}x${newH}!`,
      '-depth',
      '8',
      'rgba:-',
    ],
    { input: Buffer.from(frame.rgba), maxBuffer: 32 * 1024 * 1024 }
  );
  return { bw: newW, bh: newH, rgba: new Uint8ClampedArray(resized) };
}

function tightBoundsFromRgba(frame, alphaThresh = 24) {
  const { bw, bh, rgba } = frame;
  let minX = bw;
  let minY = bh;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (rgba[(y * bw + x) * 4 + 3] > alphaThresh) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return { ...frame, x1: 0, y1: 0, x2: bw - 1, y2: bh - 1, w: bw, h: bh };
  return { ...frame, x1: minX, y1: minY, x2: maxX, y2: maxY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function footBottomY(f) {
  const { bw, rgba, x1, y1, x2, y2 } = f;
  for (let y = y2; y >= y1; y--) {
    let opaque = 0;
    for (let x = x1; x <= x2; x++) {
      if (rgba[(y * bw + x) * 4 + 3] > 140) opaque++;
    }
    if (opaque >= 4) return y;
  }
  return y2;
}

// Compute horizontal body center anchored on torso/armor rather than extended fists, kicks, or beams
function bodyCenterX(f) {
  const { bw, rgba, x1, y1, x2, y2 } = f;
  const w = x2 - x1 + 1;
  const h = y2 - y1 + 1;
  const yStart = y1 + Math.floor(h * 0.14);
  const yEnd = y1 + Math.floor(h * 0.86);
  const colWeights = new Array(w).fill(0);
  for (let x = x1; x <= x2; x++) {
    let cw = 0;
    for (let y = yStart; y <= yEnd; y++) {
      const idx = (y * bw + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const a = rgba[idx + 3];
      if (a > 165) {
        const isWarmBody = r > 115 && r >= b + 20;
        const isDarkSuit = r < 70 && g < 85 && b < 135;
        cw += isWarmBody ? 3.0 : isDarkSuit ? 1.4 : 0.25;
      }
    }
    colWeights[x - x1] = cw;
  }
  const win = Math.min(44, w);
  let bestSum = -1;
  let bestStart = 0;
  let curSum = 0;
  for (let i = 0; i < w; i++) {
    curSum += colWeights[i];
    if (i >= win) curSum -= colWeights[i - win];
    if (i >= win - 1 && curSum > bestSum) {
      bestSum = curSum;
      bestStart = i - win + 1;
    }
  }
  let num = 0;
  let den = 0;
  for (let i = bestStart; i < Math.min(w, bestStart + win); i++) {
    num += (x1 + i) * colWeights[i];
    den += colWeights[i];
  }
  return den > 0 ? Math.round(num / den) : Math.round((x1 + x2) / 2);
}

// =========================================================================
// EXTRACT ALL POSES CLEANLY
// =========================================================================
const poseCache = {};

function registerPose(name, rawFrame, opts = {}) {
  const f = tightBoundsFromRgba(rawFrame, 24);
  let fy = footBottomY(f);
  // Keep airborne mid-stride run frame (run_f_1) aligned to sheet floor baseline so upper body doesn't dip 19px
  if (opts.sheetFootBaselineY !== undefined && f.sheetY1 !== undefined) {
    const currentSheetFoot = f.sheetY1 + fy;
    const lift = opts.sheetFootBaselineY - currentSheetFoot;
    if (lift > 6) {
      fy = fy + lift;
    }
  }
  const bcx = bodyCenterX(f);
  poseCache[name] = {
    ...f,
    footY: fy,
    bodyCenterX: bcx,
    leftReach: bcx - f.x1,
    rightReach: f.x2 - bcx,
  };
}

// --- Sheet 1 via Row-Level 2D Connected Components ---
const r1Comps = extractSheet1RowComponents(40, 206);
if (r1Comps.length !== 16) throw new Error(`Expected 16 comps in Sheet1 Row1, got ${r1Comps.length}`);
for (let i = 0; i < 4; i++) registerPose(`idle_${i}`, r1Comps[i]);
for (let i = 0; i < 6; i++) registerPose(`walk_f_${i}`, r1Comps[4 + i]);
for (let i = 0; i < 6; i++) registerPose(`walk_b_${i}`, r1Comps[10 + i]);

const r2Comps = extractSheet1RowComponents(215, 392, (x, y) => y <= 243 && x < 1280);
if (r2Comps.length !== 17) throw new Error(`Expected 17 comps in Sheet1 Row2, got ${r2Comps.length}`);
for (let i = 0; i < 7; i++) registerPose(`run_f_${i}`, r2Comps[i], { sheetFootBaselineY: 385 });
for (let i = 0; i < 5; i++) registerPose(`run_b_${i}`, r2Comps[7 + i]);
for (let i = 0; i < 5; i++) registerPose(`jump_${i}`, r2Comps[12 + i]);

const r3Comps = extractSheet1RowComponents(412, 557, (x, y) => y <= 430 && x < 1310);
if (r3Comps.length !== 16) throw new Error(`Expected 16 comps in Sheet1 Row3, got ${r3Comps.length}`);
for (let i = 0; i < 4; i++) registerPose(`jab_${i}`, r3Comps[i]);
for (let i = 0; i < 4; i++) registerPose(`hpunch_${i}`, r3Comps[4 + i]);
for (let i = 0; i < 4; i++) registerPose(`fkick_${i}`, r3Comps[8 + i]);
for (let i = 0; i < 4; i++) registerPose(`hkick_${i}`, r3Comps[12 + i]);

const r4Comps = extractSheet1RowComponents(586, 736, (x, y) => y <= 595 && x < 1418);
if (r4Comps.length !== 14) throw new Error(`Expected 14 comps in Sheet1 Row4, got ${r4Comps.length}`);
for (let i = 0; i < 4; i++) registerPose(`block_${i}`, r4Comps[i]);
for (let i = 0; i < 3; i++) registerPose(`lblock_${i}`, r4Comps[4 + i]);
for (let i = 0; i < 3; i++) registerPose(`crouch_${i}`, r4Comps[7 + i]);
for (let i = 0; i < 4; i++) registerPose(`victory_${i}`, r4Comps[10 + i]);

// --- Guard Sheet (scaled to 0.385x so height matches ~164px standing sprite) ---
const guardBoxes = [
  [80, 28, 388, 458],
  [442, 28, 745, 458],
  [806, 30, 1116, 458],
  [1168, 32, 1480, 458],
  [55, 538, 384, 966],
  [448, 544, 750, 962],
  [815, 540, 1121, 962],
  [1186, 534, 1492, 963],
];
guardBoxes.forEach((box, i) => {
  const raw = extractTransparentBox(guardBuf, box, { dropOrphans: 'tiny' });
  registerPose(`guard_${i}`, resizeFrameRgba(raw, 0.385));
});

// --- Sheet 2 (Specials) Character poses (shadow-free, white-unmatted, zero cropped hair/hands) ---
const SP_POSES = {
  sp1_0: { box: [14, 36, 112, 206] },
  sp1_1: { box: [117, 36, 212, 206] },
  sp1_2: { box: [215, 36, 312, 206] },
  sp1_3: { box: [313, 36, 400, 206] },
  sp1_4: { box: [408, 36, 512, 206] },
  sp1_5: { box: [515, 36, 619, 206] },
  sp1_6: {
    box: [622, 36, 762, 206],
    alphaTransform: (x, y, r, g, b, a) => (x > 744 ? Math.round(a * Math.max(0, 1 - (x - 744) / 18)) : a),
  },

  sp2_0: { box: [12, 248, 106, 420] },
  sp2_1: { box: [108, 248, 202, 420] },
  sp2_2: { box: [204, 248, 300, 420] },
  sp2_3: { box: [302, 248, 391, 420] },
  sp2_4: { box: [392, 248, 514, 420] },
  sp2_5: {
    box: [516, 248, 626, 420],
    alphaTransform: (x, y, r, g, b, a) => (x > 610 ? Math.round(a * Math.max(0, 1 - (x - 610) / 16)) : a),
  },
  sp2_6: {
    box: [620, 248, 730, 420],
    alphaTransform: (x, y, r, g, b, a) => (x < 635 ? Math.round(a * Math.max(0, (x - 620) / 15)) : a),
  },
  sp2_7: { box: [802, 248, 916, 420] },
  sp2_8: {
    box: [916, 248, 1118, 420],
    alphaTransform: (x, y, r, g, b, a) => (x > 1086 ? Math.round(a * Math.max(0, 1 - (x - 1086) / 32)) : a),
  },

  sp3_0: { box: [12, 462, 107, 638] },
  sp3_1: {
    box: [108, 462, 200, 638],
    exclude: (x, y) => x >= 198 && y >= 610,
  },
  sp3_2: {
    box: [199, 462, 348, 638],
    exclude: (x, y) => x <= 201 && y <= 595,
    alphaTransform: (x, y, r, g, b, a) => (x > 322 ? Math.round(a * Math.max(0, 1 - (x - 322) / 26)) : a),
  },

  // Strict row boundaries keep sp4_0/sp4_1 completely isolated from row below (y=828+)
  sp4_0: { box: [14, 678, 101, 815] },
  sp4_1: { box: [103, 678, 199, 815] },
  sp4_2: { box: [12, 827, 116, 994] },
  sp4_3: { box: [123, 827, 220, 994] },
  sp4_4: { box: [221, 827, 342, 994] },
  // Clean unobstructed recovery standing pose (replaces the badge-sliced half-body crop)
  sp4_end: { box: [14, 36, 112, 206] },
};

for (const [name, cfg] of Object.entries(SP_POSES)) {
  const raw = extractTransparentBox(specialsBuf, cfg.box, {
    exclude: cfg.exclude,
    alphaTransform: cfg.alphaTransform || null,
    dropOrphans: 'tiny',
    stripFloorShadow: true,
    unmatteWhite: true,
    isFx: false,
  });
  registerPose(name, raw);
}

// =========================================================================
// BUILD SEQUENCES WITH USER-REQUESTED NAMES & EXACT FPS
// =========================================================================
const SEQUENCES = {
  tesla_idle: { fps: 8, loop: true, alignMode: 'feet', frames: ['idle_0', 'idle_1', 'idle_2', 'idle_3'] },
  tesla_walk_forward: { fps: 12, loop: true, alignMode: 'feet', frames: ['walk_f_0', 'walk_f_1', 'walk_f_2', 'walk_f_3', 'walk_f_4', 'walk_f_5'] },
  tesla_walk_backward: { fps: 12, loop: true, alignMode: 'feet', frames: ['walk_b_0', 'walk_b_1', 'walk_b_2', 'walk_b_3', 'walk_b_4', 'walk_b_5'] },
  tesla_run_forward: { fps: 16, loop: true, alignMode: 'feet', frames: ['run_f_0', 'run_f_1', 'run_f_2', 'run_f_3', 'run_f_4', 'run_f_5', 'run_f_6'] },
  tesla_run_backward: { fps: 16, loop: true, alignMode: 'feet', frames: ['run_b_0', 'run_b_1', 'run_b_2', 'run_b_3', 'run_b_4'] },
  tesla_jump: { fps: 12, loop: false, alignMode: 'center', frames: ['jump_0', 'jump_1', 'jump_2', 'jump_3', 'jump_4'] },
  tesla_jab: { fps: 15, loop: false, alignMode: 'feet', frames: ['jab_0', 'jab_1', 'jab_2', 'jab_3'] },
  tesla_heavy_punch: { fps: 12, loop: false, alignMode: 'feet', frames: ['hpunch_0', 'hpunch_1', 'hpunch_2', 'hpunch_3'] },
  tesla_front_kick: { fps: 15, loop: false, alignMode: 'feet', frames: ['fkick_0', 'fkick_1', 'fkick_2', 'fkick_3'] },
  tesla_high_kick: { fps: 15, loop: false, alignMode: 'feet', frames: ['hkick_0', 'hkick_1', 'hkick_2', 'hkick_3'] },
  tesla_block: { fps: 10, loop: true, alignMode: 'feet', frames: ['block_0', 'block_1', 'block_2', 'block_3'] },
  tesla_low_block: { fps: 10, loop: true, alignMode: 'feet', frames: ['lblock_0', 'lblock_1', 'lblock_2'] },
  tesla_crouch: { fps: 10, loop: false, alignMode: 'feet', frames: ['crouch_0', 'crouch_1', 'crouch_2'] },
  tesla_standup: { fps: 12, loop: false, alignMode: 'feet', frames: ['crouch_2', 'crouch_1', 'idle_0'] },
  tesla_roll: { fps: 15, loop: true, alignMode: 'feet', frames: ['crouch_1', 'run_f_2', 'crouch_2'] },
  tesla_damage: { fps: 12, loop: false, alignMode: 'feet', frames: ['walk_b_0', 'run_b_2', 'block_2'] },
  tesla_knockdown: { fps: 10, loop: false, alignMode: 'feet', frames: ['run_b_3', 'crouch_1', 'crouch_2'] },
  tesla_getup: { fps: 12, loop: false, alignMode: 'feet', frames: ['crouch_2', 'crouch_0', 'idle_0'] },
  tesla_grab: { fps: 12, loop: false, alignMode: 'feet', frames: ['jab_1', 'jab_3'] },
  tesla_throw: { fps: 14, loop: false, alignMode: 'feet', frames: ['hpunch_1', 'hpunch_3'] },
  tesla_victory: { fps: 10, loop: false, alignMode: 'feet', frames: ['victory_0', 'victory_1', 'victory_2', 'victory_3'] },
  tesla_guard_gold: { fps: 10, loop: true, alignMode: 'feet', frames: ['guard_0', 'guard_1', 'guard_2', 'guard_3', 'guard_4', 'guard_5', 'guard_6', 'guard_7'] },

  // Special pose animations
  tesla_special1_charge: { fps: 15, loop: false, alignMode: 'feet', frames: ['sp1_0', 'sp1_1', 'sp1_2', 'sp1_3', 'sp1_4', 'sp1_5', 'sp1_6'] },
  tesla_special2_teleport: { fps: 18, loop: false, alignMode: 'feet', frames: ['sp2_0', 'sp2_1', 'sp2_2', 'sp2_3', 'sp2_4', 'sp2_5', 'sp2_6'] },
  tesla_special2_punch: { fps: 18, loop: false, alignMode: 'feet', frames: ['sp2_7', 'sp2_8'] },
  tesla_special3_charge: { fps: 15, loop: false, alignMode: 'feet', frames: ['sp3_0', 'sp3_1', 'sp3_2'] },
  tesla_special4_charge: { fps: 15, loop: false, alignMode: 'feet', frames: ['sp4_0', 'sp4_1', 'sp4_2', 'sp4_3', 'sp4_4'] },
  tesla_special4_end: { fps: 12, loop: false, alignMode: 'feet', frames: ['sp4_end'] },
};

function writeRgbaPng(rgba, width, height, outPath) {
  execFileSync(
    'convert',
    ['-size', `${width}x${height}`, '-depth', '8', 'rgba:-', outPath],
    { input: rgba, maxBuffer: 64 * 1024 * 1024 }
  );
}

const manifest = {
  sources: [SRC_PORTRAIT, SRC_SHEET1, SRC_GUARD, SRC_SPECIALS],
  portrait: '/assets/tesla/portrait.png',
  sequences: {},
  fx: {},
};

const previewRows = [];

for (const [seqName, seq] of Object.entries(SEQUENCES)) {
  const frames = seq.frames.map((pName) => poseCache[pName]);
  const maxLeftReach = Math.max(...frames.map((f) => f.leftReach)) + 4;
  const maxRightReach = Math.max(...frames.map((f) => f.rightReach)) + 4;
  const frameW = Math.ceil((maxLeftReach + maxRightReach) / 2) * 2;
  const anchorX = maxLeftReach;

  const maxAboveFoot = Math.max(...frames.map((f) => f.footY - f.y1));
  const maxBelowFoot = Math.max(...frames.map((f) => f.y2 - f.footY));
  const frameH = Math.ceil((maxAboveFoot + Math.max(0, maxBelowFoot) + 6) / 2) * 2;
  const anchorY = frameH - 3 - Math.max(0, maxBelowFoot);

  const stripW = frameW * frames.length;
  const stripH = frameH;
  const out = Buffer.alloc(stripW * stripH * 4, 0);

  frames.forEach((f, idx) => {
    const destXStart = idx * frameW + (anchorX - f.leftReach);
    const destYStart =
      seq.alignMode === 'center'
        ? Math.floor((frameH - f.h) / 2)
        : anchorY - (f.footY - f.y1);

    for (let sy = f.y1; sy <= f.y2; sy++) {
      const dy = destYStart + (sy - f.y1);
      if (dy < 0 || dy >= stripH) continue;
      for (let sx = f.x1; sx <= f.x2; sx++) {
        const dx = destXStart + (sx - f.x1);
        if (dx < idx * frameW || dx >= (idx + 1) * frameW) continue;
        const si = (sy * f.bw + sx) * 4;
        const a = f.rgba[si + 3];
        if (a <= 14) continue;
        const di = (dy * stripW + dx) * 4;
        out[di] = f.rgba[si];
        out[di + 1] = f.rgba[si + 1];
        out[di + 2] = f.rgba[si + 2];
        out[di + 3] = a;
      }
    }
  });

  const outFile = `${seqName}.png`;
  writeRgbaPng(out, stripW, stripH, path.join(ANIM_DIR, outFile));
  manifest.sequences[seqName] = {
    file: `/assets/tesla/animations/${outFile}`,
    frameWidth: frameW,
    frameHeight: stripH,
    frameCount: frames.length,
    fps: seq.fps,
    loop: seq.loop,
    anchorX,
    anchorY,
  };

  previewRows.push({ name: seqName, w: stripW, h: stripH, buf: out });
}

// =========================================================================
// CLEAN FX HELPERS (NO DUMMY SILHOUETTES, NO WHITE CHALK HALOS, NO HARD CUTS)
// =========================================================================
function isDummyOrNavyShadow(r, g, b) {
  const maxc = Math.max(r, g, b);
  const sat = maxc - Math.min(r, g, b);
  if (r < 95 && g < 135 && b < 225) return true;
  if (maxc < 185 && sat < 45 && b >= r) return true;
  return false;
}

// Remove connected dark-navy dummy silhouette inside a box + dilate by `dilateR`
// while preserving warm orange/yellow electric shock sparks.
function stripDummySilhouette(frame, opts = {}) {
  const { bw, bh, rgba } = frame;
  const {
    innerX1 = 0,
    innerX2 = bw - 1,
    innerY1 = 0,
    innerY2 = bh - 1,
    dilateR = 7,
    preserveWarmZaps = true,
  } = opts;
  const total = bw * bh;
  const darkCore = new Uint8Array(total);
  const warmZap = new Uint8Array(total);

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const idx = y * bw + x;
      const i4 = idx * 4;
      const r = rgba[i4];
      const g = rgba[i4 + 1];
      const b = rgba[i4 + 2];
      const a = rgba[i4 + 3];
      if (a <= 14) continue;
      if (preserveWarmZaps && r > 155 && r - b >= 24 && r >= g) {
        warmZap[idx] = 1;
      }
      if (x >= innerX1 && x <= innerX2 && y >= innerY1 && y <= innerY2) {
        if (r < 72 && g < 110 && b < 175) {
          darkCore[idx] = 1;
        }
      }
    }
  }

  // Keep only dark components >= 120px (actual dummy body, not thin anti-aliased blue edge specks)
  const vis = new Uint8Array(total);
  const q = new Int32Array(total);
  const dummyMask = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (!darkCore[i] || vis[i]) continue;
    let h = 0;
    let t = 0;
    vis[i] = 1;
    q[t++] = i;
    const pixels = [];
    while (h < t) {
      const cur = q[h++];
      pixels.push(cur);
      const cx = cur % bw;
      const cy = (cur - cx) / bw;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
          const n = ny * bw + nx;
          if (darkCore[n] && !vis[n]) {
            vis[n] = 1;
            q[t++] = n;
          }
        }
      }
    }
    if (pixels.length >= 120) {
      for (const p of pixels) dummyMask[p] = 1;
    }
  }

  // Expand warmZap slightly so bright yellow-white cores of orange sparks stay intact
  const protectedWarm = new Uint8Array(total);
  if (preserveWarmZaps) {
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const idx = y * bw + x;
        if (!warmZap[idx]) continue;
        for (let dy = -3; dy <= 3; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
            const n = ny * bw + nx;
            const ni = n * 4;
            const r = rgba[ni];
            const g = rgba[ni + 1];
            const b = rgba[ni + 2];
            if (r > 165 && g > 110 && r >= b) {
              protectedWarm[n] = 1;
            }
          }
        }
      }
    }
  }

  // Dilate dummyMask by dilateR to wipe out the dummy's dark-blue/white outline rim
  // (plus clear any deep-blue dummy aura r<55 && g<135 && b>145 within dilateR+4 inside inner zone)
  const auraR = dilateR + 4;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const idx = y * bw + x;
      if (protectedWarm[idx]) continue;
      let minDistSq = 999999;
      for (let dy = -auraR; dy <= auraR; dy++) {
        for (let dx = -auraR; dx <= auraR; dx++) {
          const d2 = dx * dx + dy * dy;
          if (d2 > auraR * auraR || d2 >= minDistSq) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < bw && ny < bh && dummyMask[ny * bw + nx]) {
            minDistSq = d2;
          }
        }
      }
      const i4 = idx * 4;
      if (minDistSq <= dilateR * dilateR) {
        rgba[i4] = 0;
        rgba[i4 + 1] = 0;
        rgba[i4 + 2] = 0;
        rgba[i4 + 3] = 0;
      } else if (minDistSq <= auraR * auraR && x >= innerX1 && x <= innerX2 && y >= innerY1 && y <= innerY2) {
        const r = rgba[i4];
        const g = rgba[i4 + 1];
        const b = rgba[i4 + 2];
        // Wipe remaining deep-blue silhouette aura edge inside cage/impact without touching bright cyan cage bars
        if (r < 65 && g < 145 && b > 120) {
          rgba[i4] = 0;
          rgba[i4 + 1] = 0;
          rgba[i4 + 2] = 0;
          rgba[i4 + 3] = 0;
        }
      }
    }
  }
  return frame;
}

const FX_SPECS = {
  // SP1: 4-frame electric ball projectile strip (each orb isolated cleanly with intact white-hot cores)
  tesla_special1_projectile: {
    fps: 15,
    boxes: [
      [764, 50, 855, 198],
      [856, 50, 970, 198],
      [971, 50, 1094, 198],
      [1095, 42, 1246, 204],
    ],
    dropOrphans: false,
    alphaTransform: (x, y, r, g, b, a) => {
      let fade = 1;
      if (x < 774) fade *= Math.max(0, (x - 764) / 10);
      if (x > 1232) fade *= Math.max(0, (1246 - x) / 14);
      return Math.round(a * fade);
    },
  },
  // SP1: Pure electric starburst impact (dummy & flat disc completely cleared, crisp multi-spike plasma starburst)
  tesla_special1_impact: {
    fps: 15,
    boxes: [[1248, 38, 1442, 204]],
    dropOrphans: false,
    alphaTransform: (x, y, r, g, b, a) => {
      // Fade out inner flat pale disc/dummy zone (radius < 62px around dummy center 1352, 126)
      // while preserving outer radiating lightning arcs
      const dInner = Math.hypot((x - 1352) / 58, (y - 126) / 60);
      if (dInner < 0.84) return 0;
      let fade = dInner < 1.05 ? Math.max(0, (dInner - 0.84) / 0.21) : 1;
      if (x < 1262) fade *= Math.max(0, (x - 1248) / 14);
      if (x > 1424) fade *= Math.max(0, (1442 - x) / 18);
      if (y < 50) fade *= Math.max(0, (y - 38) / 12);
      if (y > 192) fade *= Math.max(0, (204 - y) / 12);
      return Math.round(a * fade);
    },
    postProcess: (frame) => {
      const cx = frame.bw * 0.52;
      const cy = frame.bh * 0.52;
      for (let ly = 0; ly < frame.bh; ly++) {
        for (let lx = 0; lx < frame.bw; lx++) {
          const rx = lx - cx;
          const ry = ly - cy;
          const d = Math.hypot(rx / 76, ry / 74);
          if (d >= 1) continue;
          const angle = Math.atan2(ry, rx);
          const spike =
            Math.pow(Math.abs(Math.cos(angle * 4)), 3.2) * 0.65 +
            Math.pow(Math.abs(Math.sin(angle * 7 + 0.35)), 4.0) * 0.55;
          const ring = Math.exp(-Math.pow((d - 0.42) / 0.08, 2)) * 0.55;
          const radial = Math.max(0, 1 - d) * (0.42 + 0.78 * spike) + ring;
          const glow = Math.min(1, Math.pow(radial, 1.15));
          const i = (ly * frame.bw + lx) * 4;
          const addA = Math.round(glow * 250);
          const oldA = frame.rgba[i + 3];
          if (addA <= 6 && oldA <= 6) continue;
          const na = Math.min(255, Math.max(oldA, addA));
          const core = Math.max(0, 1 - d * 2.1) + spike * 0.25;
          const cr = Math.min(255, Math.round(65 + 190 * Math.min(1, core)));
          const cg = Math.min(255, Math.round(205 + 50 * Math.min(1, core)));
          const cb = 255;
          if (oldA > 45) {
            frame.rgba[i] = Math.max(frame.rgba[i], cr);
            frame.rgba[i + 1] = Math.max(frame.rgba[i + 1], cg);
            frame.rgba[i + 2] = Math.max(frame.rgba[i + 2], cb);
          } else {
            frame.rgba[i] = cr;
            frame.rgba[i + 1] = cg;
            frame.rgba[i + 2] = cb;
          }
          frame.rgba[i + 3] = na;
        }
      }
    },
  },
  // SP2: Electric punch shockwave burst (feathered, dummy-free, floor-shadow-free)
  tesla_special2_knockback: {
    fps: 18,
    boxes: [[1088, 248, 1345, 417]],
    dropOrphans: false,
    alphaTransform: (x, y, r, g, b, a) => {
      if (x >= 1270 && isDummyOrNavyShadow(r, g, b)) return 0;
      if (r < 45 && g < 80 && b < 170) return 0;
      let fade = 1;
      if (x < 1108) fade *= Math.max(0, (x - 1088) / 20);
      if (x > 1315) fade *= Math.max(0, (1345 - x) / 30);
      if (y < 264) fade *= Math.max(0, (y - 248) / 16);
      if (y > 403) fade *= Math.max(0, (417 - y) / 14);
      return Math.round(a * fade);
    },
  },
  // SP3: Continuous electric beam (full upper/lower lightning branches centered on beam core y=546)
  tesla_special3_beam: {
    fps: 15,
    boxes: [[332, 462, 978, 630]],
    dropOrphans: false,
    alphaTransform: (x, y, r, g, b, a) => {
      let fade = 1;
      if (y < 474) fade *= Math.max(0, (y - 462) / 12);
      if (y > 618) fade *= Math.max(0, (630 - y) / 12);
      if (x < 344) fade *= Math.max(0, (x - 332) / 12);
      if (x > 966) fade *= Math.max(0, (978 - x) / 12);
      return Math.round(a * fade);
    },
  },
  // SP3: Crisp electric deflection starburst flare
  tesla_special3_reflection: {
    fps: 15,
    boxes: [[282, 504, 366, 588]],
    dropOrphans: false,
    alphaTransform: (x, y, r, g, b, a) => {
      const d = Math.hypot((x - 324) / 40, (y - 546) / 40);
      if (d >= 1) return 0;
      return Math.round(a * Math.pow(1 - d, 0.8));
    },
    postProcess: (frame) => {
      const cx = frame.bw * 0.5;
      const cy = frame.bh * 0.5;
      for (let ly = 0; ly < frame.bh; ly++) {
        for (let lx = 0; lx < frame.bw; lx++) {
          const rx = lx - cx;
          const ry = ly - cy;
          const d = Math.hypot(rx / 36, ry / 36);
          if (d >= 1) continue;
          const angle = Math.atan2(ry, rx);
          const spike = Math.pow(Math.abs(Math.cos(angle * 4)), 4.0) * 0.65 + Math.pow(Math.abs(Math.sin(angle * 4)), 5.0) * 0.45;
          const glow = Math.min(1, Math.max(0, 1 - d) * (0.35 + spike));
          const i = (ly * frame.bw + lx) * 4;
          const addA = Math.round(glow * 240);
          const oldA = frame.rgba[i + 3];
          if (addA <= 8 && oldA <= 8) continue;
          const core = Math.max(0, 1 - d * 2.0);
          frame.rgba[i] = Math.max(frame.rgba[i], Math.min(255, Math.round(80 + 175 * core)));
          frame.rgba[i + 1] = Math.max(frame.rgba[i + 1], Math.min(255, Math.round(215 + 40 * core)));
          frame.rgba[i + 2] = 255;
          frame.rgba[i + 3] = Math.min(255, Math.max(oldA, addA));
        }
      }
    },
  },
  // SP4: 5-frame hollow electric cage (100% dummy-free interior + intact top/bottom arcs + crisp warm zap sparks)
  tesla_special4_cage: {
    fps: 15,
    boxes: [
      [344, 828, 578, 994],
      [580, 828, 754, 994],
      [760, 828, 972, 994],
      [973, 828, 1189, 994],
      [1190, 828, 1371, 994],
    ],
    dropOrphans: false,
    alphaTransform: (x, y, r, g, b, a) => {
      let edgeFade = 1;
      if (y < 836) edgeFade *= Math.max(0, (y - 828) / 8);
      if (y > 986) edgeFade *= Math.max(0, (994 - y) / 8);
      return Math.round(a * edgeFade);
    },
    postProcess: (frame) => {
      // Remove dark dummy silhouette AND its entire royal-blue outline inside the cage interior
      stripDummySilhouette(frame, {
        innerX1: Math.round(frame.bw * 0.23),
        innerX2: Math.round(frame.bw * 0.77),
        innerY1: 30,
        innerY2: frame.bh - 12,
        dilateR: 11,
        preserveWarmZaps: true,
      });
    },
  },
  // SP4: Crisp golden-orange electric shock spark with white-hot core (no dummy pixels)
  tesla_special4_electric_damage: {
    fps: 15,
    boxes: [[1064, 922, 1112, 970]],
    dropOrphans: false,
    alphaTransform: (x, y, r, g, b, a) => {
      const isWarm = r > 140 && r > b + 16;
      const isBrightCore = r > 205 && g > 165 && r >= b + 6;
      if (!isWarm && !isBrightCore) return 0;
      const d = Math.hypot((x - 1088) / 22, (y - 946) / 22);
      if (d >= 1) return 0;
      return Math.round(a * Math.max(0, 1 - d * 0.2));
    },
    postProcess: (frame) => {
      const cx = frame.bw * 0.5;
      const cy = frame.bh * 0.5;
      for (let ly = 0; ly < frame.bh; ly++) {
        for (let lx = 0; lx < frame.bw; lx++) {
          const rx = lx - cx;
          const ry = ly - cy;
          const d = Math.hypot(rx / 22, ry / 22);
          if (d >= 1) continue;
          const angle = Math.atan2(ry, rx);
          const spike = Math.pow(Math.abs(Math.cos(angle * 3 + 0.4)), 4.0) * 0.7 + Math.pow(Math.abs(Math.sin(angle * 5)), 5.0) * 0.5;
          const glow = Math.min(1, Math.max(0, 1 - d) * (0.45 + spike));
          const i = (ly * frame.bw + lx) * 4;
          const addA = Math.round(glow * 245);
          const oldA = frame.rgba[i + 3];
          if (addA <= 10 && oldA <= 10) continue;
          const core = Math.max(0, 1 - d * 2.0);
          frame.rgba[i] = 255;
          frame.rgba[i + 1] = Math.max(frame.rgba[i + 1], Math.min(255, Math.round(165 + 90 * core)));
          frame.rgba[i + 2] = Math.max(frame.rgba[i + 2], Math.min(255, Math.round(40 + 195 * core)));
          frame.rgba[i + 3] = Math.min(255, Math.max(oldA, addA));
        }
      }
    },
  },
};

const fxPreview = [];
for (const [fxName, spec] of Object.entries(FX_SPECS)) {
  const frames = spec.boxes.map((b) => {
    const raw = extractTransparentBox(specialsBuf, b, {
      exclude: spec.exclude || null,
      alphaTransform: spec.alphaTransform || null,
      dropOrphans: spec.dropOrphans ?? false,
      stripFloorShadow: true,
      unmatteWhite: true,
      isFx: true,
    });
    if (spec.postProcess) spec.postProcess(raw);
    return tightBoundsFromRgba(raw, 20);
  });
  const maxW = Math.max(...frames.map((f) => f.w));
  const maxH = Math.max(...frames.map((f) => f.h));
  const frameW = Math.ceil((maxW + 4) / 2) * 2;
  const frameH = Math.ceil((maxH + 4) / 2) * 2;
  const stripW = frameW * frames.length;
  const out = Buffer.alloc(stripW * frameH * 4, 0);

  frames.forEach((f, idx) => {
    const destX = idx * frameW + Math.floor((frameW - f.w) / 2);
    const destY = Math.floor((frameH - f.h) / 2);
    for (let sy = f.y1; sy <= f.y2; sy++) {
      for (let sx = f.x1; sx <= f.x2; sx++) {
        const si = (sy * f.bw + sx) * 4;
        const a = f.rgba[si + 3];
        if (a <= 14) continue;
        const dx = destX + (sx - f.x1);
        const dy = destY + (sy - f.y1);
        const di = (dy * stripW + dx) * 4;
        out[di] = f.rgba[si];
        out[di + 1] = f.rgba[si + 1];
        out[di + 2] = f.rgba[si + 2];
        out[di + 3] = a;
      }
    }
  });

  const outFile = `${fxName}.png`;
  writeRgbaPng(out, stripW, frameH, path.join(FX_DIR, outFile));
  manifest.fx[fxName] = {
    file: `/assets/tesla/fx/${outFile}`,
    frameWidth: frameW,
    frameHeight: frameH,
    frameCount: frames.length,
    fps: spec.fps,
  };
  fxPreview.push({ name: fxName, w: stripW, h: frameH, buf: out });
}

// Extract Portrait (`images__1__6246efc3.jpg` -> 240x240 square PNG)
execFileSync('convert', [
  SRC_PORTRAIT,
  '-resize',
  '240x240^',
  '-gravity',
  'center',
  '-extent',
  '240x240',
  path.join(OUT_DIR, 'portrait.png'),
]);

fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));

// Write visual contact sheets in .playwright-cli/
const sheetW = Math.max(960, ...previewRows.map((r) => r.w + 20));
const sheetH = previewRows.reduce((acc, r) => acc + r.h + 10, 20);
const sheet = Buffer.alloc(sheetW * sheetH * 4, 0);
for (let y = 0; y < sheetH; y++) {
  for (let x = 0; x < sheetW; x++) {
    const checker = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0 ? 28 : 42;
    const i = (y * sheetW + x) * 4;
    sheet[i] = checker;
    sheet[i + 1] = checker + 4;
    sheet[i + 2] = checker + 14;
    sheet[i + 3] = 255;
  }
}
let curY = 10;
for (const row of previewRows) {
  for (let y = 0; y < row.h; y++) {
    for (let x = 0; x < Math.min(row.w, sheetW - 20); x++) {
      const si = (y * row.w + x) * 4;
      const a = row.buf[si + 3] / 255;
      if (a <= 0) continue;
      const di = ((curY + y) * sheetW + (10 + x)) * 4;
      sheet[di] = Math.round(row.buf[si] * a + sheet[di] * (1 - a));
      sheet[di + 1] = Math.round(row.buf[si + 1] * a + sheet[di + 1] * (1 - a));
      sheet[di + 2] = Math.round(row.buf[si + 2] * a + sheet[di + 2] * (1 - a));
    }
  }
  curY += row.h + 10;
}
fs.mkdirSync('.playwright-cli', { recursive: true });
writeRgbaPng(sheet, sheetW, sheetH, '.playwright-cli/tesla_anims_check.png');

const fxW = Math.max(960, ...fxPreview.map((r) => r.w + 20));
const fxH = fxPreview.reduce((acc, r) => acc + r.h + 12, 20);
const fxSheet = Buffer.alloc(fxW * fxH * 4, 0);
for (let y = 0; y < fxH; y++) {
  for (let x = 0; x < fxW; x++) {
    const checker = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0 ? 28 : 42;
    const i = (y * fxW + x) * 4;
    fxSheet[i] = checker;
    fxSheet[i + 1] = checker + 4;
    fxSheet[i + 2] = checker + 14;
    fxSheet[i + 3] = 255;
  }
}
let fxY = 10;
for (const fx of fxPreview) {
  for (let y = 0; y < fx.h; y++) {
    for (let x = 0; x < Math.min(fx.w, fxW - 20); x++) {
      const si = (y * fx.w + x) * 4;
      const a = fx.buf[si + 3] / 255;
      if (a <= 0) continue;
      const di = ((fxY + y) * fxW + (10 + x)) * 4;
      fxSheet[di] = Math.round(fx.buf[si] * a + fxSheet[di] * (1 - a));
      fxSheet[di + 1] = Math.round(fx.buf[si + 1] * a + fxSheet[di + 1] * (1 - a));
      fxSheet[di + 2] = Math.round(fx.buf[si + 2] * a + fxSheet[di + 2] * (1 - a));
    }
  }
  fxY += fx.h + 12;
}
writeRgbaPng(fxSheet, fxW, fxH, '.playwright-cli/tesla_fx_check.png');

console.log(
  'Extracted Tesla:',
  Object.keys(SEQUENCES).length,
  'sequences,',
  Object.keys(FX_SPECS).length,
  'FX strips, and portrait.png'
);
