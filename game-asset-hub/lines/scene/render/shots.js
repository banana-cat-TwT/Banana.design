/* ------------------------------------------------------------------
   场景贴图产物 · 布局平面图 / 灰盒三视图 / 布光与氛围图
   复用 stage.js 的同一套相机与布光，保证图上看到的就是视口里看到的
------------------------------------------------------------------ */
import { makeCanvas } from '../../character/render/soft.js';
import { renderScene, shotCamera, lightRig } from './stage.js';
import { SHOT_META, lightFor, TYPE_META, DENSITY_META } from '../data/palette.js';

const MONO = 'Consolas, "SF Mono", monospace';

function label(ctx, text, x, y, color, size = 10, align = 'left') {
  ctx.fillStyle = color;
  ctx.font = `${size}px ${MONO}`;
  ctx.textAlign = align;
  ctx.fillText(text, x, y);
  ctx.textAlign = 'left';
}

/* ------------------------------ 布局平面图 ------------------------------ */
export function renderPlan(env, spec) {
  const half = Math.max(4, Number(spec.scaleM) / 2);
  const size = 720;
  const head = 46;
  const foot = 34;
  const canvas = makeCanvas(size, size + head + foot);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17130d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  label(ctx, 'SCENE LAYOUT PLAN · 布局平面', 16, 22, 'rgba(238,229,211,0.72)', 11);
  label(ctx, `${(TYPE_META[spec.type] || TYPE_META.outdoor).label} · ${spec.scaleM} m × ${spec.scaleM} m · 密度 ${(DENSITY_META[spec.density] || DENSITY_META.standard).label}`,
    canvas.width - 16, 22, 'rgba(238,229,211,0.42)', 9.5, 'right');
  label(ctx, `SEED ${spec.seed}`, 16, 36, 'rgba(238,229,211,0.34)', 8.5);

  const pad = 34;
  const box = size - pad * 2;
  const s = box / (half * 2);
  const cx = size / 2;
  const cy = head + size / 2;
  const toPx = (x, z) => [cx + x * s, cy + z * s];

  // 底：地面
  ctx.fillStyle = '#221c14';
  ctx.fillRect(cx - half * s, cy - half * s, half * 2 * s, half * 2 * s);
  ctx.strokeStyle = 'rgba(238,229,211,0.08)';
  ctx.lineWidth = 1;
  for (let v = -half; v <= half + 0.01; v += 1) {
    const [ax, ay] = toPx(v, -half);
    const [bx, by] = toPx(v, half);
    const [ax2, ay2] = toPx(-half, v);
    const [bx2, by2] = toPx(half, v);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.moveTo(ax2, ay2);
    ctx.lineTo(bx2, by2);
    ctx.stroke();
  }
  // 墙体（-X / -Z 两面）
  ctx.strokeStyle = 'rgba(238,229,211,0.45)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  const [wx0, wy0] = toPx(-half, -half);
  const [wx1, wy1] = toPx(half, -half);
  const [wx2, wy2] = toPx(-half, half);
  ctx.moveTo(wx1, wy1);
  ctx.lineTo(wx0, wy0);
  ctx.lineTo(wx2, wy2);
  ctx.stroke();

  // 道具
  env.props.forEach((p) => {
    const [px, py] = toPx(p.pos[0], p.pos[2]);
    const r = Math.max(5, p.radius * s);
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = p.anchor ? 'rgba(201,162,74,0.36)' : 'rgba(125,138,114,0.4)';
    ctx.fill();
    ctx.strokeStyle = p.anchor ? 'rgba(201,162,74,0.9)' : 'rgba(185,196,168,0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();
    if (p.radius * s > 11) {
      label(ctx, p.label, px, py - r - 4, 'rgba(238,229,211,0.62)', 8, 'center');
    }
  });

  // 角色脚点与朝向
  const [hx, hy] = toPx(0, 0);
  ctx.beginPath();
  ctx.arc(hx, hy, Math.max(7, 0.32 * s), 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(182,86,49,0.95)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(hx, hy + Math.max(12, 0.9 * s));
  ctx.stroke();
  label(ctx, env.anchors.character?.hasCharacter ? '角色锚点 1.7 m' : '角色锚点（空）', hx, hy - 12, 'rgba(226,160,120,0.92)', 8.5, 'center');

  // 比例尺
  const barLen = 2 * s;
  const bx = 20;
  const by = head + size - 22;
  ctx.strokeStyle = 'rgba(238,229,211,0.6)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + barLen, by);
  ctx.moveTo(bx, by - 4);
  ctx.lineTo(bx, by + 4);
  ctx.moveTo(bx + barLen, by - 4);
  ctx.lineTo(bx + barLen, by + 4);
  ctx.stroke();
  label(ctx, '2 m', bx + barLen + 8, by + 4, 'rgba(238,229,211,0.5)', 8.5);

  label(ctx, `占用 ${env.metrics.occupancy}% · 道具 ${env.metrics.propCount} · 模块 ${env.metrics.moduleCount}`, canvas.width - 16, by + 4, 'rgba(238,229,211,0.42)', 8.5, 'right');
  return canvas;
}

/* ------------------------------ 灰盒三视图 ------------------------------ */
export function renderGreyboxSheet({ env, spec, character, cameras, light, clay = '#c3b59c' }) {
  const cellW = 320;
  const cellH = 372;
  const head = 34;
  const views = cameras || [
    { yaw: 0.42, pitch: 0.1, title: 'FRONT 3/4' },
    { yaw: Math.PI / 2 + 0.2, pitch: 0.1, title: 'SIDE' },
    { yaw: Math.PI - 0.4, pitch: 0.16, title: 'BACK 3/4' }
  ];
  const canvas = makeCanvas(cellW * views.length, cellH + head);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17130d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  label(ctx, 'SCENE GREYBOX · 灰盒体块与占比', 14, 20, 'rgba(238,229,211,0.66)', 11);
  label(ctx, `${spec.scaleM} m 场地 · 层高 / 起伏 ${spec.heightM} m`, canvas.width - 14, 20, 'rgba(238,229,211,0.38)', 9, 'right');

  const dist = Math.max(7, Number(spec.scaleM) * 1.18 + 3);
  views.forEach((v, i) => {
    const cell = makeCanvas(cellW, cellH);
    const c = cell.getContext('2d');
    renderScene(c, {
      width: cellW,
      height: cellH,
      env,
      character,
      light: light || lightRig({ light: 'studio', kelvin: 5200, fog: 0.05, type: spec.type }),
      camera: {
        yaw: v.yaw, pitch: v.pitch, fov: 34, dist, targetY: Math.min(1.4, (Number(spec.heightM) || 3) * 0.32)
      },
      spec,
      time: 0,
      grid: true,
      clay
    });
    ctx.drawImage(cell, i * cellW, head);
    ctx.fillStyle = 'rgba(23,19,13,0.82)';
    ctx.fillRect(i * cellW, head + cellH - 26, cellW, 26);
    label(ctx, v.title, i * cellW + 10, head + cellH - 10, 'rgba(238,229,211,0.86)', 9);
    label(ctx, 'GREYBOX · CLAY', i * cellW + cellW - 10, head + cellH - 10, 'rgba(238,229,211,0.4)', 8, 'right');
    if (i > 0) {
      ctx.fillStyle = 'rgba(238,229,211,0.14)';
      ctx.fillRect(i * cellW, head, 1, cellH);
    }
  });
  return canvas;
}

/* ------------------------------ 布光与氛围图 ------------------------------ */
export function renderLightSheet({ env, spec, character, rig }) {
  const cellW = 330;
  const cellH = 386;
  const head = 34;
  const presets = [
    { id: 'key', title: '主光 / 关键帧', yaw: 0.5, pitch: 0.08, shot: 'eye' },
    { id: 'over', title: '全景 / 俯视', yaw: 0.9, pitch: 0.5, shot: 'high' },
    { id: 'close', title: '氛围 / 特写', yaw: 1.05, pitch: 0.02, shot: 'close' }
  ];
  const canvas = makeCanvas(cellW * presets.length, cellH + head);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17130d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  label(ctx, `LIGHTING SHEET · ${(lightFor(spec.light) || {}).label || spec.light}`, 14, 20, 'rgba(238,229,211,0.7)', 11);
  label(ctx, `${rig.kelvin} K · 雾 ${(rig.fogAmount * 100).toFixed(0)}% · 环境 ${(rig.ambient * 100).toFixed(0)}%`,
    canvas.width - 14, 20, 'rgba(238,229,211,0.42)', 9, 'right');

  presets.forEach((p, i) => {
    const cell = makeCanvas(cellW, cellH);
    const c = cell.getContext('2d');
    const base = shotCamera(spec, p.shot, { aspect: cellW / cellH });
    renderScene(c, {
      width: cellW,
      height: cellH,
      env,
      character,
      light: rig,
      camera: { ...base, yaw: p.yaw, pitch: p.pitch },
      spec,
      time: 0.6,
      grid: false
    });
    ctx.drawImage(cell, i * cellW, head);
    ctx.fillStyle = 'rgba(23,19,13,0.82)';
    ctx.fillRect(i * cellW, head + cellH - 28, cellW, 28);
    label(ctx, p.title, i * cellW + 10, head + cellH - 11, 'rgba(238,229,211,0.86)', 9);
    label(ctx, `${SHOT_META[p.shot]?.label || p.shot}`, i * cellW + cellW - 10, head + cellH - 11, 'rgba(238,229,211,0.4)', 8, 'right');
    if (i > 0) {
      ctx.fillStyle = 'rgba(238,229,211,0.14)';
      ctx.fillRect(i * cellW, head, 1, cellH);
    }
  });
  return canvas;
}

/* 单张静帧：视口在无 rAF 场景（导出 / 缩略）下的兜底 */
export function renderStill(env, spec, character, camera, rig) {
  const canvas = makeCanvas(640, 420);
  const ctx = canvas.getContext('2d');
  renderScene(ctx, {
    width: canvas.width,
    height: canvas.height,
    env,
    character,
    light: rig || lightRig(spec),
    camera: { ...camera, aspect: canvas.width / canvas.height },
    spec,
    time: 0.4,
    grid: false
  });
  return canvas;
}
