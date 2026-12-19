/* ------------------------------------------------------------------
   程序化粒子：确定性模拟 + Canvas2D 序列帧渲染
   同一 seed / 参数下，帧序列、图集、参数清单完全一致。
------------------------------------------------------------------ */
import { FX_META, SHAPE_LABEL } from '../data/copy.js';

const TAU = Math.PI * 2;

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/* ------------------------------ 颜色 ------------------------------ */
export function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16)
  ];
}

export function rgbToHex(rgb) {
  return '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const hue = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
}

/** 按物品材质做色相偏移，偏移量 0 时原样返回 */
export function shiftHue(hex, deg) {
  if (!deg) return hex;
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  return rgbToHex(hslToRgb((h + deg / 360 + 1) % 1, s, l));
}

export function mixColor(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex(ca.map((v, i) => v + (cb[i] - v) * t));
}

/* ------------------------------ 曲线采样 ------------------------------ */
export function sampleCurve(points, t) {
  if (!points || !points.length) return 0;
  const x = Math.max(0, Math.min(1, t));
  if (x <= points[0].t) return points[0].v;
  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 1];
    const p1 = points[i];
    if (x <= p1.t) {
      const span = p1.t - p0.t || 1;
      const k = (x - p0.t) / span;
      return p0.v + (p1.v - p0.v) * k;
    }
  }
  return points[points.length - 1].v;
}

export function sampleGradient(stops, t) {
  if (!stops || !stops.length) return '#ffffff';
  const x = Math.max(0, Math.min(1, t));
  if (x <= stops[0].t) return stops[0].color;
  for (let i = 1; i < stops.length; i++) {
    const s0 = stops[i - 1];
    const s1 = stops[i];
    if (x <= s1.t) {
      const span = s1.t - s0.t || 1;
      return mixColor(s0.color, s1.color, (x - s0.t) / span);
    }
  }
  return stops[stops.length - 1].color;
}

export function gradientCss(stops) {
  return 'linear-gradient(90deg,' + stops.map((s) => `${s.color} ${Math.round(s.t * 100)}%`).join(',') + ')';
}

/* ------------------------------ 规划 ------------------------------ */
/** 参数 + 规格 → 发射规划（含确定性粒子表） */
export function buildPlan(spec, rng) {
  const meta = FX_META[spec.type] || FX_META.fire;
  const shape = spec.shape && spec.shape !== 'auto' ? spec.shape : meta.shape;
  const count = Math.max(40, Math.min(320, Math.round(spec.count)));
  const duration = spec.budget.duration;
  const lifetime = Math.max(0.2, Math.min(duration * 0.98, spec.lifetime * meta.lifeScale));
  const tint = spec.upstream?.tintShiftDeg || 0;
  const colorGradient = meta.colors.map((c, i) => ({
    t: Number((i / (meta.colors.length - 1)).toFixed(3)),
    color: shiftHue(c, tint)
  }));

  const particles = [];
  for (let i = 0; i < count; i++) {
    const birth = Math.max(0, Math.min(duration * 0.999, ((i + rng.range(-0.42, 0.42)) / count) * duration));
    let rad;
    if (spec.type === 'impact') rad = rng.range(0, TAU);
    else if (spec.type === 'rain') rad = Math.PI / 2 + rng.range(-0.05, 0.05);
    else rad = -Math.PI / 2 + rng.range(-1, 1) * (meta.spreadDeg * Math.PI / 360);
    particles.push({
      i,
      birth,
      life: Math.max(0.16, Math.min(duration * 0.98, lifetime * rng.range(0.62, 1.14))),
      rad,
      speedK: rng.range(0.62, 1.38),
      sizeK: rng.range(0.68, 1.28),
      seedA: rng.range(0, TAU),
      seedB: rng.range(0, TAU),
      // 雨滴横向分布与下落相位
      x0: rng.range(-0.06, 1.06),
      phase: rng.range(0, 1.3),
      fallK: rng.range(0.82, 1.24),
      spark: spec.type === 'impact' && i % 4 === 1,
      ember: spec.type === 'fire' && i % 9 === 0,
      splash: spec.type === 'rain' && i % 3 === 0
    });
  }

  return {
    type: spec.type,
    shape,
    shapeLabel: SHAPE_LABEL[shape] || shape,
    count,
    lifetime,
    duration,
    fps: spec.budget.fps,
    frames: spec.budget.frames,
    loop: spec.loop,
    speed: meta.speed,
    gravity: meta.gravity,
    drag: meta.drag,
    turbulence: meta.turbulence,
    spreadDeg: meta.spreadDeg,
    sizeMax: meta.sizeMax,
    sizeCurve: meta.sizeCurve,
    alphaCurve: meta.alphaCurve,
    colorGradient,
    blend: meta.blend,
    softness: meta.softness,
    anchor: { x: spec.anchor.x, y: spec.anchor.y },
    sizeScale: spec.upstream?.sizeScale || 1,
    // 粒子越多叠加越亮，这里按数量反向补偿，保证不同密度下亮度一致
    alphaScale: Math.min(1.15, Math.max(0.5, 140 / count)),
    particles
  };
}

/* ------------------------------ 单粒子状态 ------------------------------ */
function ageAt(plan, p, t) {
  if (plan.loop) {
    const age = (t - p.birth + plan.duration) % plan.duration;
    return age < p.life ? age : -1;
  }
  const age = t - p.birth;
  return age >= 0 && age < p.life ? age : -1;
}

export function particleState(plan, p, t) {
  // 雨水用相位循环铺满整屏，避免出生 / 消亡集中在顶部造成空帧
  if (plan.type === 'rain') {
    const span = 1.3;
    const y = ((p.phase + (t / plan.duration) * span) % span) - 0.1;
    let x = p.x0 - 0.16 * (y + 0.1);
    x = ((x % 1.1) + 1.1) % 1.1 - 0.05;
    const u = Math.max(0, Math.min(1, (y + 0.1) / 1.1));
    const fade = y < 0.04 ? (y + 0.1) / 0.14 : y > 0.9 ? Math.max(0, 1 - (y - 0.9) / 0.15) : 1;
    return {
      p, u, x, y, age: u * p.life,
      size: plan.sizeMax * p.sizeK * sampleCurve(plan.sizeCurve, u) * plan.sizeScale,
      alpha: 0.62 * fade,
      color: sampleGradient(plan.colorGradient, u)
    };
  }
  const age = ageAt(plan, p, t);
  if (age < 0) return null;
  const u = Math.max(0, Math.min(1, age / p.life));
  const pos = positionAt(plan, p, u);
  const alpha = Math.max(0, Math.min(1, sampleCurve(plan.alphaCurve, u)))
    * (plan.blend === 'add' ? 1 : 0.92) * (plan.alphaScale || 1);
  const color = sampleGradient(plan.colorGradient, u);
  return { p, u, x: pos.x, y: pos.y, size: pos.size, alpha, color, age };
}

function positionAt(plan, p, u) {
  const anchor = plan.anchor;
  const scale = plan.sizeScale;
  if (plan.type === 'impact') {
    const ease = 1 - Math.pow(1 - u, 2.6);
    const r = plan.speed * p.speedK * ease * 0.5;
    return {
      x: anchor.x + Math.cos(p.rad) * r,
      y: anchor.y + Math.sin(p.rad) * r * 0.72 + plan.gravity * 0.5 * u * u,
      size: plan.sizeMax * p.sizeK * sampleCurve(plan.sizeCurve, u) * scale
    };
  }
  // 火焰 / 烟雾：沿锥形或球形向上，带湍流扰动
  const rise = plan.speed * p.speedK * Math.pow(u, 0.62) * 0.6;
  const sway = plan.turbulence * (Math.sin(p.seedA + u * 7.4) + 0.5 * Math.sin(p.seedB + u * 13.1)) * u;
  const sphere = plan.shape === 'sphere';
  const lateral = Math.cos(p.rad) * Math.abs(Math.sin(p.seedA)) * (sphere ? 0.44 : 0.3) * Math.pow(u, sphere ? 0.7 : 0.95) * (sphere ? 1.2 : 1)
    + sway * 0.5 + (p.x0 - 0.5) * (sphere ? 0.16 : 0.09) * Math.pow(u, 0.9);
  return {
    x: anchor.x + lateral,
    y: anchor.y - rise + sway * 0.16,
    size: plan.sizeMax * p.sizeK * sampleCurve(plan.sizeCurve, u) * scale
  };
}

export function statesAt(plan, t) {
  const out = [];
  plan.particles.forEach((p) => {
    const st = particleState(plan, p, t);
    if (st) out.push(st);
  });
  return out;
}

/* ------------------------------ 精灵缓存 ------------------------------ */
const spriteCache = new Map();

function sprite(hex, soft = 1) {
  const key = hex + '|' + soft;
  const cached = spriteCache.get(key);
  if (cached) return cached;
  const size = 96;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const [r, g, b] = hexToRgb(hex);
  const grd = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  const mid = soft > 1 ? 0.32 : 0.5;
  const tail = soft > 1 ? 0.12 : 0.18;
  grd.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grd.addColorStop(0.35, `rgba(${r},${g},${b},${mid})`);
  grd.addColorStop(0.7, `rgba(${r},${g},${b},${tail})`);
  grd.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, size, size);
  spriteCache.set(key, c);
  return c;
}

/* ------------------------------ 背景 ------------------------------ */
function paintBackground(ctx, W, H, bg) {
  if (bg === 'paper') {
    const g = ctx.createLinearGradient(0, 0, W * 0.2, H);
    g.addColorStop(0, '#f7f0e1');
    g.addColorStop(0.55, '#e9ddc8');
    g.addColorStop(1, '#dccfb5');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const rg = ctx.createRadialGradient(W * 0.5, H * 0.45, W * 0.04, W * 0.5, H * 0.5, W * 0.62);
    rg.addColorStop(0, 'rgba(255,251,240,0.5)');
    rg.addColorStop(1, 'rgba(120,100,70,0.1)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2a2318');
  g.addColorStop(0.55, '#1a1510');
  g.addColorStop(1, '#100d09');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const rg = ctx.createRadialGradient(W * 0.5, H * 0.4, W * 0.03, W * 0.5, H * 0.5, W * 0.6);
  rg.addColorStop(0, 'rgba(120,100,72,0.18)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);
}

/* ------------------------------ 渲染单帧 ------------------------------ */
/** 只铺背景（未生成 / 切档时的占位绘制） */
export function paintStage(canvas, bg) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (bg === 'paper' || bg === 'dark') paintBackground(ctx, canvas.width, canvas.height, bg);
}

/**
 * @param {HTMLCanvasElement} canvas 目标画布
 * @param {object} plan buildPlan 的结果
 * @param {number} t 时间（秒）
 * @param {{bg?: 'paper'|'dark'|null}} opts 背景；null 时输出透明图集
 */
export function drawFrame(canvas, plan, t, opts = {}) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const bg = opts.bg || null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (bg) paintBackground(ctx, W, H, bg);

  const unit = Math.min(W, H);
  const states = statesAt(plan, t);
  const u0 = Math.max(0, Math.min(1, t / plan.duration));

  // 地面接触光：火焰 / 烟雾 / 冲击
  if (bg && plan.type !== 'rain') {
    const ax = plan.anchor.x * W;
    const ay = plan.anchor.y * H;
    const rad = unit * (plan.type === 'smoke' ? 0.2 : 0.15);
    const g = ctx.createRadialGradient(ax, ay, 0, ax, ay, rad);
    const base = plan.colorGradient[1]?.color || '#ffcf6a';
    const [r, gg, b] = hexToRgb(base);
    g.addColorStop(0, `rgba(${r},${gg},${b},${plan.type === 'smoke' ? 0.14 : 0.3})`);
    g.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    ctx.fillStyle = g;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.scale(1, 0.38);
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // 叠加混合在浅色纸面上会整体过曝：先铺一层柔和暗底，让亮色粒子重新获得对比
  if (bg === 'paper' && plan.blend === 'add') {
    const cx = plan.anchor.x * W;
    const cy = (plan.anchor.y - 0.16) * H;
    const rad = unit * 0.62;
    const plate = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    plate.addColorStop(0, 'rgba(30, 23, 16, 0.32)');
    plate.addColorStop(0.55, 'rgba(30, 23, 16, 0.18)');
    plate.addColorStop(1, 'rgba(30, 23, 16, 0)');
    ctx.fillStyle = plate;
    ctx.fillRect(0, 0, W, H);
  }

  // 透明图集（bg = null）与深色预览保持模板设定的混合方式
  const blendMode = plan.blend === 'add' ? 'lighter' : 'source-over';

  // 冲击波环
  if (plan.type === 'impact') {
    const rings = [
      { k: 0.62, w: 0.018, a: 0.55 },
      { k: 0.98, w: 0.01, a: 0.3 }
    ];
    rings.forEach((ring) => {
      const p = Math.min(1, u0 / 0.55);
      if (p <= 0) return;
      const r = unit * plan.speed * ring.k * p * 0.52;
      ctx.save();
      ctx.globalCompositeOperation = blendMode;
      ctx.strokeStyle = plan.colorGradient[1].color;
      ctx.globalAlpha = ring.a * (1 - p) * (1 - p);
      ctx.lineWidth = Math.max(1, unit * ring.w * (1 - p * 0.5));
      ctx.beginPath();
      ctx.arc(plan.anchor.x * W, plan.anchor.y * H, Math.max(1, r), 0, TAU);
      ctx.stroke();
      ctx.restore();
    });
  }

  // 雨天地面反光
  if (bg && plan.type === 'rain') {
    const g = ctx.createLinearGradient(0, H * 0.88, 0, H);
    g.addColorStop(0, 'rgba(160,196,220,0)');
    g.addColorStop(1, 'rgba(160,196,220,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, H * 0.88, W, H * 0.12);
  }

  ctx.save();
  ctx.globalCompositeOperation = blendMode;
  const soft = plan.softness;

  states.forEach((st) => {
    const px = st.x * W;
    const py = st.y * H;
    const size = Math.max(1, st.size * unit);
    if (plan.type === 'rain') {
      drawRain(ctx, plan, st, px, py, size, H, unit);
      return;
    }
    if (plan.type === 'impact' && st.p.spark) {
      drawSpark(ctx, st, px, py, size, unit, blendMode);
    }
    const img = sprite(st.color, soft);
    if (plan.type === 'fire') {
      // 火焰分两层：实色火体保证橙色可读，再叠一层高光让核心发亮
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = Math.min(0.85, st.alpha * 1.9);
      ctx.drawImage(img, px - size / 2, py - size / 2, size, size);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.7, st.alpha * 0.85);
      const inner = size * 0.62;
      ctx.drawImage(img, px - inner / 2, py - inner / 2, inner, inner);
      if (st.u < 0.42) {
        const core = size * 0.34;
        ctx.globalAlpha = 0.12 * (1 - st.u / 0.42);
        const hot = sprite('#ffb347', 0.8);
        ctx.drawImage(hot, px - core / 2, py - core / 2, core, core);
      }
      if (st.p.ember) {
        const sparkSize = Math.max(2, size * 0.32);
        ctx.globalAlpha = Math.min(1, st.alpha * 1.4);
        const emberImg = sprite('#ffd98a', 0.7);
        ctx.drawImage(
          emberImg,
          px + Math.cos(st.p.seedA) * size * 0.55 - sparkSize / 2,
          py - size * 0.75 - sparkSize / 2,
          sparkSize,
          sparkSize
        );
      }
      return;
    }
    ctx.globalAlpha = Math.max(0, Math.min(1, st.alpha));
    ctx.drawImage(img, px - size / 2, py - size / 2, size, size);
    if (plan.type === 'smoke') {
      // 第二层偏移，打散球形轮廓
      const ox = Math.cos(st.p.seedA) * size * 0.34;
      const oy = Math.sin(st.p.seedB) * size * 0.28;
      ctx.globalAlpha = Math.max(0, st.alpha * 0.42);
      ctx.drawImage(img, px - size * 0.42 + ox, py - size * 0.42 + oy, size * 0.84, size * 0.84);
    }
  });

  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

function drawSpark(ctx, st, px, py, size, unit, blendMode) {
  const len = unit * 0.06 * (0.4 + st.p.speedK);
  const dx = Math.cos(st.p.rad) * len;
  const dy = Math.sin(st.p.rad) * len * 0.8;
  ctx.save();
  ctx.globalCompositeOperation = blendMode;
  ctx.globalAlpha = Math.max(0, Math.min(1, st.alpha * 0.9));
  ctx.strokeStyle = st.color;
  ctx.lineWidth = Math.max(1, size * 0.16);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px - dx * (1 - st.u * 0.5), py - dy * (1 - st.u * 0.5));
  ctx.stroke();
  ctx.restore();
}

function drawRain(ctx, plan, st, px, py, size, H, unit) {
  if (py > H * 0.995) {
    if (st.p.splash) {
      const k = Math.min(1, (py - H * 0.9) / (H * 0.1));
      ctx.save();
      ctx.globalAlpha = 0.22 * (1 - k);
      ctx.strokeStyle = plan.colorGradient[1].color;
      ctx.lineWidth = Math.max(1, unit * 0.004);
      const cy = H * 0.985;
      const rad = unit * 0.03 * (0.5 + k);
      ctx.beginPath();
      ctx.arc(px, cy, rad, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
      ctx.restore();
    }
    return;
  }
  if (py < -H * 0.04) return;
  const len = unit * 0.085 * st.p.fallK;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, st.alpha));
  ctx.strokeStyle = st.color;
  ctx.lineWidth = Math.max(1, size * 0.28);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(px + len * 0.14, py - len);
  ctx.lineTo(px, py);
  ctx.stroke();
  ctx.restore();
}

/* ------------------------------ 序列帧与图集 ------------------------------ */
export function bakeFrames(plan, { cell, bg = null, count = plan.frames } = {}) {
  const frames = [];
  for (let i = 0; i < count; i++) {
    const canvas = makeCanvas(cell, cell);
    drawFrame(canvas, plan, i / plan.fps, { bg });
    frames.push(canvas);
  }
  return frames;
}

export function packAtlas(frames, cols, cell) {
  const rows = Math.max(1, Math.ceil(frames.length / cols));
  const canvas = makeCanvas(cols * cell, rows * cell);
  const ctx = canvas.getContext('2d');
  frames.forEach((f, i) => {
    ctx.drawImage(f, (i % cols) * cell, Math.floor(i / cols) * cell);
  });
  return canvas;
}

/** 序列帧预览图 · 带帧号与时间标签 */
export function renderStrip(plan, frames, { bg = 'dark' } = {}) {
  const cols = Math.min(6, frames.length);
  const rows = Math.ceil(frames.length / cols);
  const cell = 132;
  const pad = 8;
  const head = 22;
  const canvas = makeCanvas(cols * (cell + pad) + pad, head + rows * (cell + 16 + pad) + pad);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg === 'dark' ? '#17130d' : '#f4ecdc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = bg === 'dark' ? 'rgba(238,229,211,0.62)' : 'rgba(58,46,28,0.66)';
  ctx.font = '10px Consolas, monospace';
  ctx.fillText('FX SEQUENCE · LOCAL PROXY · ' + plan.frames + ' FRAMES', pad, 15);
  frames.forEach((f, i) => {
    const cx = pad + (i % cols) * (cell + pad);
    const cy = head + Math.floor(i / cols) * (cell + 16 + pad);
    ctx.drawImage(f, cx, cy, cell, cell);
    ctx.fillStyle = bg === 'dark' ? 'rgba(238,229,211,0.5)' : 'rgba(58,46,28,0.6)';
    ctx.font = '9px Consolas, monospace';
    ctx.fillText(`#${String(i).padStart(2, '0')} · ${(i / plan.fps).toFixed(2)}s`, cx, cy + cell + 12);
  });
  return canvas;
}

/* ------------------------------ 指标 ------------------------------ */
export function frameStats(plan, t) {
  const states = statesAt(plan, t);
  let area = 0;
  states.forEach((st) => {
    area += st.size * st.size * st.alpha;
  });
  return { count: states.length, coverage: area };
}

/** 首尾帧位移差（归一化），用于循环接缝检查 */
export function seamDelta(plan) {
  if (!plan.loop) return null;
  const a = statesAt(plan, 0);
  const b = statesAt(plan, plan.duration);
  if (!a.length || !b.length) return 0;
  const key = (st) => st.p.i;
  const mapB = new Map(b.map((st) => [key(st), st]));
  let sum = 0;
  let n = 0;
  a.forEach((st) => {
    const other = mapB.get(key(st));
    if (!other) return;
    sum += Math.hypot(st.x - other.x, st.y - other.y);
    n += 1;
  });
  return n ? sum / n : 0;
}
