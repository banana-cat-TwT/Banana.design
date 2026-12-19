/* ------------------------------------------------------------------
   试穿与白模图 · 复用角色线软件渲染器，把角色 + 装备一起出图
------------------------------------------------------------------ */
import { makeCanvas, renderStill } from '../../character/render/soft.js';
import { sampleClip } from '../../animation/render/clips.js';
import { CLIP_LABEL, STYLE_LABEL, WEAPON_LABEL, SLOT_LABEL } from '../data/copy.js';

const CELL_W = 300;
const CELL_H = 386;
const HEAD = 28;

function label(ctx, text, x, y, color, size = 10, align = 'left') {
  ctx.fillStyle = color;
  ctx.font = `${size}px Consolas, monospace`;
  ctx.textAlign = align;
  ctx.fillText(text, x, y);
  ctx.textAlign = 'left';
}

function frame(ctx, x, y, title, sub) {
  ctx.fillStyle = 'rgba(23,19,13,0.78)';
  ctx.fillRect(x, y + CELL_H - 34, CELL_W, 34);
  label(ctx, title, x + 10, y + CELL_H - 19, 'rgba(238,229,211,0.92)');
  label(ctx, sub, x + 10, y + CELL_H - 7, 'rgba(238,229,211,0.6)', 9);
}

/* S2 白模三视图：身体 + 装备一起，黏土材质便于看体块关系 */
export function renderBlockoutSheet(merged, skeleton, clip) {
  const views = [
    { yaw: 0.28, label: 'FRONT 3/4' },
    { yaw: Math.PI / 2 + 0.1, label: 'SIDE' },
    { yaw: Math.PI - 0.24, label: 'BACK 3/4' }
  ];
  const canvas = makeCanvas(CELL_W * views.length, CELL_H + HEAD);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17130d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  label(ctx, 'GEAR BLOCKOUT · SKELETON FIT', 12, 17, 'rgba(238,229,211,0.62)');

  const pose = clip ? sampleClip(clip, clip.duration * 0.24) : null;
  views.forEach((view, i) => {
    const cell = makeCanvas(CELL_W, CELL_H);
    renderStill(cell, merged, {
      pose, skeleton, yaw: view.yaw, pitch: 0.07, zoom: 1.04,
      clay: '#c2b49c', background: true
    });
    ctx.drawImage(cell, i * CELL_W, HEAD);
    frame(ctx, i * CELL_W, HEAD, view.label, 'CLAY · BIND POSE');
    if (i > 0) {
      ctx.fillStyle = 'rgba(238,229,211,0.14)';
      ctx.fillRect(i * CELL_W, HEAD, 1, CELL_H);
    }
  });
  return canvas;
}

/* S5 试穿图：四个相位，装备已上材质 */
export function renderTryOnSheet(merged, skeleton, clips, spec) {
  const wanted = ['idle', 'walk', 'run', 'attack'];
  const list = wanted
    .map((name) => ({ name, clip: clips.find((c) => c.name === name) }))
    .filter((it) => it.clip);
  const canvases = (list.length ? list : [{ name: 'idle', clip: clips[0] }]);
  const canvas = makeCanvas(CELL_W * canvases.length, CELL_H + HEAD);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17130d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const head = `${STYLE_LABEL[spec.style] || spec.style} · ${WEAPON_LABEL[spec.weapon] || spec.weapon}`;
  label(ctx, `TRY-ON SHEET · ${head}`, 12, 18, 'rgba(238,229,211,0.62)', 11);
  label(ctx, `${spec.slots.map((s) => SLOT_LABEL[s]).join(' / ')} · ${spec.clips.join(' / ')}`,
    canvas.width - 12, 18, 'rgba(238,229,211,0.38)', 9, 'right');

  const phases = { idle: 0.3, walk: 0.14, run: 0.12, attack: 0.42 };
  canvases.forEach((item, i) => {
    const cell = makeCanvas(CELL_W, CELL_H);
    const pose = item.clip ? sampleClip(item.clip, item.clip.duration * (phases[item.name] || 0.25)) : null;
    renderStill(cell, merged, {
      pose, skeleton, yaw: 0.86, pitch: 0.06, zoom: 1.05, background: true
    });
    ctx.drawImage(cell, i * CELL_W, HEAD);
    frame(ctx, i * CELL_W, HEAD,
      CLIP_LABEL[item.name] || item.name.toUpperCase(),
      item.clip ? `${item.clip.duration.toFixed(2)}s · ${item.clip.frames.length} 帧` : 'BIND POSE');
    if (i > 0) {
      ctx.fillStyle = 'rgba(238,229,211,0.14)';
      ctx.fillRect(i * CELL_W, HEAD, 1, CELL_H);
    }
  });
  return canvas;
}

/* 单张试穿静帧，供 WebGL 不可用时顶替视口 */
export function renderTryOnStill(merged, skeleton, clip, phase = 0.3) {
  const canvas = makeCanvas(560, 700);
  const pose = clip ? sampleClip(clip, clip.duration * phase) : null;
  renderStill(canvas, merged, { pose, skeleton, yaw: 0.86, pitch: 0.06, zoom: 1.05, background: true });
  return canvas;
}
