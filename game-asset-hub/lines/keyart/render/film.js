/* ------------------------------------------------------------------
   宣传图 / PV 线 · 成片渲染与播放
   同一份分镜在预览、关键帧与导出里共用；转场、字幕、片头片尾
   都在这一层完成，保证「连续播放」而不是各段各播。
------------------------------------------------------------------ */
import { SHOT_META } from '../../scene/data/palette.js';
import { renderScene } from '../../scene/render/stage.js';
import { ASPECTS, GRADES } from '../data/templates.js';
import { VIDEO_FPS } from '../data/copy.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export function frameSize(aspectId) {
  const a = ASPECTS[aspectId] || ASPECTS['16:9'];
  return { w: a.w, h: a.h, ratio: a.ratio };
}

/* 有角色时按角色身高定机位：宣传片看的是角色，不是场地 */
const SUBJECT_DIST = { eye: 3.2, high: 4.0, low: 3.5, wide: 4.4, close: 1.75 };

export function cameraAt(shot, u, spec, { subjectHeight = 0 } = {}) {
  const a = SHOT_META[shot.from] || SHOT_META.eye;
  const b = SHOT_META[shot.to] || a;
  const e = easeInOut(clamp01(u));
  const scale = Number(spec?.scaleM) || 16;
  const drift = shot.cameraMove === 0 ? 0 : 1;
  const mul = Number(shot.distMul) || 1;
  const h = Number(subjectHeight) || 0;
  const distA = h
    ? (SUBJECT_DIST[shot.from] || 3.2) * h
    : a.distScale * scale + a.distPad;
  const distB = h
    ? (SUBJECT_DIST[shot.to] || 3.2) * h
    : b.distScale * scale + b.distPad;
  const yaw = lerp(a.yaw, b.yaw, e) + drift * 0.06 * Math.sin(u * Math.PI);
  return {
    yaw,
    pitch: lerp(a.pitch, b.pitch, e),
    fov: lerp(a.fov, b.fov, e),
    dist: lerp(distA, distB, e) * mul,
    targetY: lerp(a.targetY, b.targetY, e) * (h ? h / 1.7 : 1)
  };
}

export function subjectHeightFor(plan, shot) {
  if (!shot || !plan?.subjectHeight) return 0;
  return shot.sources?.includes('character') ? plan.subjectHeight : 0;
}

export function shotAt(plan, t) {
  if (!plan?.shots?.length) return null;
  const time = Math.max(0, Math.min(plan.duration - 0.001, t));
  for (let i = 0; i < plan.shots.length; i++) {
    const s = plan.shots[i];
    if (time >= s.start && time < s.end) return { shot: s, index: i, local: time - s.start };
  }
  const last = plan.shots[plan.shots.length - 1];
  return { shot: last, index: plan.shots.length - 1, local: last.duration };
}

export function segmentAt(plan, t) {
  if (!plan?.segments?.length) return null;
  return plan.segments.find((s) => t >= s.start && t < s.end) || plan.segments[plan.segments.length - 1];
}

function clipFor(character, name) {
  if (!character) return null;
  return character.clips?.find((c) => c.name === name) || character.clips?.[0] || null;
}

function characterFor(character, clipName, time) {
  if (!character) return null;
  const clip = clipFor(character, clipName);
  // 非循环片段（攻击）在镜头里循环取样，避免超出时长后回到绑定姿态
  const dur = clip?.duration || 0;
  const t = dur > 0 ? time % dur : time;
  return { mesh: character.mesh, skeleton: character.skeleton, clip, time: t };
}

/* ------------------------------ 画面绘制 ------------------------------ */
function drawSceneFrame(ctx, { plan, env, spec, light, character, camera, clip, time, width, height }) {
  // 素材还没整备完（cast 未就绪）时先铺底色，避免拿空场景去渲染
  if (!env || !spec) {
    ctx.fillStyle = '#171310';
    ctx.fillRect(0, 0, width, height);
    return;
  }
  renderScene(ctx, {
    width, height, env, spec, light, camera,
    character: characterFor(character, clip, time),
    time
  });
}

function cover(ctx, frameCanvas, W, H) {
  // 片头 / 片尾用的背景帧：直接铺满并压暗
  const ratio = Math.max(W / frameCanvas.width, H / frameCanvas.height);
  const w = frameCanvas.width * ratio;
  const h = frameCanvas.height * ratio;
  ctx.drawImage(frameCanvas, (W - w) / 2, (H - h) / 2, w, h);
}

function overlayDark(ctx, W, H, alpha) {
  ctx.fillStyle = `rgba(12,10,8,${alpha})`;
  ctx.fillRect(0, 0, W, H);
}

function applyGrade(ctx, W, H, grade) {
  if (!grade) return;
  if (grade.desat) {
    ctx.globalCompositeOperation = 'saturation';
    ctx.fillStyle = 'rgba(128,128,128,1)';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }
  if (grade.tint) {
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = grade.tint;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }
  if (grade.high) {
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = grade.high;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }
  const g = ctx.createRadialGradient(W * 0.5, H * 0.46, Math.min(W, H) * 0.32, W * 0.5, H * 0.5, Math.max(W, H) * 0.8);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, grade.id === 'noir' ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.24)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function wrapText(ctx, text, maxWidth) {
  const chars = String(text || '').split('');
  const lines = [];
  let line = '';
  chars.forEach((ch) => {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = ch;
    } else {
      line = test;
    }
  });
  if (line) lines.push(line);
  return lines;
}

function drawLowerThird(ctx, W, H, text, opacity, accent = '#e0b070') {
  if (!text) return;
  const size = Math.max(9, Math.round(H * 0.042));
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.font = `500 ${size}px "PingFang SC","Noto Sans SC",system-ui,sans-serif`;
  const maxW = W * 0.82;
  const lines = wrapText(ctx, text, maxW).slice(0, 2);
  const lh = size * 1.32;
  const boxH = lines.length * lh + size * 0.78;
  const boxW = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width))) + W * 0.055;
  const x = (W - boxW) / 2;
  const y = H - boxH - H * 0.075;
  ctx.fillStyle = 'rgba(12,10,8,0.52)';
  ctx.beginPath();
  const r = Math.min(6, boxH * 0.18);
  ctx.roundRect(x, y, boxW, boxH, r);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.fillRect(x, y, 2.5, boxH);
  ctx.fillStyle = 'rgba(244,238,226,0.96)';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => {
    ctx.fillText(l, x + W * 0.028, y + boxH / 2 + (i - (lines.length - 1) / 2) * lh);
  });
  ctx.restore();
}

function drawTitle(ctx, W, H, title, sub, progress) {
  const t = clamp01(progress);
  const fade = t < 0.18 ? t / 0.18 : t > 0.86 ? (1 - t) / 0.14 : 1;
  ctx.save();
  ctx.globalAlpha = clamp01(fade);
  const size = Math.round(H * 0.094);
  ctx.font = `600 ${size}px "Songti SC","Noto Serif SC",Georgia,serif`;
  ctx.fillStyle = 'rgba(246,240,228,0.98)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = wrapText(ctx, title, W * 0.78);
  const lh = size * 1.18;
  const baseY = H * 0.47 - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, baseY + i * lh));
  if (sub) {
    const s2 = Math.max(9, Math.round(H * 0.038));
    ctx.font = `400 ${s2}px "PingFang SC","Noto Sans SC",system-ui,sans-serif`;
    ctx.fillStyle = 'rgba(230,214,188,0.8)';
    ctx.fillText(sub, W / 2, baseY + lines.length * lh + H * 0.06);
  }
  ctx.fillStyle = 'rgba(224,176,112,0.9)';
  ctx.fillRect(W / 2 - W * 0.035, baseY + lines.length * lh + H * 0.012, W * 0.07, 1.5);
  ctx.restore();
}

function drawEnd(ctx, W, H, text, progress) {
  const t = clamp01(progress);
  const fade = t < 0.22 ? t / 0.22 : 1;
  ctx.save();
  ctx.globalAlpha = clamp01(fade);
  const size = Math.round(H * 0.052);
  ctx.font = `500 ${size}px "PingFang SC","Noto Sans SC",system-ui,sans-serif`;
  ctx.fillStyle = 'rgba(240,233,220,0.9)';
  ctx.textAlign = 'center';
  ctx.fillText(text || '—', W / 2, H * 0.5);
  ctx.restore();
}

/* ------------------------------ 单帧渲染 ------------------------------ */
/**
 * 把成片在 t 秒处的画面画到 ctx（宽高由调用方给，比例需与画幅一致）
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} opts { plan, env, spec, light, character, t, width, height, buffers }
 */
export function renderFilmFrame(ctx, opts) {
  const { plan, env, spec, light, character, t, width: W, height: H, buffers } = opts;
  const found = shotAt(plan, t);
  if (!found) {
    ctx.fillStyle = '#0e0c0a';
    ctx.fillRect(0, 0, W, H);
    return { shot: null };
  }
  const { shot, index, local } = found;
  // 每一镜按段落选中的套装取角色网格；没指定或没这套时退回默认角色
  const shotOutfit = plan.outfitByShot?.[shot.id];
  const shotCharacter = (shotOutfit && plan.characters?.[shotOutfit]) || character;
  const u = shot.duration > 0 ? clamp01(local / shot.duration) : 0;
  const grade = plan.grade || GRADES.neutral;
  const camera = cameraAt(shot, u, spec, { subjectHeight: subjectHeightFor(plan, shot) });
  const prevShot = index > 0 ? plan.shots[index - 1] : null;

  ctx.save();
  ctx.clearRect(0, 0, W, H);

  if (shot.role === 'intro' || shot.role === 'outro') {
    // 片头 / 片尾用相邻镜头的一帧压暗做底，保持物料一致
    const key = shot.role === 'intro' ? 'intro-bg' : 'outro-bg';
    let bg = buffers?.get(key);
    if (!bg) {
      bg = document.createElement('canvas');
      bg.width = W;
      bg.height = H;
      const bctx = bg.getContext('2d');
      const anchorShot = shot.role === 'intro'
        ? plan.shots.find((s) => s.role === 'body')
        : [...plan.shots].reverse().find((s) => s.role === 'body');
      if (anchorShot) {
        const anchorU = shot.role === 'intro' ? 0.08 : 0.92;
        const cam = cameraAt(anchorShot, anchorU, spec, { subjectHeight: subjectHeightFor(plan, anchorShot) });
        drawSceneFrame(bctx, {
          plan, env, spec, light, character, camera: cam, clip: anchorShot.clip,
          time: anchorShot.duration * anchorU, width: W, height: H
        });
      } else {
        bctx.fillStyle = '#171310';
        bctx.fillRect(0, 0, W, H);
      }
      buffers?.set(key, bg);
    }
    cover(ctx, bg, W, H);
    overlayDark(ctx, W, H, shot.role === 'intro' ? 0.46 : 0.58);
    applyGrade(ctx, W, H, grade);
    if (shot.role === 'intro') {
      drawTitle(ctx, W, H, plan.title, shot.mode === 'title' ? plan.template.en : '', u);
    } else {
      drawEnd(ctx, W, H, shot.subtitle || '—', u);
    }
    return { shot, u, segment: segmentAt(plan, t) };
  }

  drawSceneFrame(ctx, {
    plan, env, spec, light, character: shotCharacter, camera, clip: shot.clip,
    time: local + index * 0.7, width: W, height: H
  });

  // 转场：叠上一镜最后一帧做叠化，或走黑场
  if (prevShot && shot.transition === 'dissolve' && shot.cross > 0 && local < shot.cross) {
    let prevFrame = buffers?.get(`shot-${prevShot.id}-end`);
    if (!prevFrame) {
      prevFrame = document.createElement('canvas');
      prevFrame.width = W;
      prevFrame.height = H;
      const pctx = prevFrame.getContext('2d');
      const pCam = cameraAt(prevShot, 1, spec, { subjectHeight: subjectHeightFor(plan, prevShot) });
      if (prevShot.role === 'intro') {
        const bg = buffers?.get('intro-bg');
        if (bg) cover(pctx, bg, W, H);
      } else {
        drawSceneFrame(pctx, {
          plan, env, spec, light, character, camera: pCam, clip: prevShot.clip,
          time: prevShot.duration + (index - 1) * 0.7, width: W, height: H
        });
      }
      buffers?.set(`shot-${prevShot.id}-end`, prevFrame);
    }
    ctx.save();
    ctx.globalAlpha = 1 - clamp01(local / shot.cross);
    ctx.drawImage(prevFrame, 0, 0);
    ctx.restore();
  }
  if (shot.transition === 'fade') {
    const k = shot.cross > 0 ? shot.cross : 0.24;
    if (local < k) overlayDark(ctx, W, H, 1 - local / k);
    if (u > 0.9) overlayDark(ctx, W, H, ((u - 0.9) / 0.1) * 0.85);
  }
  if (index === plan.shots.length - 1 && shot.role !== 'outro') {
    const tail = Math.min(0.5, shot.duration * 0.2);
    if (shot.duration - local < tail) overlayDark(ctx, W, H, ((tail - (shot.duration - local)) / tail) * 0.9);
  }

  applyGrade(ctx, W, H, grade);

  // 片名叠加：只在收束镜出现，避免和字幕抢位置
  if (plan.subtitleMode?.title && shot.role === 'body' && index === plan.shots.length - 1) {
    drawTitle(ctx, W, H, plan.title, '', u);
  }
  if (shot.mode === 'lower' || shot.mode === 'title') {
    const opacity = local < 0.25 ? local / 0.25 : u > 0.92 ? (1 - u) / 0.08 : 1;
    drawLowerThird(ctx, W, H, shot.subtitle, clamp01(opacity));
  }
  return { shot, u, segment: segmentAt(plan, t) };
}

/* ------------------------------ 播放器 ------------------------------ */
export class FilmPlayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.plan = null;
    this.scene = { env: null, spec: null, light: null, character: null };
    this.buffers = new Map();
    this.time = 0;
    this.playing = false;
    this.raf = 0;
    this.lastTs = 0;
    this._acc = 0;
    this._onTick = () => {};
    this._loop = this._loop.bind(this);
    this.raf = requestAnimationFrame(this._loop);
  }

  onTick(fn) {
    this._onTick = fn || (() => {});
  }

  setPlan(plan) {
    this.plan = plan;
    this.buffers.clear();
    this.time = Math.min(this.time, Math.max(0, (plan?.duration || 0) - 0.05));
    this.draw();
  }

  setScene(scene) {
    this.scene = { ...this.scene, ...scene };
    this.buffers.clear();
    this.draw();
  }

  setAspect(aspectId) {
    const size = frameSize(aspectId);
    if (this.canvas.width !== size.w || this.canvas.height !== size.h) {
      this.canvas.width = size.w;
      this.canvas.height = size.h;
      this.buffers.clear();
    }
    this.draw();
  }

  play(on) {
    this.playing = !!on && !!this.plan;
    if (this.playing && this.time >= (this.plan?.duration || 0) - 0.05) this.time = 0;
    this.lastTs = 0;
    this.draw();
    this._onTick(this.tickInfo());
  }

  seek(t) {
    this.time = Math.max(0, Math.min((this.plan?.duration || 0) - 0.001, Number(t) || 0));
    this.draw();
    this._onTick(this.tickInfo());
  }

  tickInfo() {
    const found = shotAt(this.plan, this.time);
    return {
      time: this.time,
      duration: this.plan?.duration || 0,
      shot: found?.shot || null,
      index: found?.index ?? -1,
      segment: segmentAt(this.plan, this.time)
    };
  }

  draw() {
    if (!this.plan?.ok) {
      const { w, h } = frameSize(this.plan?.aspect?.id || '16:9');
      this.ctx.fillStyle = '#0e0c0a';
      this.ctx.fillRect(0, 0, w, h);
      return;
    }
    renderFilmFrame(this.ctx, {
      plan: this.plan,
      env: this.scene.env,
      spec: this.scene.spec,
      light: this.scene.light,
      character: this.scene.character,
      t: this.time,
      width: this.canvas.width,
      height: this.canvas.height,
      buffers: this.buffers
    });
  }

  _loop(ts) {
    this.raf = requestAnimationFrame(this._loop);
    if (!this.playing) return;
    const duration = this.plan?.duration || 0;
    if (!this.lastTs) this.lastTs = ts;
    const dt = Math.min(0.25, (ts - this.lastTs) / 1000);
    this.lastTs = ts;
    this.time += dt;
    if (this.time >= duration) {
      this.time = duration - 0.001;
      this.draw();
      this._onTick(this.tickInfo());
      this.playing = false;
      this._onTick({ ...this.tickInfo(), ended: true });
      return;
    }
    this._acc += dt;
    if (this._acc >= 1 / VIDEO_FPS) {
      this._acc = 0;
      this.draw();
    }
    this._onTick(this.tickInfo());
  }

  dispose() {
    cancelAnimationFrame(this.raf);
  }
}

/* ------------------------------ 关键帧 ------------------------------ */
export function captureKeyframe({ plan, env, spec, light, character, shot, u, width, height }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const local = Math.max(0, Math.min(shot.duration * 0.999, shot.duration * u));
  renderFilmFrame(ctx, {
    plan, env, spec, light, character, t: shot.start + local, width, height,
    buffers: new Map()
  });
  return canvas;
}
