/* ------------------------------------------------------------------
   场景预览渲染器 · Canvas2D 透视投影 + 画家算法
   与角色线软件渲染同源（同一套矩阵与投影约定），额外支持：
   · 轨道相机与镜头预设（平视 / 俯视 / 低角度 / 广角 / 特写）
   · 布光（主光 + 补光 + 环境 + 轮廓）与色温、雾、夜空
   · 角色蒙皮网格按帧合批进同一张深度排序表，保证与场景互相遮挡
   · 特效粒子与灯位辉光（叠加混合）
   纯 Canvas2D：无 WebGL 时表现一致，不存在能力降级分支。
------------------------------------------------------------------ */
import { lookAt, transformPoint, normalize, sub, dot } from '../../character/render/mat4.js';
import { poseSkeleton, skinMesh } from '../../character/render/skinning.js';
import { sampleClip } from '../../animation/render/clips.js';
import { lightFor, kelvinScale, kelvinTint, SHOT_META } from '../data/palette.js';
import { terrainAt } from './layout.js';

const TAU = Math.PI * 2;

/* ------------------------------ 相机 ------------------------------ */
export function shotCamera(spec, shotId, { aspect = 1.6 } = {}) {
  const meta = SHOT_META[shotId] || SHOT_META.eye;
  const scale = Number(spec.scaleM) || 16;
  const dist = Math.max(2.6, scale * meta.distScale + meta.distPad);
  return {
    yaw: meta.yaw,
    pitch: meta.pitch,
    fov: meta.fov,
    dist,
    targetY: meta.targetY,
    aspect
  };
}

export function buildCamera(camera, aspect) {
  const target = [0, camera.targetY, 0];
  const cp = Math.cos(camera.pitch);
  const eye = [
    Math.sin(camera.yaw) * cp * camera.dist,
    camera.targetY + Math.sin(camera.pitch) * camera.dist,
    Math.cos(camera.yaw) * cp * camera.dist
  ];
  const view = lookAt(eye, target, [0, 1, 0]);
  const tanHalf = Math.tan(((camera.fov || 34) * Math.PI) / 180 / 2);
  return { view, eye, tanHalf, aspect: aspect || 1.6, target };
}

/* ------------------------------ 布光 ------------------------------ */
/* 面板参数 → 渲染与布光表共用的灯光装配 */
export function lightRig(spec) {
  const preset = lightFor(spec.light);
  const kScale = kelvinScale(spec.kelvin);
  const tint = kelvinTint(spec.kelvin);
  const keyColor = mixRgb(preset.keyColor, tint, kScale);
  const fogAmount = Math.min(0.82, Math.max(0, Number(spec.fog) || 0) * preset.fogScale);
  const dirNorm = normalize(preset.key);
  return {
    preset: preset.label,
    keyDir: dirNorm,
    keyColor,
    fillColor: preset.fillColor,
    fillDir: normalize([-dirNorm[0] * 0.8, 0.28, -dirNorm[2] * 0.8]),
    ambient: preset.ambient * (spec.type === 'night' ? 0.86 : 1),
    rim: preset.rim,
    exposure: preset.exposure,
    fogAmount,
    fogColor: preset.fogColor,
    sky: preset.sky,
    stars: preset.stars || spec.type === 'night',
    kelvin: Number(spec.kelvin) || 5200
  };
}

function mixRgb(hex, tint, scale) {
  const h = String(hex).replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return [clamp01(r * tint.r * scale), clamp01(g * tint.g * scale), clamp01(b * tint.b * scale)];
}

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

function rgbFromHex(hex) {
  const h = String(hex).replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255
  ];
}

function css(rgb, alpha = 1) {
  return `rgba(${Math.round(rgb[0] * 255)},${Math.round(rgb[1] * 255)},${Math.round(rgb[2] * 255)},${alpha})`;
}

/* ------------------------------ 主角网格 ------------------------------ */
/* 角色（身体 + 装备合并网格）按当前片段帧做一次 LBS，产出可参与深度排序的三角面 */
function characterFrame(character, time) {
  if (!character?.mesh) return null;
  const mesh = character.mesh;
  const positions = new Float32Array(mesh.positions.length);
  const normals = new Float32Array(mesh.normals.length);
  if (character.skeleton && mesh.skinIdx) {
    const clip = character.clip;
    const pose = clip ? (sampleClip(clip, time) || {}) : (character.pose || {});
    const world = poseSkeleton(character.skeleton, pose);
    skinMesh(mesh, character.skeleton, world, positions, normals);
  } else {
    positions.set(mesh.positions);
    normals.set(mesh.normals);
  }
  return { positions, normals, colors: mesh.colors, indices: mesh.indices };
}

/* ------------------------------ 主渲染 ------------------------------ */
/**
 * 把一帧场景画到 2D 上下文
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} opts { width, height, env, character, light, camera, spec, time, grid, fx }
 */
export function renderScene(ctx, opts) {
  const {
    width: W, height: H, env, character, light, camera, spec, time = 0, grid = false, clay = null
  } = opts;
  const clayRgb = clay ? rgbFromHex(clay) : null;
  const aspect = W / Math.max(1, H);
  const { view, eye, tanHalf } = buildCamera(camera, aspect);
  const fogNear = Math.max(4, camera.dist * 0.45);
  const fogFar = camera.dist * 2.1 + Number(spec.scaleM) * 0.9;

  ctx.save();
  ctx.clearRect(0, 0, W, H);
  drawSky(ctx, W, H, light, spec);

  const project = (p) => {
    const vp = transformPoint(view, p);
    const w = -vp[2];
    if (w <= 0.08) return null;
    return [
      (vp[0] / (w * tanHalf * aspect) * 0.5 + 0.5) * W,
      (1 - (vp[1] / (w * tanHalf) * 0.5 + 0.5)) * H,
      vp[2],
      w
    ];
  };

  const tris = [];
  const collect = (positions, normals, colors, indices, tintGain) => {
    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i];
      const i1 = indices[i + 1];
      const i2 = indices[i + 2];
      const p0 = [positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]];
      const p1 = [positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]];
      const p2 = [positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]];
      const s0 = project(p0);
      if (!s0) continue;
      const s1 = project(p1);
      if (!s1) continue;
      const s2 = project(p2);
      if (!s2) continue;
      const area = (s1[0] - s0[0]) * (s2[1] - s0[1]) - (s2[0] - s0[0]) * (s1[1] - s0[1]);
      if (Math.abs(area) < 1.1) continue;
      const z = (s0[2] + s1[2] + s2[2]) / 3;
      const n = normalize([
        (normals[i0 * 3] + normals[i1 * 3] + normals[i2 * 3]) / 3,
        (normals[i0 * 3 + 1] + normals[i1 * 3 + 1] + normals[i2 * 3 + 1]) / 3,
        (normals[i0 * 3 + 2] + normals[i1 * 3 + 2] + normals[i2 * 3 + 2]) / 3
      ]);
      const center = [
        (p0[0] + p1[0] + p2[0]) / 3,
        (p0[1] + p1[1] + p2[1]) / 3,
        (p0[2] + p1[2] + p2[2]) / 3
      ];
      const base = clayRgb || [
        (colors[i0 * 3] + colors[i1 * 3] + colors[i2 * 3]) / 3 * tintGain,
        (colors[i0 * 3 + 1] + colors[i1 * 3 + 1] + colors[i2 * 3 + 1]) / 3 * tintGain,
        (colors[i0 * 3 + 2] + colors[i1 * 3 + 2] + colors[i2 * 3 + 2]) / 3 * tintGain
      ];
      const eyeDir = normalize(sub(eye, center));
      let nn = n;
      if (dot(n, eyeDir) < 0) nn = [-n[0], -n[1], -n[2]];
      const depth = Math.hypot(center[0] - eye[0], center[1] - eye[1], center[2] - eye[2]);
      tris.push({
        s0, s1, s2, z,
        fill: shadeFace(base, nn, eyeDir, light, depth, fogNear, fogFar)
      });
    }
  };

  if (env?.mesh) collect(env.mesh.positions, env.mesh.normals, env.mesh.colors, env.mesh.indices, 1);

  const frame = characterFrame(character, time);
  if (frame) collect(frame.positions, frame.normals, frame.colors, frame.indices, 1);

  tris.sort((a, b) => a.z - b.z);
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    ctx.beginPath();
    ctx.moveTo(t.s0[0], t.s0[1]);
    ctx.lineTo(t.s1[0], t.s1[1]);
    ctx.lineTo(t.s2[0], t.s2[1]);
    ctx.closePath();
    ctx.fillStyle = t.fill;
    ctx.fill();
    ctx.strokeStyle = t.fill;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  if (grid) drawGroundGrid(ctx, project, spec);

  // 接触阴影：乘算叠加，压在地面又不额外遮挡几何
  ctx.globalCompositeOperation = 'multiply';
  if (env?.anchors?.character) drawContactShadow(ctx, project, env.anchors.character.pos, 0.58, 0.26);
  (env?.props || []).slice(0, 26).forEach((p) => {
    if (p.anchor) return;
    drawContactShadow(ctx, project, p.pos, p.radius * 0.85, 0.14);
  });
  ctx.globalCompositeOperation = 'source-over';

  // 灯位辉光
  ctx.globalCompositeOperation = 'lighter';
  (env?.lamps || []).forEach((lamp) => drawLampGlow(ctx, project, lamp, spec));
  if (env?.anchors?.fx) drawFx(ctx, project, env.anchors.fx, time, spec);
  ctx.globalCompositeOperation = 'source-over';

  // 雾在远景之后再压一层薄幕，强化空气感
  if (light.fogAmount > 0.46) {
    const g = ctx.createLinearGradient(0, H * 0.42, 0, H);
    const c = rgbFromHex(light.fogColor);
    g.addColorStop(0, css(c, 0));
    g.addColorStop(1, css(c, (light.fogAmount - 0.46) * 0.5));
    ctx.fillStyle = g;
    ctx.fillRect(0, H * 0.42, W, H * 0.58);
  }

  drawVignette(ctx, W, H, spec);
  ctx.restore();
}

function shadeFace(base, n, eyeDir, light, depth, fogNear, fogFar) {
  const key = Math.max(0, dot(n, light.keyDir));
  const fill = Math.max(0, dot(n, light.fillDir));
  const hemi = 0.5 + 0.5 * n[1];
  const k = light.ambient * 0.9 + hemi * 0.14 + key * 0.92 + fill * 0.24;
  let r = base[0] * k * (0.72 + light.keyColor[0] * 0.5);
  let g = base[1] * k * (0.72 + light.keyColor[1] * 0.5);
  let b = base[2] * k * (0.72 + light.keyColor[2] * 0.5);
  r += light.keyColor[0] * key * 0.1;
  g += light.keyColor[1] * key * 0.1;
  b += light.keyColor[2] * key * 0.1;
  const rim = Math.pow(1 - Math.max(0, dot(n, eyeDir)), 2.4) * light.rim;
  r += rim * 0.55;
  g += rim * 0.6;
  b += rim * 0.7;
  const fogT = light.fogAmount * Math.min(1, Math.max(0, (depth - fogNear) / Math.max(1, fogFar - fogNear)));
  const fog = rgbFromHex(light.fogColor);
  r = clamp01((r * (1 - fogT) + fog[0] * fogT) * light.exposure);
  g = clamp01((g * (1 - fogT) + fog[1] * fogT) * light.exposure);
  b = clamp01((b * (1 - fogT) + fog[2] * fogT) * light.exposure);
  return `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
}

/* ------------------------------ 背景与后期 ------------------------------ */
function drawSky(ctx, W, H, light, spec) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, light.sky[0]);
  g.addColorStop(1, light.sky[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  if (light.stars) {
    ctx.fillStyle = 'rgba(226,236,248,0.55)';
    for (let i = 0; i < 64; i++) {
      const x = (((i * 73) % 97) / 97) * W;
      const y = (((i * 41) % 89) / 89) * H * 0.46;
      const s = i % 7 === 0 ? 1.4 : 0.9;
      ctx.fillRect(x, y, s, s);
    }
  }
  // 地平线薄雾
  const c = rgbFromHex(light.fogColor);
  const band = ctx.createLinearGradient(0, H * 0.38, 0, H * 0.78);
  band.addColorStop(0, css(c, 0));
  band.addColorStop(0.55, css(c, 0.1 + light.fogAmount * 0.24));
  band.addColorStop(1, css(c, 0));
  ctx.fillStyle = band;
  ctx.fillRect(0, H * 0.38, W, H * 0.4);

  if (spec?.type === 'indoor') {
    ctx.fillStyle = 'rgba(24,20,14,0.05)';
    ctx.fillRect(0, 0, W, H);
  }
}

function drawVignette(ctx, W, H, spec) {
  const g = ctx.createRadialGradient(W * 0.5, H * 0.46, Math.min(W, H) * 0.26, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, spec?.type === 'night' ? 'rgba(2,4,9,0.5)' : 'rgba(20,14,8,0.28)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function drawGroundGrid(ctx, project, spec) {
  const half = Math.max(4, Number(spec.scaleM) / 2);
  const step = Math.max(1, Math.round(half / 6));
  ctx.strokeStyle = 'rgba(238,229,211,0.13)';
  ctx.lineWidth = 1;
  for (let v = -half; v <= half + 0.01; v += step) {
    const a = project([v, terrainAt(spec, v, -half) + 0.03, -half]);
    const b = project([v, terrainAt(spec, v, half) + 0.03, half]);
    const c = project([-half, terrainAt(spec, -half, v) + 0.03, v]);
    const d = project([half, terrainAt(spec, half, v) + 0.03, v]);
    [[a, b], [c, d]].forEach(([p, q]) => {
      if (!p || !q) return;
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(q[0], q[1]);
      ctx.stroke();
    });
  }
}

function drawContactShadow(ctx, project, pos, radiusM, alpha) {
  const c = project([pos[0], pos[1] + 0.02, pos[2]]);
  const edge = project([pos[0] + radiusM, pos[1] + 0.02, pos[2]]);
  if (!c || !edge) return;
  const r = Math.max(6, Math.hypot(edge[0] - c[0], edge[1] - c[1]) * 1.05);
  const g = ctx.createRadialGradient(c[0], c[1], 1, c[0], c[1], r);
  g.addColorStop(0, `rgba(58,50,38,${alpha})`);
  g.addColorStop(1, 'rgba(58,50,38,0)');
  // 用椭圆裁出落地阴影，避免给整个画布加变换
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(c[0], c[1], r, Math.max(3, r * 0.42), 0, 0, TAU);
  ctx.fill();
}

function drawLampGlow(ctx, project, lamp, spec) {
  const p = project(lamp.pos);
  if (!p) return;
  const edge = project([lamp.pos[0] + lamp.radius, lamp.pos[1], lamp.pos[2]]);
  if (!edge) return;
  // 按投影半径换算，再做像素上限，避免近距离灯把画面糊成一片
  const r = Math.max(6, Math.min(52, Math.hypot(edge[0] - p[0], edge[1] - p[1]) * 1.1));
  const c = rgbFromHex(lamp.color);
  const peak = Math.min(0.24, lamp.strength * (spec.type === 'night' ? 0.26 : 0.2));
  const g = ctx.createRadialGradient(p[0], p[1], 1, p[0], p[1], r);
  g.addColorStop(0, css(c, peak));
  g.addColorStop(0.35, css(c, peak * 0.42));
  g.addColorStop(1, css(c, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(p[0], p[1], r, 0, TAU);
  ctx.fill();
}

/* ------------------------------ 特效 ------------------------------ */
function drawFx(ctx, project, fx, time, spec) {
  const base = project(fx.pos);
  if (!base) return;
  const colors = fx.colors || ['#ffd08a', '#ff7a3c', '#7a2f16'];
  const count = Math.min(64, Math.max(12, fx.count || 32));
  const type = fx.type || 'fire';
  for (let i = 0; i < count; i++) {
    const seedA = ((i * 0.6180339887) % 1);
    const seedB = ((i * 0.3819660113) % 1);
    const speed = type === 'smoke' ? 0.22 : type === 'rain' ? 1.5 : 0.8;
    const phase = ((time * speed + seedA) % 1);
    let x = base[0];
    let y = base[1];
    let size = 5;
    let color = colors[0];
    let alpha = 0.5;
    if (type === 'rain') {
      x = base[0] + (seedA - 0.5) * 220;
      y = base[1] - (1 - phase) * 150 + 40;
      ctx.strokeStyle = `rgba(200,224,238,${0.18 + seedB * 0.24})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 3, y - 16);
      ctx.stroke();
      continue;
    }
    const rise = (type === 'smoke' ? 90 : 62) * phase;
    x += (seedB - 0.5) * (type === 'impact' ? 100 : 30) * phase;
    y -= rise;
    size = (type === 'impact' ? 9 : 7) * (1 - phase * 0.55) + seedB * 3;
    color = colors[Math.min(colors.length - 1, Math.floor(phase * colors.length))];
    alpha = (0.42 + seedB * 0.3) * (1 - phase * 0.7);
    const c = rgbFromHex(color);
    const g = ctx.createRadialGradient(x, y, 0.5, x, y, size);
    g.addColorStop(0, css(c, alpha));
    g.addColorStop(0.6, css(c, alpha * 0.4));
    g.addColorStop(1, css(c, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, TAU);
    ctx.fill();
  }
  // 支点底光
  const glow = ctx.createRadialGradient(base[0], base[1] + 6, 2, base[0], base[1] + 6, 46);
  const c0 = rgbFromHex(colors[0]);
  glow.addColorStop(0, css(c0, 0.34));
  glow.addColorStop(1, css(c0, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(base[0], base[1] + 6, 46, 0, TAU);
  ctx.fill();
}

/* ------------------------------ 镜头覆盖校验 ------------------------------ */
/* 角色头部 / 脚部是否都落在画面安全区内，用于 QA-S07
   frame='full' 要头脚都在画内，'upper' 只看上半身（特写镜头） */
export function cameraCoverage(camera, characterHeight, { width = 600, height = 400, frame = 'full' } = {}) {
  const aspect = width / height;
  const { view, tanHalf } = buildCamera(camera, aspect);
  const project = (p) => {
    const vp = transformPoint(view, p);
    const w = -vp[2];
    if (w <= 0.08) return null;
    return [
      (vp[0] / (w * tanHalf * aspect) * 0.5 + 0.5),
      1 - (vp[1] / (w * tanHalf) * 0.5 + 0.5)
    ];
  };
  const h = characterHeight || 1.7;
  const feet = project([0, 0.04, 0]);
  const head = project([0, h, 0]);
  const waist = project([0, h * 0.55, 0]);
  if (!feet || !head || !waist) return { inFrame: false, fillRatio: 0 };
  const inside = (p) => p[0] > 0.06 && p[0] < 0.94 && p[1] > 0.04 && p[1] < 0.96;
  if (frame === 'upper') {
    return {
      inFrame: inside(head) && inside(waist),
      fillRatio: Number(Math.abs(waist[1] - head[1]).toFixed(3))
    };
  }
  return {
    inFrame: inside(feet) && inside(head) && inside(waist),
    fillRatio: Number(Math.abs(feet[1] - head[1]).toFixed(3))
  };
}

/* ------------------------------ 交互舞台 ------------------------------ */
export class SceneStage {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.env = null;
    this.character = null;
    this.light = lightRig({ light: 'daylight', kelvin: 5200, fog: 0.2, type: 'outdoor' });
    this.spec = { scaleM: 16, type: 'outdoor' };
    this.camera = { yaw: 0.56, pitch: 0.06, fov: 34, dist: 16, targetY: 1.05 };
    this.time = 0;
    this.playing = false;
    this.turntable = false;
    this.grid = false;
    this.visible = true;
    this.raf = 0;
    this.lastTs = 0;
    this._dirty = true;
    this._dragging = false;
    this._last = null;
    this._onChange = () => {};
    this._bind();
    this._loop = this._loop.bind(this);
    this.raf = requestAnimationFrame(this._loop);
  }

  onChange(fn) {
    this._onChange = fn || (() => {});
  }

  setSpec(spec) {
    this.spec = spec;
    this.light = lightRig(spec);
    this._dirty = true;
  }

  setEnv(env) {
    this.env = env;
    this._dirty = true;
  }

  setCharacter(character) {
    this.character = character;
    this._dirty = true;
  }

  setCamera(camera) {
    this.camera = { ...this.camera, ...camera };
    this._dirty = true;
  }

  setGrid(on) {
    this.grid = !!on;
    this._dirty = true;
  }

  setTurntable(on) {
    this.turntable = !!on;
    this._dirty = true;
  }

  setVisible(visible) {
    this.visible = !!visible;
    this._dirty = true;
  }

  play(on) {
    this.playing = !!on;
    this._dirty = true;
  }

  seek(t) {
    this.time = t;
    this._dirty = true;
  }

  invalidate() {
    this._dirty = true;
  }

  _bind() {
    const canvas = this.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      this._dragging = true;
      this._last = [e.clientX, e.clientY];
      canvas.setPointerCapture?.(e.pointerId);
      canvas.focus?.({ preventScroll: true });
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this._dragging) return;
      const dx = e.clientX - (this._last?.[0] || 0);
      const dy = e.clientY - (this._last?.[1] || 0);
      this._last = [e.clientX, e.clientY];
      this.camera.yaw -= dx * 0.0075;
      this.camera.pitch = Math.max(-0.18, Math.min(0.78, this.camera.pitch + dy * 0.005));
      this._dirty = true;
      this._onChange({ kind: 'camera', camera: this.camera });
    });
    const up = (e) => {
      this._dragging = false;
      if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const zoom = Math.exp(e.deltaY * 0.0011);
      this.camera.dist = Math.max(2.2, Math.min(Number(this.spec.scaleM) * 2.6 + 12, this.camera.dist * zoom));
      this._dirty = true;
      this._onChange({ kind: 'camera', camera: this.camera });
    }, { passive: false });
    canvas.addEventListener('dblclick', () => this._onChange({ kind: 'reset-camera' }));
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 720 ? 1.4 : 1.75);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this._dirty = true;
    }
  }

  _loop(ts) {
    this.raf = requestAnimationFrame(this._loop);
    const dt = this.lastTs ? Math.min(0.06, (ts - this.lastTs) / 1000) : 0;
    this.lastTs = ts;
    if (!this.visible || !this.env) return;
    if (this.playing && this.character?.clip) {
      this.time += dt;
      this._dirty = true;
    }
    if (this.turntable) {
      this.camera.yaw += dt * 0.4;
      this._dirty = true;
    }
    if (!this._dirty) return;
    this._resize();
    this._dirty = false;
    renderScene(this.ctx, {
      width: this.canvas.width,
      height: this.canvas.height,
      env: this.env,
      character: this.character,
      light: this.light,
      camera: { ...this.camera, aspect: this.canvas.width / Math.max(1, this.canvas.height) },
      spec: this.spec,
      time: this.time,
      grid: this.grid
    });
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
