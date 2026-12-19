/* ------------------------------------------------------------------
   软件渲染（Canvas2D）· 用于三视图、转台、角色卡静帧
   与预览器共用同一份网格数据，保证视觉一致
------------------------------------------------------------------ */
import { lookAt, transformPoint, normalize, sub, dot, clamp } from './mat4.js';
import { poseSkeleton, skinMesh } from './skinning.js';

const LIGHT = normalize([-0.42, 0.82, 0.55]);
const FILL = normalize([0.6, 0.25, 0.4]);

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function shadeColor(rgb, n, eyeDir, opts) {
  const ndl = Math.max(0, dot(n, LIGHT));
  const nf = Math.max(0, dot(n, FILL));
  const rim = Math.pow(1 - Math.max(0, dot(n, eyeDir)), 2.4);
  const amb = opts.ambient ?? 0.36;
  const k = amb + ndl * 0.78 + nf * 0.2;
  const r = clamp(rgb[0] * k + rim * 0.16, 0, 1);
  const g = clamp(rgb[1] * k + rim * 0.15, 0, 1);
  const b = clamp(rgb[2] * k + rim * 0.14, 0, 1);
  return `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255
  ];
}

/**
 * 渲染一张静帧
 * @param {HTMLCanvasElement} canvas 目标画布
 * @param {object} mesh
 * @param {object} opts { yaw, pitch, clay, transparent, pose, skeleton, zoom }
 */
export function renderStill(canvas, mesh, opts = {}) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const {
    yaw = 0.45, pitch = 0.1, clay = null, pose = null, skeleton = null, zoom = 1,
    background = true
  } = opts;

  ctx.clearRect(0, 0, W, H);
  if (background) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#241e16');
    g.addColorStop(0.55, '#1a1610');
    g.addColorStop(1, '#131009');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const rg = ctx.createRadialGradient(W * 0.5, H * 0.42, 10, W * 0.5, H * 0.5, Math.max(W, H) * 0.62);
    rg.addColorStop(0, 'rgba(120,100,72,0.18)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }

  if (!mesh || !mesh.indices.length) return;

  const positions = new Float32Array(mesh.positions);
  const normals = new Float32Array(mesh.normals);
  if (skeleton && mesh.skinIdx) {
    const world = poseSkeleton(skeleton, pose || {});
    skinMesh(mesh, skeleton, world, positions, normals);
  }

  const height = mesh.height || 1.7;
  const target = [0, height * 0.53, 0];
  const dist = height * 2.9 / zoom;
  const cp = Math.cos(pitch);
  const eye = [
    target[0] + Math.sin(yaw) * cp * dist,
    target[1] + Math.sin(pitch) * dist,
    target[2] + Math.cos(yaw) * cp * dist
  ];
  const view = lookAt(eye, target, [0, 1, 0]);
  const fov = 32 * Math.PI / 180;
  const tanHalf = Math.tan(fov / 2);
  const aspect = W / H;

  const project = (p) => {
    const vp = transformPoint(view, p);
    const w = -vp[2];
    if (w <= 0.02) return null;
    const sx = (vp[0] / (w * tanHalf * aspect) * 0.5 + 0.5) * W;
    const sy = (1 - (vp[1] / (w * tanHalf) * 0.5 + 0.5)) * H;
    return [sx, sy, vp[2]];
  };

  const clayRgb = clay ? hexToRgb(clay) : null;
  const idx = mesh.indices;
  const tris = [];
  for (let i = 0; i < idx.length; i += 3) {
    const i0 = idx[i], i1 = idx[i + 1], i2 = idx[i + 2];
    const p0 = [positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]];
    const p1 = [positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]];
    const p2 = [positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]];
    const s0 = project(p0), s1 = project(p1), s2 = project(p2);
    if (!s0 || !s1 || !s2) continue;
    const area = (s1[0] - s0[0]) * (s2[1] - s0[1]) - (s2[0] - s0[0]) * (s1[1] - s0[1]);
    if (Math.abs(area) < 0.02) continue;
    const z = (s0[2] + s1[2] + s2[2]) / 3;
    const n = normalize([
      (normals[i0 * 3] + normals[i1 * 3] + normals[i2 * 3]) / 3,
      (normals[i0 * 3 + 1] + normals[i1 * 3 + 1] + normals[i2 * 3 + 1]) / 3,
      (normals[i0 * 3 + 2] + normals[i1 * 3 + 2] + normals[i2 * 3 + 2]) / 3
    ]);
    const center = [(p0[0] + p1[0] + p2[0]) / 3, (p0[1] + p1[1] + p2[1]) / 3, (p0[2] + p1[2] + p2[2]) / 3];
    const eyeDir = normalize(sub(eye, center));
    let nn = n;
    if (dot(n, eyeDir) < 0) nn = [-n[0], -n[1], -n[2]];
    const base = clayRgb || [
      (mesh.colors[i0 * 3] + mesh.colors[i1 * 3] + mesh.colors[i2 * 3]) / 3,
      (mesh.colors[i0 * 3 + 1] + mesh.colors[i1 * 3 + 1] + mesh.colors[i2 * 3 + 1]) / 3,
      (mesh.colors[i0 * 3 + 2] + mesh.colors[i1 * 3 + 2] + mesh.colors[i2 * 3 + 2]) / 3
    ];
    tris.push({ s0, s1, s2, z, color: shadeColor(base, nn, eyeDir, {}) });
  }
  tris.sort((a, b) => a.z - b.z);

  // 地面阴影
  const floor = project([0, 0, 0]);
  if (floor) {
    const sw = Math.max(24, W * 0.24);
    const sh = Math.max(8, H * 0.028);
    const rg = ctx.createRadialGradient(floor[0], floor[1], 2, floor[0], floor[1], sw);
    rg.addColorStop(0, 'rgba(0,0,0,0.5)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(floor[0], floor[1]);
    ctx.scale(1, sh / sw);
    ctx.translate(-floor[0], -floor[1]);
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(floor[0], floor[1], sw, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    ctx.beginPath();
    ctx.moveTo(t.s0[0], t.s0[1]);
    ctx.lineTo(t.s1[0], t.s1[1]);
    ctx.lineTo(t.s2[0], t.s2[1]);
    ctx.closePath();
    ctx.fillStyle = t.color;
    ctx.fill();
    ctx.strokeStyle = t.color;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
}

export function renderTurntable(mesh, { frames = 8, width = 240, height = 320, pose = null, skeleton = null } = {}) {
  const canvas = makeCanvas(width * frames, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1a1610';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < frames; i++) {
    const cell = makeCanvas(width, height);
    renderStill(cell, mesh, { yaw: (i / frames) * Math.PI * 2, pitch: 0.08, pose, skeleton, background: true });
    ctx.drawImage(cell, i * width, 0);
    if (i > 0) {
      ctx.fillStyle = 'rgba(238,229,211,0.12)';
      ctx.fillRect(i * width, 0, 1, height);
    }
  }
  return canvas;
}

export function renderSheet(mesh, { views = 3, width = 320, height = 480, skeleton = null } = {}) {
  const canvas = makeCanvas(width * views, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17130d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const yaws = [0, Math.PI / 2, Math.PI];
  for (let i = 0; i < views; i++) {
    const cell = makeCanvas(width, height);
    renderStill(cell, mesh, { yaw: yaws[i % yaws.length], pitch: 0.06, clay: '#b98c66', background: true });
    ctx.drawImage(cell, i * width, 0);
    if (i > 0) {
      ctx.fillStyle = 'rgba(238,229,211,0.14)';
      ctx.fillRect(i * width, 0, 1, height);
    }
    ctx.fillStyle = 'rgba(238,229,211,0.62)';
    ctx.font = '11px Consolas, monospace';
    ctx.fillText(['FRONT', 'SIDE', 'BACK'][i % 3], i * width + 12, height - 12);
  }
  return canvas;
}
